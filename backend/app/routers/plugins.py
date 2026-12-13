"""Workspace-scoped discovery, installation and activation of text skill folders."""

import asyncio
import sqlite3
from uuid import uuid4

from fastapi import APIRouter, HTTPException, Request
from starlette.concurrency import run_in_threadpool

from app.database import database, now_iso
from app.services.plugins import (
    MAX_PLUGINS,
    MAX_SKILL_BYTES,
    PluginDiscovery,
    PluginImport,
    PluginUpdate,
    folder_reasons,
    parse_skill,
    plugin_metadata,
)
from app.services.skill_discovery import bounded_import, discover_skills, fetch_skill_folder

router = APIRouter(prefix="/api/plugins", tags=["plugins"])
IMPORTS = asyncio.Semaphore(2)


def _load_plugin(connection: sqlite3.Connection, plugin_id: str) -> sqlite3.Row:
    row = connection.execute("SELECT * FROM plugins WHERE id = ?", (plugin_id,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Plugin not found.")
    return row


@router.get("")
def list_plugins() -> list[dict]:
    with database() as connection:
        rows = connection.execute("SELECT * FROM plugins ORDER BY built_in DESC, name COLLATE NOCASE, id").fetchall()
        return [plugin_metadata(row) for row in rows]


def _install(skill: dict, files: dict[str, str], source_url: str, source_commit: str) -> dict:
    size = sum(len(content.encode("utf-8")) for content in files.values())
    if size > MAX_SKILL_BYTES:
        raise ValueError("A skill folder must be 2 MB or smaller, including supporting files.")
    with database() as connection:
        connection.execute("BEGIN IMMEDIATE")
        if connection.execute("SELECT 1 FROM plugins WHERE slug = ?", (skill["slug"],)).fetchone():
            raise HTTPException(status_code=409, detail="This skill is already installed.")
        if connection.execute("SELECT COUNT(*) FROM plugins").fetchone()[0] >= MAX_PLUGINS:
            raise HTTPException(status_code=409, detail="You can install up to 6 plugins, including Humanizer.")
        plugin_id, timestamp = str(uuid4()), now_iso()
        connection.execute(
            """INSERT INTO plugins (id, slug, name, description, version, instructions,
               source_url, source_commit, size_bytes, active, built_in, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)""",
            (plugin_id, skill["slug"], skill["name"], skill["description"], skill["version"],
             skill["instructions"], source_url, source_commit, size, timestamp, timestamp),
        )
        connection.executemany("INSERT INTO plugin_files (plugin_id, path, content) VALUES (?, ?, ?)",
                               [(plugin_id, path, content) for path, content in files.items()])
        return plugin_metadata(_load_plugin(connection, plugin_id))


@router.post("/discover")
async def discover_plugins(payload: PluginDiscovery, request: Request) -> dict:
    try:
        async with IMPORTS:
            result = await bounded_import(discover_skills(request.app.state.http_client, payload.url))
        with database() as connection:
            installed = {row[0] for row in connection.execute("SELECT slug FROM plugins")}
        for skill in result["skills"]:
            skill["installed"] = skill["slug"] in installed
        return result
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


@router.post("", status_code=201)
async def install_plugin(payload: PluginImport, request: Request) -> dict:
    """Revalidate the selected immutable folder before saving its text resources."""
    try:
        async with IMPORTS:
            if payload.url.strip():
                skill, files, source_url = await bounded_import(fetch_skill_folder(
                    request.app.state.http_client, payload.url, payload.commit, payload.path,
                ))
                commit = payload.commit
            else:
                skill = parse_skill(payload.content)
                files = {"SKILL.md": payload.content}
                reasons = folder_reasons(skill, {"SKILL.md": {"size": skill["size_bytes"], "mode": "100644"}}, files)
                if reasons:
                    raise ValueError(" ".join(reasons[:3]))
                source_url, commit = "", ""
            return await run_in_threadpool(_install, skill, files, source_url, commit)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


@router.patch("/{plugin_id}")
def update_plugin(plugin_id: str, payload: PluginUpdate) -> dict:
    with database() as connection:
        _load_plugin(connection, plugin_id)
        connection.execute("UPDATE plugins SET active = ?, updated_at = ? WHERE id = ?", (int(payload.active), now_iso(), plugin_id))
        return plugin_metadata(_load_plugin(connection, plugin_id))


@router.delete("/{plugin_id}", status_code=204)
def delete_plugin(plugin_id: str) -> None:
    with database() as connection:
        connection.execute("BEGIN IMMEDIATE")
        row = _load_plugin(connection, plugin_id)
        if row["built_in"]:
            raise HTTPException(status_code=409, detail="Humanizer is built in. You can deactivate it, but cannot uninstall it.")
        connection.execute("DELETE FROM plugins WHERE id = ?", (plugin_id,))