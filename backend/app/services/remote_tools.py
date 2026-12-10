"""OpenAI-compatible SSH tools with validated arguments and bounded execution."""

import json

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from app.database import database
from app.remote_schemas import RemoteCommand
from app.services.ssh import run_saved


class ConnectionSelection(BaseModel):
    model_config = ConfigDict(extra="forbid")
    connection_id: str = Field(alias="connectionId", min_length=1, max_length=80)


TOOLS = [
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
        "description": "Run a non-interactive shell command on an enabled saved SSH server at the user's request. Each call uses a new session; use explicit paths or cd in the command. Output is bounded. Never use to access the local backend or expose credentials. Confirm destructive operations with the user first.",
        "parameters": RemoteCommand.model_json_schema(by_alias=True),
    }},
]


async def execute_tool(name: str, arguments: str) -> dict:
    """Dispatch only known tools and return errors without leaking credential payloads."""
    try:
        values = json.loads(arguments)
        if not isinstance(values, dict):
            raise ValueError("Expected an object")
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
            command = RemoteCommand.model_validate(values)
            return await run_saved(command.connection_id, command.command, command.timeout)
        return {"error": "Unknown tool."}
    except (ValueError, ValidationError):
        return {"error": "Invalid tool arguments. Use the tool schema and a saved connection ID."}
    except HTTPException as error:
        return {"error": str(error.detail)}