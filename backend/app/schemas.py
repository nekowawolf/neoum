"""Validated request and response types for the Neoum workspace API."""

from typing import Literal
from urllib.parse import urlsplit
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

ReasoningEffort = Literal["", "none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"]


def validate_base_url(value: str) -> str:
    """Accept absolute HTTP(S) endpoints without embedded credentials or query data."""
    value = value.strip().rstrip("/")
    parsed = urlsplit(value)
    if (
        parsed.scheme not in {"http", "https"}
        or not parsed.hostname
        or parsed.username
        or parsed.password
        or parsed.query
        or parsed.fragment
    ):
        raise ValueError("Enter a valid HTTP or HTTPS API base URL without credentials.")
    return value


class ProviderCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=80)
    base_url: str = Field(alias="baseUrl", min_length=1, max_length=2048)
    api_key: str = Field(alias="apiKey", min_length=1, max_length=4096)

    @field_validator("name")
    @classmethod
    def trim_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Provider name cannot be empty.")
        return value

    @field_validator("base_url")
    @classmethod
    def check_base_url(cls, value: str) -> str:
        return validate_base_url(value)

    @field_validator("api_key")
    @classmethod
    def trim_api_key(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("API key cannot be empty.")
        return value


class ProviderResponse(BaseModel):
    id: str
    name: str
    base_url: str = Field(alias="baseUrl")
    created_at: str = Field(alias="createdAt")
    updated_at: str = Field(alias="updatedAt")
    active: bool
    is_default: bool = Field(alias="isDefault")


class ProviderUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    active: bool


class ProviderDefault(BaseModel):
    model_config = ConfigDict(extra="forbid")
    provider_id: UUID = Field(alias="providerId")


class ModelResponse(BaseModel):
    id: str
    provider_id: str = Field(alias="providerId")
    provider_name: str = Field(alias="providerName")
    name: str
    reasoning_efforts: list[str] = Field(default_factory=list, alias="reasoningEfforts")


class ModelsResponse(BaseModel):
    models: list[ModelResponse]
    default_model_id: str | None = Field(alias="defaultModelId")
    errors: list[dict[str, str]] = Field(default_factory=list)


class DefaultModelRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    model_id: str = Field(alias="modelId", min_length=1, max_length=512)


class ModelTestRequest(DefaultModelRequest):
    reasoning_effort: ReasoningEffort = Field(default="", alias="reasoningEffort")


class ChatRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    conversation_id: UUID | None = Field(default=None, alias="conversationId")
    user_message_id: UUID = Field(alias="userMessageId")
    assistant_message_id: UUID = Field(alias="assistantMessageId")
    content: str = Field(min_length=1, max_length=20_000)
    model_id: str = Field(default="", alias="modelId", max_length=512)
    reasoning_effort: ReasoningEffort = Field(default="", alias="reasoningEffort")


class ConversationMessageUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    content: str = Field(max_length=20_000)
