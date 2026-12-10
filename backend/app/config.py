"""Environment-backed configuration for the self-hosted API."""

from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from dotenv import load_dotenv

BACKEND_ROOT = Path(__file__).resolve().parents[1]
load_dotenv(BACKEND_ROOT / ".env")


@dataclass(frozen=True)
class Settings:
    database_path: Path
    master_key: str
    cors_origins: tuple[str, ...]
    host: str
    port: int
    auth_enabled: bool


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Load configuration once and keep database secrets out of API responses."""
    from os import environ

    raw_path = environ.get("NEOUM_DATABASE_PATH", "./data/neoum.sqlite3")
    database_path = Path(raw_path).expanduser()
    if not database_path.is_absolute():
        database_path = (BACKEND_ROOT / database_path).resolve()

    origins = tuple(
        origin.strip().rstrip("/")
        for origin in environ.get(
            "NEOUM_CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000"
        ).split(",")
        if origin.strip()
    )

    host = environ.get("NEOUM_HOST", "127.0.0.1")
    explicit_auth = environ.get("NEOUM_AUTH_ENABLED")
    auth_enabled = (
        explicit_auth.strip().lower() in {"1", "true", "yes", "on"}
        if explicit_auth is not None
        else host.strip().lower() not in {"127.0.0.1", "localhost", "::1"}
    )

    return Settings(
        database_path=database_path,
        master_key=environ.get("NEOUM_MASTER_KEY", ""),
        cors_origins=origins,
        host=host,
        port=int(environ.get("NEOUM_PORT", "8000")),
        auth_enabled=auth_enabled,
    )