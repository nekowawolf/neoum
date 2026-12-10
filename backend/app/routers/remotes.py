"""SSH connection management with encrypted credentials and explicit host trust."""

import json
from uuid import uuid4

from fastapi import APIRouter, HTTPException
from pydantic import ValidationError

from app.database import database, now_iso
from app.remote_schemas import RemoteAddress, RemoteCreate, RemoteToggle, RemoteUpdate
from app.security import decrypt_secret, encrypt_secret
from app.services.ssh import discover_host, execute_ssh, fingerprint, load_remote, run_saved

router = APIRouter(prefix="/api/remotes", tags=["remote connections"])


def remote_json(row) -> dict:
    """Serialize editable metadata without private keys, passwords, or passphrases."""
    return {
        "id": row["id"], "name": row["name"], "host": row["host"], "port": row["port"],
        "username": decrypt_secret(row["username"]), "authMethod": row["auth_method"], "hostKey": row["host_key"],
        "fingerprint": fingerprint(row["host_key"]), "active": bool(row["active"]),
        "lastStatus": row["last_status"], "lastCheckedAt": row["last_checked_at"],
        "createdAt": row["created_at"], "updatedAt": row["updated_at"],
    }


@router.get("")
def list_remotes() -> list[dict]:
    with database() as connection:
        return [remote_json(row) for row in connection.execute("SELECT * FROM remote_connections ORDER BY name COLLATE NOCASE")]


@router.post("/host-key")
async def inspect_host(address: RemoteAddress) -> dict:
    return await discover_host(address.host, address.port)


def _credentials(payload: RemoteCreate) -> str:
    return encrypt_secret(json.dumps({
        "privateKey": payload.private_key if payload.auth_method == "key" else "",
        "passphrase": payload.passphrase if payload.auth_method == "key" else "",
        "password": payload.password if payload.auth_method == "password" else "",
    }))


async def _verify(payload: RemoteCreate, encrypted: str) -> None:
    result = await execute_ssh({
        "host": payload.host, "port": payload.port, "username": payload.username,
        "auth_method": payload.auth_method, "host_key": payload.host_key,
        "encrypted_credentials": encrypted,
    }, "printf 'Neoum SSH connection verified\\n'", 15)
    if result["exitCode"] != 0:
        raise HTTPException(status_code=422, detail="SSH verification failed. " + (result["stderr"].strip()[:1200] or "Check authentication and remote command access."))


@router.post("", status_code=201)
async def create_remote(payload: RemoteCreate) -> dict:
    with database() as connection:
        if connection.execute("SELECT COUNT(*) FROM remote_connections").fetchone()[0] >= 6:
            raise HTTPException(status_code=409, detail="You can connect up to 6 remote servers.")
    encrypted = _credentials(payload)
    await _verify(payload, encrypted)
    remote_id, timestamp = str(uuid4()), now_iso()
    with database() as connection:
        connection.execute("BEGIN IMMEDIATE")
        if connection.execute("SELECT COUNT(*) FROM remote_connections").fetchone()[0] >= 6:
            raise HTTPException(status_code=409, detail="You can connect up to 6 remote servers.")
        connection.execute(
            """INSERT INTO remote_connections
               (id, name, host, port, username, auth_method, encrypted_credentials, host_key,
                active, last_checked_at, last_status, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'verified', ?, ?)""",
            (remote_id, payload.name, payload.host, payload.port, encrypt_secret(payload.username),
             payload.auth_method, encrypted, payload.host_key, int(payload.active), timestamp, timestamp, timestamp),
        )
        return remote_json(connection.execute("SELECT * FROM remote_connections WHERE id = ?", (remote_id,)).fetchone())


@router.put("/{remote_id}")
async def edit_remote(remote_id: str, update: RemoteUpdate) -> dict:
    existing = load_remote(remote_id)
    values = update.model_dump(by_alias=True)
    if update.auth_method == existing["auth_method"]:
        saved = json.loads(decrypt_secret(existing["encrypted_credentials"]))
        if update.auth_method == "key" and not update.private_key.strip():
            values["privateKey"] = saved["privateKey"]
            values["passphrase"] = update.passphrase or saved["passphrase"]
        if update.auth_method == "password" and not update.password:
            values["password"] = saved["password"]
    try:
        payload = RemoteCreate.model_validate(values)
    except ValidationError as error:
        raise HTTPException(status_code=422, detail="Check the connection name, username, host key, and required credentials.") from error
    encrypted = _credentials(payload)
    await _verify(payload, encrypted)
    timestamp = now_iso()
    with database() as connection:
        connection.execute(
            """UPDATE remote_connections SET name = ?, host = ?, port = ?, username = ?,
               auth_method = ?, encrypted_credentials = ?, host_key = ?, active = ?,
               last_checked_at = ?, last_status = 'verified', updated_at = ? WHERE id = ?""",
            (payload.name, payload.host, payload.port, encrypt_secret(payload.username), payload.auth_method,
             encrypted, payload.host_key, int(payload.active), timestamp, timestamp, remote_id),
        )
        row = connection.execute("SELECT * FROM remote_connections WHERE id = ?", (remote_id,)).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Remote connection not found.")
        return remote_json(row)


@router.patch("/{remote_id}")
def toggle_remote(remote_id: str, payload: RemoteToggle) -> dict:
    load_remote(remote_id)
    with database() as connection:
        connection.execute("UPDATE remote_connections SET active = ?, updated_at = ? WHERE id = ?", (int(payload.active), now_iso(), remote_id))
        return remote_json(connection.execute("SELECT * FROM remote_connections WHERE id = ?", (remote_id,)).fetchone())


@router.post("/{remote_id}/test")
async def test_remote(remote_id: str) -> dict:
    result = await run_saved(remote_id, "printf 'Neoum SSH connection verified\\n'", 15, require_active=False)
    if result["exitCode"] != 0:
        raise HTTPException(status_code=422, detail="SSH test failed. " + (result["stderr"].strip()[:1200] or "Check remote command access."))
    return {"ok": True, "message": "SSH connection verified."}


@router.delete("/{remote_id}", status_code=204)
def delete_remote(remote_id: str) -> None:
    load_remote(remote_id)
    with database() as connection:
        connection.execute("DELETE FROM remote_connections WHERE id = ?", (remote_id,))