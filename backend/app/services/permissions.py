"""Durable, single-use approvals for actions the model classifies as risky."""

import asyncio
from time import time
from uuid import uuid4

from fastapi import HTTPException

from app.database import database

APPROVAL_TIMEOUT_SECONDS = 10 * 60
PERMISSION_MODES = {"ask", "full_access"}


def now_ms() -> int:
    return int(time() * 1000)


def get_permission_mode(connection=None) -> str:
    """Return the stored policy, defaulting to the safer approval mode."""
    if connection is None:
        with database() as owned:
            row = owned.execute("SELECT value FROM settings WHERE key = 'permission_mode'").fetchone()
    else:
        row = connection.execute("SELECT value FROM settings WHERE key = 'permission_mode'").fetchone()
    return row["value"] if row and row["value"] in PERMISSION_MODES else "ask"


def expire_permissions(connection) -> None:
    connection.execute("UPDATE permission_requests SET status = 'expired' WHERE status = 'pending' AND expires_at <= ?", (now_ms(),))


def serialize_permission(row) -> dict:
    return {"id": row["id"], "connectionId": row["connection_id"],
            "connectionName": row["connection_name"], "command": row["command"],
            "reason": row["reason"], "status": row["status"], "expiresAt": row["expires_at"]}


def create_permission(message_id: str, connection_id: str, command: str, reason: str) -> dict:
    """Store exactly the server and command that will run after one approval."""
    with database() as connection:
        remote = connection.execute("SELECT name, active FROM remote_connections WHERE id = ?", (connection_id,)).fetchone()
        if not remote or not remote["active"]:
            raise HTTPException(status_code=409, detail="This SSH connection is unavailable or disabled.")
        request_id = str(uuid4())
        connection.execute(
            "INSERT INTO permission_requests (id, message_id, connection_id, connection_name, command, reason, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
            (request_id, message_id, connection_id, remote["name"], command, reason, now_ms() + APPROVAL_TIMEOUT_SECONDS * 1000),
        )
        return serialize_permission(connection.execute("SELECT * FROM permission_requests WHERE id = ?", (request_id,)).fetchone())


def get_permission(request_id: str) -> dict:
    with database() as connection:
        expire_permissions(connection)
        row = connection.execute("SELECT * FROM permission_requests WHERE id = ?", (request_id,)).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Permission request not found.")
        return serialize_permission(row)


async def wait_for_permission(request_id: str) -> str:
    """Poll SQLite so approval works across API workers without shared futures."""
    try:
        while True:
            request = get_permission(request_id)
            if request["status"] != "pending":
                return request["status"]
            await asyncio.sleep(0.25)
    finally:
        cancel_permission(request_id)


def cancel_permission(request_id: str) -> None:
    with database() as connection:
        connection.execute("UPDATE permission_requests SET status = 'cancelled' WHERE id = ? AND status = 'pending'", (request_id,))


def resolve_permission(request_id: str, decision: str) -> dict:
    """Atomically accept just one decision before its server-side deadline."""
    if decision not in {"approved", "rejected"}:
        raise HTTPException(status_code=422, detail="Choose approve or reject.")
    with database() as connection:
        expire_permissions(connection)
        changed = connection.execute(
            "UPDATE permission_requests SET status = ? WHERE id = ? AND status = 'pending' AND expires_at > ?",
            (decision, request_id, now_ms()),
        ).rowcount
    if not changed:
        raise HTTPException(status_code=410, detail="This request expired, was cancelled or was already answered.")
    return get_permission(request_id)