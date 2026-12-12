"""Private Library browsing and removal without deleting chat attachments."""

from fastapi import APIRouter, HTTPException, status

from app.database import database
from app.services.library import library_chats, library_items

router = APIRouter(prefix="/api/library", tags=["library"])


@router.get("")
def list_library_chats() -> list[dict]:
    with database() as connection:
        return library_chats(connection)


@router.get("/{conversation_id}")
def get_chat_library(conversation_id: str) -> dict:
    with database() as connection:
        chat = connection.execute("SELECT id, title FROM conversations WHERE id = ?", (conversation_id,)).fetchone()
        if not chat:
            raise HTTPException(status_code=404, detail="Chat not found.")
        return {"id": chat["id"], "title": chat["title"], "items": library_items(connection, conversation_id)}


@router.delete("/{conversation_id}/items/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_library_item(conversation_id: str, item_id: str) -> None:
    """Remove only the Library entry; its original chat file remains available."""
    with database() as connection:
        connection.execute("DELETE FROM library_items WHERE id = ? AND conversation_id = ?", (item_id, conversation_id))