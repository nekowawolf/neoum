"""Encryption helpers for credentials stored in the local database."""

import hashlib
import hmac
import secrets

from cryptography.fernet import Fernet, InvalidToken
from fastapi import HTTPException, status

from app.config import get_settings

DEFAULT_PASSWORD = "1212"
PASSWORD_ALGORITHM = "pbkdf2_sha256"
PASSWORD_ITERATIONS = 600_000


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


def hash_password(password: str) -> str:
    """Hash an access password with a unique salt before durable storage."""
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, PASSWORD_ITERATIONS)
    return f"{PASSWORD_ALGORITHM}${PASSWORD_ITERATIONS}${salt.hex()}${digest.hex()}"


def verify_password(password: str, encoded: str) -> bool:
    """Verify a password without exposing the stored hash or using plain text comparison."""
    try:
        algorithm, iterations, salt_hex, digest_hex = encoded.split("$", 3)
        if algorithm != PASSWORD_ALGORITHM:
            return False
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(digest_hex)
        actual = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, int(iterations))
        return hmac.compare_digest(actual, expected)
    except (TypeError, ValueError):
        return False