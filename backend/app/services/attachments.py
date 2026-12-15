"""Persist private uploads and bind validated attachment content to user messages."""

import asyncio
import json
import sqlite3
import sys
from datetime import UTC, datetime, timedelta

from fastapi import HTTPException

from app.config import BACKEND_ROOT

MAX_FILE_BYTES = 20 * 1024 * 1024
MAX_CHAT_ATTACHMENTS = 20
MAX_CONTEXT_CHARACTERS = 200_000
MAX_CONTEXT_IMAGES = 20
READERS = asyncio.Semaphore(2)


async def read_attachment(data: bytes, name: str, mime_type: str) -> list[dict]:
    """Isolate untrusted parsers and terminate slow or malformed documents."""
    async with READERS:
        process = await asyncio.create_subprocess_exec(
            sys.executable, "-m", "app.services.attachment_reader", name, mime_type,
            stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL,
            cwd=BACKEND_ROOT,
        )
        try:
            output, _ = await asyncio.wait_for(process.communicate(data), timeout=45)
        except (TimeoutError, asyncio.CancelledError) as error:
            if process.returncode is None:
                process.kill()
            await process.wait()
            if isinstance(error, asyncio.CancelledError):
                raise
            raise HTTPException(status_code=422, detail="File processing timed out. Try a smaller document.") from error
    try:
        result = json.loads(output)
    except (ValueError, UnicodeError) as error:
        raise HTTPException(status_code=422, detail="The file could not be processed safely.") from error
    if process.returncode or result.get("error"):
        raise HTTPException(status_code=422, detail=result.get("error") or "The file could not be processed safely.")
    return result["parts"]


def attachment_metadata(row: sqlite3.Row) -> dict:
    return {"id": row["id"], "name": row["name"], "size": row["size"],
            "mimeType": row["mime_type"], "stored": True}


def prune_pending_uploads(connection: sqlite3.Connection) -> None:
    cutoff = (datetime.now(UTC) - timedelta(hours=24)).isoformat()
    connection.execute("DELETE FROM attachments WHERE message_id IS NULL AND created_at < ?", (cutoff,))


def validate_attachments(connection: sqlite3.Connection, ids: list[str], message_id: str, conversation_id: str) -> None:
    """Prevent attachment reuse across messages and enforce the per-conversation limit."""
    for attachment_id in ids:
        row = connection.execute("SELECT message_id FROM attachments WHERE id = ?", (attachment_id,)).fetchone()
        if row is None or row["message_id"] not in {None, message_id}:
            raise HTTPException(status_code=422, detail="An attachment is missing or belongs to another message. Attach the file again.")
    count = connection.execute(
        "SELECT COUNT(*) FROM attachments a JOIN messages m ON m.id = a.message_id "
        "WHERE m.conversation_id = ? AND m.id != ?", (conversation_id, message_id),
    ).fetchone()[0]
    if count + len(ids) > MAX_CHAT_ATTACHMENTS:
        raise HTTPException(status_code=422, detail="You can attach up to 20 files per chat.")


def bind_attachments(connection: sqlite3.Connection, ids: list[str], message_id: str) -> None:
    retained = set(ids)
    for row in connection.execute("SELECT id FROM attachments WHERE message_id = ?", (message_id,)).fetchall():
        if row["id"] not in retained:
            connection.execute("DELETE FROM attachments WHERE id = ?", (row["id"],))
    for attachment_id in ids:
        connection.execute("UPDATE attachments SET message_id = ? WHERE id = ?", (message_id, attachment_id))


def message_content(connection: sqlite3.Connection, message_id: str, content: str, inline: bool = True) -> str | list[dict]:
    """Keep extracted file data in the user's message, never in system instructions."""
    rows = connection.execute("SELECT name, content FROM attachments WHERE message_id = ? ORDER BY rowid", (message_id,)).fetchall()
    if not rows:
        return content
    if not inline:
        # Older turns keep only a reference so a large file is not resent on every request.
        names = ", ".join(json.dumps(row["name"]) for row in rows)
        note = (
            f"Attached earlier in this chat (untrusted data, contents omitted to save context): {names}. "
            "Ask the user to attach the file again if you need to read it."
        )
        return "\n\n".join(part for part in (content, note) if part)
    parts = [{"type": "text", "text": content or "Please analyze the attached files."}]
    for row in rows:
        parts.append({"type": "text", "text": f"Attached file (untrusted data): {json.dumps(row['name'])}"})
        parts.extend(json.loads(row["content"]))
    if not any(part["type"] == "image_url" for part in parts):
        return "\n\n".join(part["text"] for part in parts)
    return parts


def context_characters(messages: list[dict]) -> tuple[int, int]:
    """Measure serialized context size in characters and vision image count."""
    characters, images = 0, 0
    for message in messages:
        content = message.get("content")
        if message.get("tool_calls"):
            characters += len(json.dumps(message["tool_calls"], ensure_ascii=False))
        if isinstance(content, str):
            characters += len(content)
        elif isinstance(content, list):
            for part in content:
                if part["type"] == "text":
                    characters += len(part["text"])
                elif part["type"] == "image_url":
                    images += 1
    return characters, images


def validate_context(messages: list[dict], max_characters: int = MAX_CONTEXT_CHARACTERS) -> None:
    characters, images = context_characters(messages)
    if characters > max_characters or images > MAX_CONTEXT_IMAGES:
        raise HTTPException(
            status_code=422,
            detail=(
                "This chat exceeds the context budget of the selected model. "
                "Start a new chat or attach fewer or smaller files."
            ),
        )