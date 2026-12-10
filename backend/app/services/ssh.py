"""Bounded OpenSSH execution with pinned host keys and temporary credentials."""

import asyncio
import base64
import hashlib
import json
import os
from pathlib import Path
import sys
import tempfile

from fastapi import HTTPException

from app.database import database, now_iso
from app.security import decrypt_secret

OUTPUT_LIMIT = 24000


def fingerprint(host_key: str) -> str:
    """Calculate the standard OpenSSH SHA-256 fingerprint."""
    digest = hashlib.sha256(base64.b64decode(host_key.split()[1])).digest()
    return "SHA256:" + base64.b64encode(digest).decode().rstrip("=")


async def _collect(stream: asyncio.StreamReader) -> tuple[str, bool]:
    """Drain a pipe completely while retaining only a bounded output prefix."""
    data = bytearray()
    truncated = False
    while chunk := await stream.read(8192):
        remaining = OUTPUT_LIMIT - len(data)
        data.extend(chunk[:remaining])
        truncated = truncated or len(chunk) > remaining
    return data.decode("utf-8", errors="replace"), truncated


async def _run(args: list[str], timeout: int, env: dict | None = None) -> dict:
    """Run an executable without a local shell and clean it up on timeout or cancellation."""
    try:
        process = await asyncio.create_subprocess_exec(
            *args, stdin=asyncio.subprocess.DEVNULL,
            stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE, env=env,
        )
    except FileNotFoundError as error:
        raise HTTPException(status_code=503, detail="Install the OpenSSH client on the Neoum backend machine.") from error
    readers = [asyncio.create_task(_collect(process.stdout)), asyncio.create_task(_collect(process.stderr))]
    try:
        async with asyncio.timeout(timeout):
            await process.wait()
            stdout, stderr = await asyncio.gather(*readers)
    except BaseException:
        if process.returncode is None:
            process.kill()
        await process.wait()
        for reader in readers:
            reader.cancel()
        await asyncio.gather(*readers, return_exceptions=True)
        raise
    return {"exitCode": process.returncode, "stdout": stdout[0], "stderr": stderr[0], "truncated": stdout[1] or stderr[1]}


async def discover_host(host: str, port: int) -> dict:
    """Retrieve an untrusted server identity for explicit out-of-band verification."""
    try:
        result = await _run(["ssh-keyscan", "-T", "7", "-p", str(port), "-t", "ed25519,ecdsa,rsa", host], 12)
    except TimeoutError as error:
        raise HTTPException(status_code=504, detail="Host key lookup timed out. Check the host and port.") from error
    for line in result["stdout"].splitlines():
        parts = line.split()
        if len(parts) >= 3 and not line.startswith("#"):
            key = " ".join(parts[1:3])
            return {"hostKey": key, "fingerprint": fingerprint(key)}
    raise HTTPException(status_code=502, detail="Could not read the server host key. Check the host, port, and network access.")


def load_remote(connection_id: str, require_active: bool = False) -> dict:
    """Load credentials only on the backend and enforce the agent access switch."""
    with database() as connection:
        row = connection.execute("SELECT * FROM remote_connections WHERE id = ?", (connection_id,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Remote connection not found.")
    if require_active and not row["active"]:
        raise HTTPException(status_code=409, detail="Agent access is disabled for this connection.")
    remote = dict(row)
    remote["username"] = decrypt_secret(remote["username"])
    return remote


async def execute_ssh(remote: dict, command: str, timeout: int = 60) -> dict:
    """Open one non-interactive SSH session using a dedicated pinned known-hosts file."""
    credentials = json.loads(decrypt_secret(remote["encrypted_credentials"]))
    with tempfile.TemporaryDirectory(prefix="neoum-ssh-") as directory:
        root = Path(directory)
        known_hosts = root / "known_hosts"
        known_hosts.write_text(f"neoum-remote {remote['host_key']}\n")
        args = [
            "ssh", "-F", "/dev/null", "-T", "-p", str(remote["port"]),
            "-l", remote["username"], "-o", "HostKeyAlias=neoum-remote",
            "-o", f"UserKnownHostsFile={known_hosts}", "-o", "GlobalKnownHostsFile=/dev/null",
            "-o", "StrictHostKeyChecking=yes", "-o", "UpdateHostKeys=no",
            "-o", "ConnectTimeout=10", "-o", "ConnectionAttempts=1",
            "-o", "ServerAliveInterval=10", "-o", "ServerAliveCountMax=2",
            "-o", "ForwardAgent=no", "-o", "ClearAllForwardings=yes",
            "-o", "PermitLocalCommand=no", "-o", "NumberOfPasswordPrompts=1",
        ]
        env = os.environ.copy()
        method = remote["auth_method"]
        secret = credentials.get("passphrase", "") if method == "key" else credentials.get("password", "")
        if method == "key":
            identity = root / "identity"
            identity.write_text(credentials["privateKey"].strip() + "\n")
            identity.chmod(0o600)
            args.extend(["-i", str(identity), "-o", "IdentitiesOnly=yes", "-o", "IdentityAgent=none", "-o", "PreferredAuthentications=publickey"])
        elif method == "password":
            args.extend(["-o", "PubkeyAuthentication=no", "-o", "PreferredAuthentications=password,keyboard-interactive"])
        elif method == "none":
            args.extend(["-o", "PubkeyAuthentication=no", "-o", "PasswordAuthentication=no", "-o", "KbdInteractiveAuthentication=no"])
        else:
            args.extend(["-o", "PreferredAuthentications=publickey"])
        if secret:
            askpass = root / "askpass"
            askpass.write_text(f"#!{sys.executable}\nimport os\nprint(os.environ['NEOUM_SSH_SECRET'])\n")
            askpass.chmod(0o700)
            env.update(SSH_ASKPASS=str(askpass), SSH_ASKPASS_REQUIRE="force", DISPLAY=":0", NEOUM_SSH_SECRET=secret)
            args.extend(["-o", "BatchMode=no"])
        else:
            args.extend(["-o", "BatchMode=yes"])
        args.extend(["--", remote["host"], command])
        try:
            result = await _run(args, timeout, env)
        except TimeoutError as error:
            raise HTTPException(status_code=504, detail="SSH command timed out. Remote processes may still be running; check before retrying.") from error
    for key in ("stdout", "stderr"):
        for value in credentials.values():
            if value:
                result[key] = result[key].replace(value, "[redacted]")
        if method == "none":
            result[key] = result[key].replace(remote["username"], "[redacted username token]")
        result[key] = result[key].replace(directory, "[temporary SSH files]")
    return result


async def run_saved(connection_id: str, command: str, timeout: int = 60, require_active: bool = True) -> dict:
    """Execute against a saved connection and record transport health, not command success."""
    remote = load_remote(connection_id, require_active)
    state = "failed"
    try:
        result = await execute_ssh(remote, command, timeout)
        state = "verified" if result["exitCode"] != 255 else "failed"
        return {"connectionId": connection_id, "name": remote["name"], **result}
    finally:
        with database() as connection:
            connection.execute("UPDATE remote_connections SET last_status = ?, last_checked_at = ? WHERE id = ?", (state, now_iso(), connection_id))