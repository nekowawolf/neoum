"""OpenAI-compatible provider and model management endpoints."""

import logging
import sqlite3
import asyncio
from uuid import uuid4

import httpx
from fastapi import APIRouter, HTTPException, Request, status

from app.database import database, now_iso
from app.schemas import (
    DefaultModelRequest,
    ModelsResponse,
    ProviderCreate,
    ProviderResponse,
    ProviderUpdate,
    ProviderDefault,
    ModelTestRequest,
)
from app.security import decrypt_api_key, encrypt_api_key
from app.services.models import fetch_models

router = APIRouter(prefix="/api", tags=["providers"])
logger = logging.getLogger(__name__)


def _provider_json(row: sqlite3.Row, default_id: str | None = None) -> dict:
    """Return provider metadata without ever serializing an encrypted API key."""
    return {
        "id": row["id"],
        "name": row["name"],
        "baseUrl": row["base_url"],
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
        "active": bool(row["active"]),
        "isDefault": row["id"] == default_id,
    }


def _load_provider(connection: sqlite3.Connection, provider_id: str) -> sqlite3.Row:
    row = connection.execute(
        "SELECT id, name, base_url, encrypted_api_key, created_at, updated_at, active "
        "FROM providers WHERE id = ?",
        (provider_id,),
    ).fetchone()
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Provider not found.")
    return row


@router.get("/providers", response_model=list[ProviderResponse])
def list_providers() -> list[dict]:
    """List configured providers without returning any key material."""
    with database() as connection:
        rows = connection.execute(
            "SELECT id, name, base_url, created_at, updated_at, active FROM providers "
            "ORDER BY name COLLATE NOCASE"
        ).fetchall()
        default = connection.execute("SELECT value FROM settings WHERE key = 'default_provider_id'").fetchone()
        return [_provider_json(row, default[0] if default else None) for row in rows]


@router.post("/providers", response_model=ProviderResponse, status_code=status.HTTP_201_CREATED)
async def create_provider(provider: ProviderCreate, request: Request) -> dict:
    """Verify a provider before encrypting and saving its credentials."""
    provider_id = str(uuid4())
    timestamp = now_iso()
    models = await fetch_models(
        request.app.state.http_client, provider.base_url, provider.api_key
    )
    if not models:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="The provider connected successfully but returned no models.",
        )
    encrypted_api_key = encrypt_api_key(provider.api_key)
    with database() as connection:
        connection.execute("BEGIN IMMEDIATE")
        if connection.execute("SELECT COUNT(*) FROM providers").fetchone()[0] >= 6:
            raise HTTPException(status_code=409, detail="You can connect up to 6 providers.")
        connection.execute(
            """INSERT INTO providers (id, name, base_url, encrypted_api_key, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?)""",
            (provider_id, provider.name, provider.base_url, encrypted_api_key, timestamp, timestamp),
        )
        row = _load_provider(connection, provider_id)
        default = connection.execute("SELECT value FROM settings WHERE key = 'default_provider_id'").fetchone()
        if not default:
            connection.execute("INSERT INTO settings (key, value) VALUES ('default_provider_id', ?)", (provider_id,))
            connection.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('default_model_id', ?)", (f"{provider_id}:{models[0]['id']}",))
        return _provider_json(row, default[0] if default else provider_id)


def _reconcile_default(connection: sqlite3.Connection) -> None:
    default = connection.execute("SELECT value FROM settings WHERE key = 'default_provider_id'").fetchone()
    if default and connection.execute("SELECT 1 FROM providers WHERE id = ? AND active = 1", (default[0],)).fetchone():
        return
    connection.execute("DELETE FROM settings WHERE key IN ('default_provider_id', 'default_model_id')")
    fallback = connection.execute("SELECT id FROM providers WHERE active = 1 ORDER BY created_at LIMIT 1").fetchone()
    if fallback:
        connection.execute("INSERT INTO settings (key, value) VALUES ('default_provider_id', ?)", (fallback[0],))


@router.post("/providers/validate")
async def validate_provider(provider: ProviderCreate, request: Request) -> dict:
    models = await fetch_models(request.app.state.http_client, provider.base_url, provider.api_key)
    if not models:
        raise HTTPException(status_code=422, detail="Connected, but no models are available.")
    return {"ok": True, "message": "API key verified."}


@router.put("/providers/default", status_code=204)
def set_default_provider(selection: ProviderDefault) -> None:
    with database() as connection:
        provider = _load_provider(connection, str(selection.provider_id))
        if not provider["active"]:
            raise HTTPException(status_code=409, detail="Activate this provider first.")
        connection.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('default_provider_id', ?)", (provider["id"],))
        connection.execute("DELETE FROM settings WHERE key = 'default_model_id' AND value NOT LIKE ?", (f"{provider['id']}:%",))


@router.patch("/providers/{provider_id}", response_model=ProviderResponse)
async def update_provider(provider_id: str, update: ProviderUpdate, request: Request) -> dict:
    changes = update.model_dump(exclude_unset=True)
    if not changes:
        raise HTTPException(status_code=422, detail="Provide at least one provider setting to update.")
    with database() as connection:
        current = dict(_load_provider(connection, provider_id))

    base_url = changes.get("base_url", current["base_url"])
    api_key = changes.get("api_key") or decrypt_api_key(current["encrypted_api_key"])
    if "base_url" in changes or "api_key" in changes:
        models = await fetch_models(request.app.state.http_client, base_url, api_key)
        if not models:
            raise HTTPException(status_code=422, detail="The provider connected successfully but returned no models.")

    assignments = {key: value for key, value in changes.items() if key in {"name", "base_url", "active"}}
    if "active" in assignments:
        assignments["active"] = int(assignments["active"])
    if "api_key" in changes:
        assignments["encrypted_api_key"] = encrypt_api_key(changes["api_key"])
    assignments["updated_at"] = now_iso()
    with database() as connection:
        _load_provider(connection, provider_id)
        columns = ", ".join(f"{column} = ?" for column in assignments)
        connection.execute(
            f"UPDATE providers SET {columns} WHERE id = ?",
            (*assignments.values(), provider_id),
        )
        _reconcile_default(connection)
        default = connection.execute("SELECT value FROM settings WHERE key = 'default_provider_id'").fetchone()
        return _provider_json(_load_provider(connection, provider_id), default[0] if default else None)


@router.delete("/providers/{provider_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_provider(provider_id: str) -> None:
    """Delete a provider and clear its model as the workspace default, if needed."""
    with database() as connection:
        row = connection.execute("SELECT id FROM providers WHERE id = ?", (provider_id,)).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Provider not found.")
        old_default = connection.execute(
            "SELECT value FROM settings WHERE key = 'default_model_id'"
        ).fetchone()
        connection.execute("DELETE FROM providers WHERE id = ?", (provider_id,))
        if old_default and old_default["value"].startswith(f"{provider_id}:"):
            connection.execute("DELETE FROM settings WHERE key = 'default_model_id'")
        _reconcile_default(connection)


@router.get("/models", response_model=ModelsResponse)
async def list_models(request: Request) -> dict:
    """Aggregate connected provider models and the saved default model."""
    with database() as connection:
        providers = connection.execute(
            "SELECT id, name, base_url, encrypted_api_key FROM providers WHERE active = 1 "
            "ORDER BY created_at, name COLLATE NOCASE"
        ).fetchall()
        default_row = connection.execute(
            "SELECT value FROM settings WHERE key = 'default_model_id'"
        ).fetchone()
        default_model_id = default_row["value"] if default_row else None
        provider_default = connection.execute("SELECT value FROM settings WHERE key = 'default_provider_id'").fetchone()

    async def catalog(row):
        try:
            api_key = decrypt_api_key(row["encrypted_api_key"])
            models = await fetch_models(request.app.state.http_client, row["base_url"], api_key)
        except HTTPException as error:
            logger.info("Skipping unavailable provider %s: HTTP %s", row["id"], error.status_code)
            return [], {"providerId": row["id"], "message": str(error.detail)}
        return [
            {
                "id": f"{row['id']}:{model['id']}",
                "providerId": row["id"],
                "providerName": row["name"],
                "name": model["name"],
                "reasoningEfforts": model["reasoningEfforts"],
            }
            for model in models
        ], None

    catalogs = await asyncio.gather(*(catalog(row) for row in providers))
    available = [model for models, _ in catalogs for model in models]
    errors = [error for _, error in catalogs if error]

    if default_model_id and not any(model["id"] == default_model_id for model in available):
        default_model_id = None
    if default_model_id is None and available:
        preferred = next((model for model in available if provider_default and model["providerId"] == provider_default[0]), available[0])
        default_model_id = preferred["id"]
        with database() as connection:
            connection.execute(
                """INSERT INTO settings (key, value) VALUES ('default_model_id', ?)
                   ON CONFLICT(key) DO UPDATE SET value = excluded.value""",
                (default_model_id,),
            )

    return {"models": available, "defaultModelId": default_model_id, "errors": errors}


@router.put("/models/default", status_code=status.HTTP_204_NO_CONTENT)
async def set_default_model(selection: DefaultModelRequest, request: Request) -> None:
    """Persist a selected model only after its provider confirms the model exists."""
    try:
        provider_id, model_id = selection.model_id.split(":", maxsplit=1)
    except ValueError as error:
        raise HTTPException(status_code=400, detail="Select a connected provider model.") from error
    if not provider_id or not model_id:
        raise HTTPException(status_code=400, detail="Select a connected provider model.")

    with database() as connection:
        provider = dict(_load_provider(connection, provider_id))
    if not provider["active"]:
        raise HTTPException(status_code=409, detail="Activate this provider first.")
    api_key = decrypt_api_key(provider["encrypted_api_key"])
    available = await fetch_models(request.app.state.http_client, provider["base_url"], api_key)
    if not any(model["id"] == model_id for model in available):
        raise HTTPException(status_code=422, detail="That model is no longer available.")
    with database() as connection:
        connection.execute(
            """INSERT INTO settings (key, value) VALUES ('default_model_id', ?)
               ON CONFLICT(key) DO UPDATE SET value = excluded.value""",
            (selection.model_id,),
        )


@router.post("/models/test")
async def test_selected_model(selection: ModelTestRequest, request: Request) -> dict:
    provider_id, _, model_id = selection.model_id.partition(":")
    with database() as connection:
        provider = dict(_load_provider(connection, provider_id))
    if not provider["active"]:
        raise HTTPException(status_code=409, detail="Activate this provider first.")
    key = decrypt_api_key(provider["encrypted_api_key"])
    models = await fetch_models(request.app.state.http_client, provider["base_url"], key)
    model = next((item for item in models if item["id"] == model_id), None)
    if not model:
        raise HTTPException(status_code=422, detail="Model is no longer available.")
    body = {"model": model_id, "stream": False, "messages": [{"role": "user", "content": "Connection test. Reply with OK."}]}
    if selection.reasoning_effort:
        if selection.reasoning_effort not in model["reasoningEfforts"]:
            raise HTTPException(status_code=422, detail="This model does not support that effort level.")
        body["reasoning_effort"] = selection.reasoning_effort
    try:
        response = await request.app.state.http_client.post(f"{provider['base_url']}/chat/completions", headers={"Authorization": f"Bearer {key}"}, json=body, timeout=90)
        response.raise_for_status()
        data = response.json()
        if not data.get("choices") or not data["choices"][0].get("message", {}).get("content"):
            raise ValueError("Missing model response")
    except httpx.TimeoutException as error:
        raise HTTPException(status_code=504, detail="The model timed out. Try again.") from error
    except httpx.HTTPStatusError as error:
        raise HTTPException(status_code=502, detail=f"Model test failed (HTTP {error.response.status_code}).") from error
    except (httpx.HTTPError, ValueError, AttributeError, TypeError, KeyError) as error:
        raise HTTPException(status_code=502, detail="Could not verify this model's response.") from error
    return {"ok": True}