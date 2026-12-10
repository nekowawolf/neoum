"""Password login and access-security settings for self-hosted Neoum."""

from typing import Literal
from threading import Lock
from time import monotonic

from fastapi import APIRouter, HTTPException, Request, Response, status
from pydantic import BaseModel, ConfigDict, Field

from app.auth import (
    AUTO_LOCK_DAYS,
    SESSION_COOKIE,
    create_session,
    delete_other_sessions,
    delete_session,
    get_auth_settings,
    is_authenticated,
    session_max_age,
    set_session_cookie,
)
from app.config import get_settings
from app.database import database
from app.security import DEFAULT_PASSWORD, hash_password, verify_password

router = APIRouter(prefix="/api/auth", tags=["authentication"])
_login_attempts: dict[str, list[float]] = {}
_login_attempts_lock = Lock()


def _limit_login_attempts(request: Request) -> None:
    """Bound password guesses per client without trusting forwarded client headers."""
    client = request.client.host if request.client else "unknown"
    timestamp = monotonic()
    with _login_attempts_lock:
        for address in list(_login_attempts):
            recent = [attempt for attempt in _login_attempts[address] if timestamp - attempt < 900]
            if recent:
                _login_attempts[address] = recent
            else:
                del _login_attempts[address]
        attempts = _login_attempts.setdefault(client, [])
        if len(attempts) >= 10:
            raise HTTPException(
                status_code=429,
                detail="Too many sign-in attempts. Please try again in 15 minutes.",
                headers={"Retry-After": "900"},
            )
        attempts.append(timestamp)


class LoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    password: str = Field(min_length=1, max_length=256)


class PasswordChangeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    current_password: str = Field(alias="currentPassword", min_length=1, max_length=256)
    new_password: str = Field(alias="newPassword", min_length=4, max_length=256)


class AccessSettingsUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    auto_lock_days: Literal[3, 6, 12] = Field(alias="autoLockDays")


def _status(request: Request) -> dict:
    if not get_settings().auth_enabled:
        return {"enabled": False, "authenticated": True, "defaultPassword": False}
    with database() as connection:
        settings = get_auth_settings(connection)
    return {
        "enabled": True,
        "authenticated": is_authenticated(request, touch=False),
        "defaultPassword": not settings["password_changed"],
        "autoLockDays": settings["auto_lock_days"],
    }


@router.get("/status")
def auth_status(request: Request, response: Response) -> dict:
    response.headers["Cache-Control"] = "no-store"
    result = _status(request)
    token = request.cookies.get(SESSION_COOKIE)
    if result["enabled"] and result["authenticated"] and token:
        set_session_cookie(response, request, token, session_max_age())
    return result


@router.post("/activity")
def refresh_activity(request: Request) -> dict:
    if not is_authenticated(request):
        raise HTTPException(status_code=401, detail="Sign in to access this workspace.")
    return {"ok": True}


@router.post("/login")
def login(payload: LoginRequest, request: Request, response: Response) -> dict:
    if not get_settings().auth_enabled:
        return {"ok": True}
    _limit_login_attempts(request)
    with database() as connection:
        settings = get_auth_settings(connection)
    if not verify_password(payload.password, settings["password_hash"]):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Incorrect password.")
    delete_session(request)
    token, max_age = create_session(request)
    set_session_cookie(response, request, token, max_age)
    return {"ok": True}


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(request: Request, response: Response) -> None:
    delete_session(request)
    response.delete_cookie(SESSION_COOKIE, path="/")


@router.get("/settings")
def access_settings(request: Request) -> dict:
    if get_settings().auth_enabled and not is_authenticated(request):
        raise HTTPException(status_code=401, detail="Sign in to access workspace security settings.")
    with database() as connection:
        settings = get_auth_settings(connection)
    return {
        "enabled": get_settings().auth_enabled,
        "passwordChanged": settings["password_changed"],
        "autoLockDays": settings["auto_lock_days"],
        "availableAutoLockDays": list(AUTO_LOCK_DAYS),
    }


@router.patch("/settings")
def update_access_settings(payload: AccessSettingsUpdate, request: Request) -> dict:
    if not is_authenticated(request):
        raise HTTPException(status_code=401, detail="Sign in to update workspace security settings.")
    with database() as connection:
        connection.execute(
            "INSERT OR REPLACE INTO settings (key, value) VALUES ('auth_auto_lock_days', ?)",
            (str(payload.auto_lock_days),),
        )
        settings = get_auth_settings(connection)
    response = {"autoLockDays": settings["auto_lock_days"]}
    return response


@router.post("/password")
def change_password(payload: PasswordChangeRequest, request: Request, response: Response) -> dict:
    if not is_authenticated(request):
        raise HTTPException(status_code=401, detail="Sign in to change the workspace password.")
    with database() as connection:
        settings = get_auth_settings(connection)
        if not verify_password(payload.current_password, settings["password_hash"]):
            raise HTTPException(status_code=400, detail="Current password is incorrect.")
        if payload.new_password == payload.current_password:
            raise HTTPException(status_code=400, detail="Choose a password different from your current password.")
        connection.execute(
            "INSERT OR REPLACE INTO settings (key, value) VALUES ('auth_password_hash', ?)",
            (hash_password(payload.new_password),),
        )
        connection.execute(
            "INSERT OR REPLACE INTO settings (key, value) VALUES ('auth_password_changed', ?)",
            ("0" if payload.new_password == DEFAULT_PASSWORD else "1",),
        )
    token = request.cookies.get(SESSION_COOKIE)
    delete_other_sessions(request)
    if token:
        set_session_cookie(response, request, token, session_max_age())
    return {"ok": True}