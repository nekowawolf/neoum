"""Password authentication and inactivity-based workspace sessions."""

import hashlib
import secrets
from datetime import UTC, datetime, timedelta

from fastapi import Request, Response

from app.config import get_settings
from app.database import database, now_iso
from app.security import DEFAULT_PASSWORD, hash_password

SESSION_COOKIE = "neoum_session"
DEFAULT_AUTO_LOCK_DAYS = 3
AUTO_LOCK_DAYS = (3, 6, 12)


def _session_hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _parse_timestamp(value: str) -> datetime:
    return datetime.fromisoformat(value).astimezone(UTC)


def ensure_auth_settings(connection) -> None:
    """Create secure defaults without overwriting an existing workspace password."""
    if not connection.execute("SELECT 1 FROM settings WHERE key = 'auth_password_hash'").fetchone():
        connection.execute(
            "INSERT INTO settings (key, value) VALUES ('auth_password_hash', ?)",
            (hash_password(DEFAULT_PASSWORD),),
        )
    if not connection.execute("SELECT 1 FROM settings WHERE key = 'auth_password_changed'").fetchone():
        connection.execute("INSERT INTO settings (key, value) VALUES ('auth_password_changed', '0')")
    if not connection.execute("SELECT 1 FROM settings WHERE key = 'auth_auto_lock_days'").fetchone():
        connection.execute(
            "INSERT INTO settings (key, value) VALUES ('auth_auto_lock_days', ?)",
            (str(DEFAULT_AUTO_LOCK_DAYS),),
        )


def get_auth_settings(connection) -> dict:
    rows = connection.execute(
        "SELECT key, value FROM settings WHERE key IN ('auth_password_hash', 'auth_password_changed', 'auth_auto_lock_days')"
    ).fetchall()
    values = {row["key"]: row["value"] for row in rows}
    days = int(values.get("auth_auto_lock_days", DEFAULT_AUTO_LOCK_DAYS))
    return {
        "password_hash": values.get("auth_password_hash", ""),
        "password_changed": values.get("auth_password_changed") == "1",
        "auto_lock_days": days if days in AUTO_LOCK_DAYS else DEFAULT_AUTO_LOCK_DAYS,
    }


def is_authenticated(request: Request, touch: bool = True) -> bool:
    """Validate the signed-in browser session and refresh its inactivity window."""
    if not get_settings().auth_enabled:
        return True
    token = request.cookies.get(SESSION_COOKIE)
    if not token:
        return False
    with database() as connection:
        auth_settings = get_auth_settings(connection)
        row = connection.execute(
            "SELECT id_hash, last_seen_at FROM auth_sessions WHERE id_hash = ?",
            (_session_hash(token),),
        ).fetchone()
        if row is None:
            return False
        try:
            last_seen = _parse_timestamp(row["last_seen_at"])
        except ValueError:
            connection.execute("DELETE FROM auth_sessions WHERE id_hash = ?", (row["id_hash"],))
            return False
        if datetime.now(UTC) - last_seen >= timedelta(days=auth_settings["auto_lock_days"]):
            connection.execute("DELETE FROM auth_sessions WHERE id_hash = ?", (row["id_hash"],))
            return False
        if touch:
            connection.execute(
                "UPDATE auth_sessions SET last_seen_at = ? WHERE id_hash = ?",
                (now_iso(), row["id_hash"]),
            )
        return True


def create_session(request: Request) -> tuple[str, int]:
    """Create a random server-side session token and return its browser max age."""
    token = secrets.token_urlsafe(32)
    with database() as connection:
        settings = get_auth_settings(connection)
        timestamp = now_iso()
        connection.execute(
            "INSERT INTO auth_sessions (id_hash, created_at, last_seen_at) VALUES (?, ?, ?)",
            (_session_hash(token), timestamp, timestamp),
        )
    return token, settings["auto_lock_days"] * 24 * 60 * 60


def delete_session(request: Request) -> None:
    token = request.cookies.get(SESSION_COOKIE)
    if token:
        with database() as connection:
            connection.execute("DELETE FROM auth_sessions WHERE id_hash = ?", (_session_hash(token),))


def delete_other_sessions(request: Request) -> None:
    token = request.cookies.get(SESSION_COOKIE)
    with database() as connection:
        if token:
            connection.execute("DELETE FROM auth_sessions WHERE id_hash != ?", (_session_hash(token),))
        else:
            connection.execute("DELETE FROM auth_sessions")


def session_max_age() -> int:
    with database() as connection:
        return get_auth_settings(connection)["auto_lock_days"] * 24 * 60 * 60


def set_session_cookie(response: Response, request: Request, token: str, max_age: int) -> None:
    """Keep browser sessions private and align their lifetime with the inactivity policy."""
    response.set_cookie(
        SESSION_COOKIE,
        token,
        max_age=max_age,
        httponly=True,
        samesite="lax",
        secure=request.url.scheme == "https",
        path="/",
    )