"""Permission policy and in-chat approval endpoints."""

from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict

from app.database import database
from app.services.permissions import get_permission, get_permission_mode, resolve_permission

router = APIRouter(prefix="/api/permissions", tags=["permissions"])


class PermissionSettingsUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    mode: Literal["ask", "full_access"]


class PermissionDecision(BaseModel):
    model_config = ConfigDict(extra="forbid")

    decision: Literal["approved", "rejected"]


@router.get("/settings")
def permission_settings() -> dict[str, str]:
    with database() as connection:
        return {"mode": get_permission_mode(connection)}


@router.patch("/settings")
def update_permission_settings(payload: PermissionSettingsUpdate) -> dict[str, str]:
    with database() as connection:
        connection.execute(
            "INSERT INTO settings (key, value) VALUES ('permission_mode', ?) "
            "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            (payload.mode,),
        )
        return {"mode": payload.mode}


@router.post("/{request_id}")
def decide_permission(request_id: str, payload: PermissionDecision) -> dict:
    return resolve_permission(request_id, payload.decision)


@router.get("/{request_id}")
def permission_request(request_id: str) -> dict:
    return get_permission(request_id)