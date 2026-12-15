"""FastAPI application entry point for Neoum's local backend."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from app.auth import SESSION_COOKIE, is_authenticated, session_max_age, set_session_cookie
from app.config import get_settings
from app.database import database, initialize_database
from app.routers import (
    attachments,
    auth,
    chat,
    conversations,
    library,
    permissions,
    plugins,
    providers,
    remotes,
    secure_store,
)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    """Prepare persistent SQLite storage and reuse one async provider client."""
    initialize_database()
    with database() as connection:
        # A restarted process cannot resume an old tool coroutine. Fail closed.
        connection.execute("UPDATE permission_requests SET status = 'cancelled' WHERE status = 'pending'")
        connection.execute("UPDATE secure_input_requests SET status = 'cancelled' WHERE status = 'pending'")
    app.state.http_client = httpx.AsyncClient(
        follow_redirects=False,
        limits=httpx.Limits(max_connections=32, max_keepalive_connections=16),
        headers={"User-Agent": "Neoum/0.0.1"},
    )
    try:
        yield
    finally:
        await app.state.http_client.aclose()


settings = get_settings()
app = FastAPI(title="Neoum API", version="0.0.1", lifespan=lifespan)
app.include_router(auth.router)
app.include_router(chat.router)
app.include_router(conversations.router)
app.include_router(providers.router)
app.include_router(remotes.router)
app.include_router(attachments.router)
app.include_router(permissions.router)
app.include_router(library.router)
app.include_router(secure_store.router)
app.include_router(plugins.router)


@app.middleware("http")
async def require_workspace_auth(request: Request, call_next):
    """Protect the self-hosted API while leaving liveness and login publicly reachable."""
    public_paths = {"/api/health", "/api/auth/status", "/api/auth/login"}
    if request.method == "OPTIONS" or not settings.auth_enabled:
        return await call_next(request)
    origin = request.headers.get("origin")
    if request.method not in {"GET", "HEAD"} and origin:
        allowed_origins = {*settings.cors_origins, str(request.base_url).rstrip("/")}
        if origin.rstrip("/") not in allowed_origins:
            return JSONResponse(status_code=403, content={"detail": "This origin cannot access the workspace."})
    if request.url.path in public_paths:
        return await call_next(request)
    if not await run_in_threadpool(is_authenticated, request):
        return JSONResponse(status_code=401, content={"detail": "Sign in to access this workspace."})
    response = await call_next(request)
    token = request.cookies.get(SESSION_COOKIE)
    if token and request.url.path != "/api/auth/logout":
        max_age = await run_in_threadpool(session_max_age)
        set_session_cookie(response, request, token, max_age)
    return response


app.add_middleware(
    CORSMiddleware,
    allow_origins=list(settings.cors_origins),
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Accept"],
)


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