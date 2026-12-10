"""FastAPI application entry point for Neoum's local backend."""

from contextlib import asynccontextmanager
from collections.abc import AsyncIterator

import httpx
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.encoders import jsonable_encoder

from app.config import get_settings
from app.database import initialize_database
from app.routers import chat, conversations, providers, remotes


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    """Prepare persistent SQLite storage and reuse one async provider client."""
    initialize_database()
    app.state.http_client = httpx.AsyncClient(
        follow_redirects=False,
        limits=httpx.Limits(max_connections=32, max_keepalive_connections=16),
        headers={"User-Agent": "Neoum/0.1.0"},
    )
    try:
        yield
    finally:
        await app.state.http_client.aclose()


settings = get_settings()
app = FastAPI(title="Neoum API", version="0.1.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=list(settings.cors_origins),
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Accept"],
)
app.include_router(chat.router)
app.include_router(conversations.router)
app.include_router(providers.router)
app.include_router(remotes.router)


@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, error: RequestValidationError) -> JSONResponse:
    """Return validation details without echoing submitted credentials or chat content."""
    details = [
        {key: value for key, value in item.items() if key not in {"input", "ctx"}}
        for item in error.errors()
    ]
    return JSONResponse(status_code=422, content={"detail": jsonable_encoder(details)})


@app.get("/api/health", tags=["workspace"])
def health() -> dict[str, str]:
    """Expose a minimal liveness response without returning settings or secrets."""
    return {"status": "ok", "application": "Neoum"}