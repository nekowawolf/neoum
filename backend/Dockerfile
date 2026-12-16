FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    UV_LINK_MODE=copy

WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates fontconfig fonts-liberation libarchive13 \
    && rm -rf /var/lib/apt/lists/* \
    && pip install --no-cache-dir uv

COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

COPY app ./app
COPY run.py ./run.py

RUN groupadd --system neoum \
    && useradd --system --gid neoum --home-dir /app --no-create-home neoum \
    && mkdir -p /data \
    && chown -R neoum:neoum /app /data

ENV PATH="/app/.venv/bin:$PATH" \
    NEOUM_DATABASE_PATH=/data/neoum.sqlite3

USER neoum
EXPOSE 8000

CMD ["python", "run.py"]