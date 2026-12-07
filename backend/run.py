"""Run the self-hosted Neoum API using its environment configuration."""

import uvicorn

from app.config import get_settings

settings = get_settings()
uvicorn.run("app.main:app", host=settings.host, port=settings.port, reload=False)