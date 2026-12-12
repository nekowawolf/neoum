"""Authenticated, size-bounded uploads and private original-file retrieval."""

import json
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import Response
from starlette.concurrency import run_in_threadpool

from app.database import database, now_iso
from app.services.attachments import MAX_FILE_BYTES, attachment_metadata, prune_pending_uploads, read_attachment

router = APIRouter(prefix="/api/attachments", tags=["attachments"])


def store_attachment(attachment_id: str, name: str, mime_type: str, data: bytes, parts: list[dict]) -> dict:
    with database() as connection:
        prune_pending_uploads(connection)
        existing = connection.execute("SELECT * FROM attachments WHERE id = ?", (attachment_id,)).fetchone()
        if existing:
            if existing["name"] == name and existing["data"] == data:
                return attachment_metadata(existing)
            raise HTTPException(status_code=409, detail="This attachment ID is already in use. Attach the file again.")
        pending = connection.execute("SELECT COALESCE(SUM(size), 0) FROM attachments WHERE message_id IS NULL").fetchone()[0]
        if pending + len(data) > 400 * 1024 * 1024:
            raise HTTPException(status_code=413, detail="Pending uploads exceed 400 MB. Send existing files or try again after pending uploads expire.")
        connection.execute(
            "INSERT INTO attachments (id, name, size, mime_type, data, content, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
            (attachment_id, name, len(data), mime_type, data, json.dumps(parts, ensure_ascii=True), now_iso()),
        )
        row = connection.execute("SELECT id, name, size, mime_type FROM attachments WHERE id = ?", (attachment_id,)).fetchone()
        return attachment_metadata(row)


@router.put("/{attachment_id}")
async def upload_attachment(attachment_id: UUID, request: Request, name: str = Query(min_length=1, max_length=255)) -> dict:
    """Stream the original bytes with a hard limit before starting document extraction."""
    if any(ord(character) < 32 for character in name):
        raise HTTPException(status_code=422, detail="File names cannot contain control characters.")
    length = request.headers.get("content-length")
    if length and (not length.isdigit() or int(length) > MAX_FILE_BYTES):
        raise HTTPException(status_code=413, detail="Each attachment must be 20 MB or smaller.")
    data = bytearray()
    async for chunk in request.stream():
        if len(data) + len(chunk) > MAX_FILE_BYTES:
            raise HTTPException(status_code=413, detail="Each attachment must be 20 MB or smaller.")
        data.extend(chunk)
    mime_type = request.headers.get("content-type", "application/octet-stream").split(";", 1)[0].strip().lower()
    if len(mime_type) > 255:
        raise HTTPException(status_code=422, detail="Invalid file content type.")
    original = bytes(data)
    parts = await read_attachment(original, name, mime_type)
    return await run_in_threadpool(store_attachment, str(attachment_id), name, mime_type, original, parts)


@router.get("/{attachment_id}")
def download_attachment(attachment_id: UUID) -> Response:
    """Serve originals as downloads so uploaded HTML and SVG cannot execute inline."""
    with database() as connection:
        row = connection.execute("SELECT data FROM attachments WHERE id = ? AND message_id IS NOT NULL", (str(attachment_id),)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Attachment not found.")
    return Response(content=row["data"], media_type="application/octet-stream", headers={
        "Content-Disposition": "attachment", "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store",
    })