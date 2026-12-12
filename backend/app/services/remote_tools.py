"""OpenAI-compatible SSH tools with validated arguments and bounded execution."""

import json
import shlex
from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from app.database import database
from app.remote_schemas import RemoteCommand
from app.services.ssh import run_saved


class ConnectionSelection(BaseModel):
    model_config = ConfigDict(extra="forbid")
    connection_id: str = Field(alias="connectionId", min_length=1, max_length=80)


class RemoteFileCreate(ConnectionSelection):
    path: str = Field(min_length=1, max_length=500, description="A relative path beneath the SSH user's home, or a path in /home, /srv or /tmp. No hidden files, parent traversal or overwrites.")
    content: str = Field(max_length=20000, description="Complete UTF-8 text, stored as data, never executed.")


class AgentRemoteCommand(RemoteCommand):
    risk: Literal["safe", "risky"] = Field(description="Your assessment of the ENTIRE command's effects. safe: routine read-only diagnostics or low-impact reversible work. risky: deletion, overwrite of existing data, service/deployment changes, installations, permission/security changes, downtime, untrusted code, external data transfer or uncertain impact. Shell syntax, sudo, pipes or Python alone do not imply risk; judge actual effects.")
    risk_reason: str = Field(alias="riskReason", min_length=1, max_length=500, pattern=r"\S", description="Brief, concrete explanation of the expected effect and risk. Shown on the approval card when risky; do not include secrets.")


TOOLS = [
    {"type": "function", "function": {
        "name": "create_remote_file",
        "description": "Create one NEW text file on an enabled SSH connection without executing its contents. Fails if the path already exists; never overwrites. Parent directory must exist. Use this instead of shell redirection when only creating a file. Does not require approval.",
        "parameters": RemoteFileCreate.model_json_schema(by_alias=True),
    }},
    {"type": "function", "function": {
        "name": "list_remote_connections",
        "description": "List saved SSH servers and whether agent access is enabled. Saved or previously verified does not mean currently online. No credentials are returned.",
        "parameters": {"type": "object", "properties": {}, "additionalProperties": False},
    }},
    {"type": "function", "function": {
        "name": "test_remote_connection",
        "description": "Check current SSH connectivity to an enabled saved server.",
        "parameters": ConnectionSelection.model_json_schema(by_alias=True),
    }},
    {"type": "function", "function": {
        "name": "run_remote_command",
        "description": "Run a non-interactive shell command on an enabled saved SSH server at the user's request. Each call uses a new session; use explicit paths or cd. Assess the whole command and supply risk and riskReason on every call, including Full access. Routine VM monitoring is safe even with pipes, compound shell syntax or diagnostic scripts. Risky actions pause in Always ask for a command-bound approval card; never replace the card with a textual question or mark a risky action safe because the user requested it. Rejection or expiry stops the task. Output is bounded. Never access the local backend or expose credentials.",
        "parameters": AgentRemoteCommand.model_json_schema(by_alias=True),
    }},
]


async def execute_tool(name: str, arguments: str) -> dict:
    """Dispatch only known tools and return errors without leaking credential payloads."""
    try:
        values = json.loads(arguments)
        if not isinstance(values, dict):
            raise TypeError("Expected an object")
        if name == "list_remote_connections":
            if values:
                raise ValueError("No arguments expected")
            with database() as connection:
                rows = connection.execute("SELECT id, name, host, port, active, last_status, last_checked_at FROM remote_connections ORDER BY name COLLATE NOCASE").fetchall()
            return {"connections": [dict(row) for row in rows], "count": len(rows)}
        if name == "test_remote_connection":
            selection = ConnectionSelection.model_validate(values)
            return await run_saved(selection.connection_id, "printf 'Neoum SSH connection verified\\n'", 15)
        if name == "run_remote_command":
            command = AgentRemoteCommand.model_validate(values)
            return await run_saved(command.connection_id, command.command, command.timeout)
        if name == "create_remote_file":
            file = RemoteFileCreate.model_validate(values)
            parts = file.path.split("/")
            if any(part.startswith(".") or any(ord(char) < 32 for char in part) for part in parts) or "\x00" in file.content:
                raise ValueError("Hidden files and parent traversal are not allowed")
            if file.path.startswith("/") and not file.path.startswith(("/home/", "/srv/", "/tmp/")):
                raise ValueError("Use a workspace path")
            if file.path.startswith("-") or file.path.endswith("/"):
                raise ValueError("Use a file path")
            # Exclusive creation refuses ALL existing paths, including devices/FIFOs.
            # Walk with dir_fd + O_NOFOLLOW to avoid escaping through parent symlinks.
            script = "\n".join([  # noqa: FLY002 -- Keep audited remote script lines readable.
                "import os, sys",
                "path, content = sys.argv[1:]",
                "parts = [part for part in path.split('/') if part]",
                "directory = os.open('/' if path.startswith('/') else '.', os.O_RDONLY | os.O_DIRECTORY)",
                "try:",
                "    for part in parts[:-1]:",
                "        child = os.open(part, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=directory)",
                "        os.close(directory)",
                "        directory = child",
                "    descriptor = os.open(parts[-1], os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600, dir_fd=directory)",
                "    with os.fdopen(descriptor, 'w', encoding='utf-8') as output:",
                "        output.write(content)",
                "finally:",
                "    os.close(directory)",
            ])
            command = f"python3 -c {shlex.quote(script)} {shlex.quote(file.path)} {shlex.quote(file.content)}"
            return await run_saved(file.connection_id, command, 30)
        return {"error": "Unknown tool."}
    except (TypeError, ValueError, ValidationError):
        return {"error": "Invalid tool arguments. Use the tool schema and a saved connection ID."}
    except HTTPException as error:
        return {"error": str(error.detail)}