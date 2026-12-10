"""Validated SSH settings shared by remote management and agent tools."""

import re
from ipaddress import ip_address
from typing import Literal

from cryptography.hazmat.primitives.serialization import load_ssh_public_key
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class RemoteAddress(BaseModel):
    model_config = ConfigDict(extra="forbid")

    host: str = Field(min_length=1, max_length=253)
    port: int = Field(default=22, ge=1, le=65535)

    @field_validator("host")
    @classmethod
    def validate_host(cls, value: str) -> str:
        value = value.strip().strip("[]")
        try:
            ip_address(value)
            return value
        except ValueError:
            pass
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9.:%_-]*", value):
            raise ValueError("Enter a hostname or IP address, not an SSH command.")
        return value


class RemoteCreate(RemoteAddress):
    name: str = Field(min_length=1, max_length=80)
    username: str = Field(min_length=1, max_length=256)
    auth_method: Literal["key", "agent", "password", "none"] = Field(alias="authMethod")
    private_key: str = Field(default="", alias="privateKey", max_length=32768)
    passphrase: str = Field(default="", max_length=4096)
    password: str = Field(default="", max_length=4096)
    host_key: str = Field(alias="hostKey", min_length=1, max_length=8192)
    active: bool = True

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        value = value.strip()
        if not value or any(ord(char) < 32 for char in value):
            raise ValueError("Enter a connection name without control characters.")
        return value

    @field_validator("username")
    @classmethod
    def validate_username(cls, value: str) -> str:
        value = value.strip()
        if not re.fullmatch(r"[A-Za-z0-9_][A-Za-z0-9_.+@=:/-]*", value):
            raise ValueError("Enter a valid SSH username or username token.")
        return value

    @field_validator("host_key")
    @classmethod
    def validate_host_key(cls, value: str) -> str:
        parts = value.strip().split()
        if len(parts) != 2:
            raise ValueError("Verify and trust the server host key first.")
        try:
            load_ssh_public_key(value.strip().encode("ascii"))
        except (ValueError, TypeError, UnicodeError) as error:
            raise ValueError("The server host key is invalid.") from error
        return " ".join(parts)

    @model_validator(mode="after")
    def validate_credentials(self):
        if self.auth_method == "key" and not self.private_key.strip():
            raise ValueError("A private key is required for private key authentication.")
        if self.auth_method == "password" and not self.password:
            raise ValueError("A password is required for password authentication.")
        if "\x00" in self.password or "\x00" in self.passphrase:
            raise ValueError("Credentials cannot contain null characters.")
        return self


class RemoteUpdate(RemoteAddress):
    name: str = Field(min_length=1, max_length=80)
    username: str = Field(min_length=1, max_length=256)
    auth_method: Literal["key", "agent", "password", "none"] = Field(alias="authMethod")
    private_key: str = Field(default="", alias="privateKey", max_length=32768)
    passphrase: str = Field(default="", max_length=4096)
    password: str = Field(default="", max_length=4096)
    host_key: str = Field(alias="hostKey", min_length=1, max_length=8192)
    active: bool = True


class RemoteToggle(BaseModel):
    model_config = ConfigDict(extra="forbid")
    active: bool


class RemoteCommand(BaseModel):
    model_config = ConfigDict(extra="forbid")
    connection_id: str = Field(alias="connectionId", min_length=1, max_length=80)
    command: str = Field(min_length=1, max_length=20000)
    timeout: int = Field(default=60, ge=1, le=300)

    @field_validator("command")
    @classmethod
    def validate_command(cls, value: str) -> str:
        if not value.strip() or "\x00" in value:
            raise ValueError("Enter a non-empty command without null characters.")
        return value