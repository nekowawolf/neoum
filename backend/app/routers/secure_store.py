"""Manage encrypted credentials without returning secret values to callers."""

from fastapi import APIRouter, status

from app.services.secure_inputs import SecureInputAnswer, get_input, resolve_input
from app.services.secure_store import (
    SecureStoreCreate,
    SecureStoreUpdate,
    delete_item,
    list_items,
    save_item,
    update_item,
)

router = APIRouter(prefix="/api/secure-store", tags=["secure store"])


@router.get("")
def get_secure_items() -> list[dict]:
    return list_items()


@router.post("", status_code=status.HTTP_201_CREATED)
def create_secure_item(payload: SecureStoreCreate) -> dict:
    return save_item(payload)


@router.patch("/{item_id}")
def update_secure_item(item_id: str, payload: SecureStoreUpdate) -> dict:
    return update_item(item_id, payload)


@router.get("/inputs/{request_id}")
def get_private_input(request_id: str) -> dict:
    return get_input(request_id)


@router.post("/inputs/{request_id}")
def answer_private_input(request_id: str, payload: SecureInputAnswer) -> dict:
    return resolve_input(request_id, payload)


@router.delete("/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_secure_item(item_id: str) -> None:
    delete_item(item_id)