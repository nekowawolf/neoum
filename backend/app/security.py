"""Encryption helpers for credentials stored in the local database."""

from cryptography.fernet import Fernet, InvalidToken
from fastapi import HTTPException, status

from app.config import get_settings


def _cipher() -> Fernet:
    key = get_settings().master_key
    if not key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Set NEOUM_MASTER_KEY in backend/.env before saving credentials.",
        )
    try:
        return Fernet(key.encode("ascii"))
    except (ValueError, UnicodeEncodeError) as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="NEOUM_MASTER_KEY must be a valid Fernet key.",
        ) from error


def encrypt_api_key(api_key: str) -> str:
    """Encrypt a provider API key before it is written to SQLite."""
    return _cipher().encrypt(api_key.encode("utf-8")).decode("ascii")


def decrypt_api_key(encrypted_api_key: str) -> str:
    """Decrypt a stored provider key only inside a server-side API operation."""
    try:
        return _cipher().decrypt(encrypted_api_key.encode("ascii")).decode("utf-8")
    except (InvalidToken, UnicodeEncodeError, UnicodeDecodeError) as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="A provider API key could not be decrypted. Check NEOUM_MASTER_KEY.",
        ) from error


def encrypt_secret(value: str) -> str:
    """Encrypt remote credentials without exposing them to model or API responses."""
    return _cipher().encrypt(value.encode("utf-8")).decode("ascii")


def decrypt_secret(value: str) -> str:
    """Recover a remote credential only for the duration of a backend operation."""
    try:
        return _cipher().decrypt(value.encode("ascii")).decode("utf-8")
    except (InvalidToken, UnicodeError) as error:
        raise HTTPException(
            status_code=503,
            detail="Remote credentials could not be decrypted. Check NEOUM_MASTER_KEY.",
        ) from error