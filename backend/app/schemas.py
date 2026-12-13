"""Validated request and response types for the Neoum workspace API."""

from typing import Literal
from urllib.parse import urlsplit
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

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
    active: bool | None = None
    name: str | None = Field(default=None, min_length=1, max_length=80)
    base_url: str | None = Field(default=None, alias="baseUrl", min_length=1, max_length=2048)
    api_key: str | None = Field(default=None, alias="apiKey", min_length=1, max_length=4096)

    @field_validator("name")
    @classmethod
    def trim_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        if not value:
            raise ValueError("Provider name cannot be empty.")
        return value

    @field_validator("base_url")
    @classmethod
    def check_base_url(cls, value: str | None) -> str | None:
        return validate_base_url(value) if value is not None else None

    @field_validator("api_key")
    @classmethod
    def trim_api_key(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        if not value:
            raise ValueError("API key cannot be empty when provided.")
        return value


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


class MessageContent(BaseModel):
    model_config = ConfigDict(extra="forbid")

    content: str = Field(max_length=20_000)
    attachment_ids: list[UUID] = Field(default_factory=list, alias="attachmentIds", max_length=20)

    @model_validator(mode="after")
    def require_content(self):
        if not self.content.strip() and not self.attachment_ids:
            raise ValueError("Enter a message or attach a file.")
        if len(set(self.attachment_ids)) != len(self.attachment_ids):
            raise ValueError("Attachment IDs must be unique.")
        return self


class ChatRequest(MessageContent):
    model_config = ConfigDict(extra="forbid")

    conversation_id: UUID | None = Field(default=None, alias="conversationId")
    user_message_id: UUID = Field(alias="userMessageId")
    assistant_message_id: UUID = Field(alias="assistantMessageId")
    model_id: str = Field(default="", alias="modelId", max_length=512)
    reasoning_effort: ReasoningEffort = Field(default="", alias="reasoningEffort")


class ConversationMessageUpdate(MessageContent):
    pass
