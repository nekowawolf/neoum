"""SQLite-backed conversation and message history endpoints."""

import sqlite3

from fastapi import APIRouter, HTTPException, Request, status
from pydantic import BaseModel, ConfigDict, Field

from app.database import database, get_conversation, now_iso
from app.schemas import ConversationMessageUpdate, DefaultModelRequest
from app.services.attachments import bind_attachments, validate_attachments
from app.services.compaction import reset_summary
from app.services.permissions import expire_permissions
from app.services.titles import generate_conversation_title

router = APIRouter(prefix="/api/conversations", tags=["conversations"])


class ConversationUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, min_length=1, max_length=60)
    pinned: bool | None = None


def _require_conversation(connection: sqlite3.Connection, conversation_id: str) -> sqlite3.Row:
    row = connection.execute(
        "SELECT id, title, pinned, updated_at FROM conversations WHERE id = ?",
        (conversation_id,),
    ).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Conversation not found.")
    return row


@router.get("")
def list_conversations() -> list[dict]:
    """Return durable conversations in sidebar order."""
    with database() as connection:
        expire_permissions(connection)
        rows = connection.execute(
            """SELECT id, title, pinned, updated_at FROM conversations
               ORDER BY pinned DESC, updated_at DESC"""
        ).fetchall()
        return [get_conversation(connection, row["id"]) for row in rows]


@router.patch("/{conversation_id}")
def update_conversation(conversation_id: str, update: ConversationUpdate) -> dict:
    """Rename a conversation or change its sidebar pin state."""
    changes = update.model_dump(exclude_unset=True)
    if not changes or any(value is None for value in changes.values()):
        raise HTTPException(status_code=422, detail="Provide a title or pin state.")
    with database() as connection:
        _require_conversation(connection, conversation_id)
        if "title" in changes:
            changes["title"] = changes["title"].strip()
            if not changes["title"]:
                raise HTTPException(status_code=422, detail="Conversation title cannot be empty.")
            connection.execute("UPDATE conversations SET title_state = 'manual' WHERE id = ?", (conversation_id,))
        for key, value in changes.items():
            column = "pinned" if key == "pinned" else "title"
            normalized = int(value) if column == "pinned" else value
            connection.execute(
                f"UPDATE conversations SET {column} = ? WHERE id = ?",
                (normalized, conversation_id),
            )
        return get_conversation(connection, conversation_id)  # type: ignore[return-value]


@router.post("/{conversation_id}/title")
async def generate_title(conversation_id: str, payload: DefaultModelRequest, request: Request) -> dict:
    """Generate a short sidebar title without replacing manually renamed chats."""
    return {"title": await generate_conversation_title(request.app.state.http_client, conversation_id, payload.model_id)}


@router.delete("/{conversation_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_conversation(conversation_id: str) -> None:
    """Ensure a conversation is absent, including drafts never persisted by chat."""
    with database() as connection:
        connection.execute("DELETE FROM conversations WHERE id = ?", (conversation_id,))


@router.delete("", status_code=status.HTTP_204_NO_CONTENT)
def delete_all_conversations() -> None:
    """Remove all saved conversations while retaining provider configuration."""
    with database() as connection:
        connection.execute("DELETE FROM conversations")


@router.put("/{conversation_id}/messages/{message_id}")
def edit_user_message(
    conversation_id: str, message_id: str, update: ConversationMessageUpdate
) -> dict:
    """Update a user's message and remove its stale assistant response."""
    updated_content = update.content.strip()
    with database() as connection:
        _require_conversation(connection, conversation_id)
        row = connection.execute(
            "SELECT id, role, position FROM messages WHERE id = ? AND conversation_id = ?",
            (message_id, conversation_id),
        ).fetchone()
        if row is None or row["role"] != "user":
            raise HTTPException(status_code=404, detail="User message not found.")
        attachment_ids = [str(item) for item in update.attachment_ids]
        validate_attachments(connection, attachment_ids, message_id, conversation_id)
        bind_attachments(connection, attachment_ids, message_id)
        next_user = connection.execute(
            """SELECT position FROM messages WHERE conversation_id = ? AND role = 'user'
               AND position > ? ORDER BY position LIMIT 1""",
            (conversation_id, row["position"]),
        ).fetchone()
        end_position = next_user["position"] if next_user else 2**63 - 1
        connection.execute("UPDATE messages SET content = ? WHERE id = ?", (updated_content, message_id))
        connection.execute(
            "DELETE FROM messages WHERE conversation_id = ? AND role = 'assistant' "
            "AND position > ? AND position < ?",
            (conversation_id, row["position"], end_position),
        )
        # An edited message invalidates any summary that may describe the removed turns.
        reset_summary(connection, conversation_id)
        connection.execute(
            "UPDATE conversations SET updated_at = ? WHERE id = ?",
            (now_iso(), conversation_id),
        )
        return get_conversation(connection, conversation_id)  # type: ignore[return-value]