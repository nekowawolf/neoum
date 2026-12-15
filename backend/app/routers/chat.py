"""Streaming OpenAI-compatible chat with durable local conversation history."""

import asyncio
import json
import logging
from collections.abc import AsyncIterator
from time import monotonic
from uuid import uuid4

import httpx
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import StreamingResponse
from starlette.concurrency import run_in_threadpool

from app.context import build_system_prompt
from app.database import database, now_iso
from app.schemas import ChatRequest
from app.security import decrypt_api_key
from app.services.agent import stream_agent
from app.services.attachments import (
    bind_attachments,
    validate_attachments,
    validate_context,
)
from app.services.compaction import (
    CONTEXT_BUDGET_CHARACTERS,
    fits_budget,
    load_window,
    prepare_request,
    to_messages,
)
from app.services.generated_files import extract_large_code
from app.services.models import fetch_models
from app.services.permissions import get_permission_mode

router = APIRouter(prefix="/api/chat", tags=["chat"])
logger = logging.getLogger(__name__)
CHAT_TIMEOUT = httpx.Timeout(300.0, connect=10.0, read=300.0, write=30.0, pool=10.0)


def _event(event_type: str, **data: object) -> bytes:
    """Format one UTF-8 server-sent event for the browser's streaming reader."""
    payload = json.dumps({"type": event_type, **data}, ensure_ascii=False)
    return f"data: {payload}\n\n".encode()


def _update_assistant(message_id: str, content: str, status_value: str, reasoning: str = "", elapsed_ms: int | None = None) -> None:
    """Persist a partial, completed, stopped, or failed assistant response."""
    with database() as connection:
        connection.execute(
            "UPDATE messages SET content = ?, status = ?, reasoning = ?, elapsed_ms = ? WHERE id = ?",
            (content, status_value, reasoning, elapsed_ms, message_id),
        )
        connection.execute(
            """UPDATE conversations SET updated_at = ?
               WHERE id = (SELECT conversation_id FROM messages WHERE id = ?)""",
            (now_iso(), message_id),
        )


def _upstream_error_message(error: Exception) -> str:
    """Return a useful, credential-safe chat error without exposing upstream bodies."""
    if isinstance(error, httpx.TimeoutException):
        return "The AI provider timed out. Try again or choose another model."
    if isinstance(error, httpx.ConnectError):
        return "Neoum could not connect to the AI provider. Check its Base URL and try again."
    if isinstance(error, httpx.HTTPStatusError):
        if error.response.status_code in {401, 403}:
            return "The AI provider rejected its API key. Check the key in AI Providers."
        if error.response.status_code == 429:
            return "The AI provider rate limit or account quota was reached. Try again later."
        if error.response.status_code in {400, 422}:
            return "The AI provider rejected this chat request. Choose a model that supports tool calling for file generation and SSH tools, and vision for images or scanned documents. The provider may also impose a smaller file or context limit."
        return f"The AI provider returned HTTP {error.response.status_code}. Check its settings and retry."
    if isinstance(error, (json.JSONDecodeError, ValueError)):
        return "The AI provider returned an invalid streaming response. Check compatibility and retry."
    return "The AI provider request failed. Check its connection and retry."


async def _stream_reply(request: Request, payload: ChatRequest) -> AsyncIterator[bytes]:
    """Persist the prompt and forward provider deltas while saving final response text."""
    started_at = monotonic()
    conversation_id = str(payload.conversation_id or uuid4())
    user_message_id = str(payload.user_message_id)
    assistant_message_id = str(payload.assistant_message_id)
    model_provider_id, separator, provider_model_id = payload.model_id.partition(":")

    with database() as connection:
        validate_attachments(connection, [str(item) for item in payload.attachment_ids], user_message_id, conversation_id)
        now = now_iso()
        connection.execute(
            """INSERT INTO conversations (id, title, title_state, created_at, updated_at)
               VALUES (?, ?, 'pending', ?, ?) ON CONFLICT(id) DO UPDATE SET updated_at = excluded.updated_at""",
            (conversation_id, "New chat", now, now),
        )
        next_position = connection.execute(
            "SELECT COALESCE(MAX(position), -1) + 1 AS position FROM messages WHERE conversation_id = ?",
            (conversation_id,),
        ).fetchone()["position"]
        existing_user = connection.execute(
            "SELECT id FROM messages WHERE id = ? AND conversation_id = ? AND role = 'user'",
            (user_message_id, conversation_id),
        ).fetchone()
        if existing_user:
            next_position = connection.execute(
                "SELECT position FROM messages WHERE id = ?", (user_message_id,)
            ).fetchone()["position"]
            connection.execute(
                "UPDATE messages SET content = ? WHERE id = ?",
                (payload.content, user_message_id),
            )
            next_position += 1
        else:
            connection.execute(
                """INSERT INTO messages (id, conversation_id, role, content, model_id, created_at, position)
                   VALUES (?, ?, 'user', ?, ?, ?, ?)""",
                (user_message_id, conversation_id, payload.content, payload.model_id, now, next_position),
            )
            next_position += 1

        bind_attachments(connection, [str(item) for item in payload.attachment_ids], user_message_id)
        assistant_row = connection.execute(
            "SELECT id, position FROM messages WHERE id = ? AND conversation_id = ? AND role = 'assistant'",
            (assistant_message_id, conversation_id),
        ).fetchone()
        if assistant_row:
            next_position = assistant_row["position"]
        connection.execute(
            """INSERT INTO messages (id, conversation_id, role, content, model_id, status, created_at, position)
               VALUES (?, ?, 'assistant', '', ?, 'complete', ?, ?)
               ON CONFLICT(id) DO UPDATE SET content = '', status = 'complete', model_id = excluded.model_id,
               reasoning = '', elapsed_ms = NULL""",
            (assistant_message_id, conversation_id, payload.model_id, now, next_position),
        )
        assistant_position = connection.execute(
            "SELECT position FROM messages WHERE id = ?", (assistant_message_id,)
        ).fetchone()["position"]
        # Regeneration replaces previous assistant files as well as its text.
        connection.execute("DELETE FROM attachments WHERE message_id = ?", (assistant_message_id,))
        connection.execute("DELETE FROM permission_requests WHERE message_id = ?", (assistant_message_id,))
        connection.execute("DELETE FROM secure_input_requests WHERE message_id = ?", (assistant_message_id,))
        system_prompt = build_system_prompt(connection)
        permission_mode = get_permission_mode(connection)
        tools_enabled = bool(connection.execute("SELECT 1 FROM remote_connections LIMIT 1").fetchone())
        connection.execute("UPDATE messages SET reasoning_effort = ? WHERE id IN (?, ?)", (payload.reasoning_effort or None, user_message_id, assistant_message_id))

    # History is read after the write transaction closes; the stored summary replaces the
    # messages that were compacted on earlier turns instead of resending the whole transcript.
    summary, window = load_window(conversation_id, assistant_position, user_message_id)

    if not separator or not model_provider_id or not provider_model_id:
        message = "Connect an AI provider in Settings to start chatting."
        _update_assistant(assistant_message_id, message, "error")
        yield _event("error", message=message, conversationId=conversation_id)
        return

    with database() as connection:
        provider_row = connection.execute(
            """SELECT id, name, base_url, encrypted_api_key, created_at, updated_at, active
               FROM providers WHERE id = ?""",
            (model_provider_id,),
        ).fetchone()
    if provider_row is None:
        message = "The selected AI provider no longer exists. Choose another model and try again."
        _update_assistant(assistant_message_id, message, "error")
        yield _event("error", message=message, conversationId=conversation_id)
        return
    provider = dict(provider_row)

    try:
        if not provider["active"]:
            raise HTTPException(status_code=409, detail="This provider is inactive. Enable it in Settings or choose another model.")
        api_key = decrypt_api_key(provider["encrypted_api_key"])
        available_models = await fetch_models(
            request.app.state.http_client, provider["base_url"], api_key
        )
        selected = next((model for model in available_models if model["id"] == provider_model_id), None)
        if not selected:
            raise HTTPException(status_code=422, detail="The selected model is no longer available.")
        body = {"model": provider_model_id, "messages": [], "stream": True}
        if payload.reasoning_effort:
            if payload.reasoning_effort not in selected["reasoningEfforts"]:
                raise HTTPException(status_code=422, detail="This model does not support that effort level. Select another effort and retry.")
            body["reasoning_effort"] = payload.reasoning_effort
        client: httpx.AsyncClient = request.app.state.http_client
    except HTTPException as error:
        message = error.detail if isinstance(error.detail, str) else "The selected model is unavailable."
        _update_assistant(assistant_message_id, message, "error")
        yield _event("error", message=message, conversationId=conversation_id)
        return
    except (httpx.HTTPError, ValueError) as error:
        logger.warning("AI provider request could not start: %s", type(error).__name__)
        message = _upstream_error_message(error)
        _update_assistant(assistant_message_id, message, "error")
        yield _event("error", message=message, conversationId=conversation_id)
        return

    response_text = ""
    reasoning_text = ""
    finished = False
    yield _event("start", conversationId=conversation_id, assistantMessageId=assistant_message_id)

    history = to_messages(window)
    if not fits_budget(system_prompt, summary, history, CONTEXT_BUDGET_CHARACTERS):
        yield _event("compacting")
    upstream_messages, _ = await prepare_request(
        client, conversation_id, assistant_position, user_message_id,
        system_prompt, provider, api_key, provider_model_id,
    )
    try:
        validate_context(upstream_messages, CONTEXT_BUDGET_CHARACTERS)
        body["messages"] = upstream_messages
    except HTTPException as error:
        message = error.detail if isinstance(error.detail, str) else "This chat is too large to continue."
        _update_assistant(assistant_message_id, message, "error")
        yield _event("error", message=message, conversationId=conversation_id)
        return
    try:
        async for event in stream_agent(client, f"{provider['base_url']}/chat/completions", api_key, body, CHAT_TIMEOUT, tools_enabled, assistant_message_id, permission_mode):
            event_type = event.pop("type")
            if event_type == "finish":
                finished = event["finished"]
            elif event_type == "reasoning":
                reasoning_text += event["text"]
                yield _event("reasoning", **event)
            elif event_type == "delta":
                response_text += event["text"]
                yield _event("delta", **event)
            elif event_type in {"permission_request", "secure_input_request"}:
                # Preserve the answer leading up to a pause for history/reload.
                _update_assistant(assistant_message_id, response_text, "complete", reasoning_text)
                yield _event(event_type, **event)
            else:
                yield _event(event_type, **event)
        if finished:
            response_text, generated = await run_in_threadpool(extract_large_code, response_text, assistant_message_id)
            if generated:
                yield _event("replace", text=response_text)
                for attachment in generated:
                    yield _event("attachment", attachment=attachment)
        elapsed_ms = max(0, round((monotonic() - started_at) * 1000))
        _update_assistant(assistant_message_id, response_text, "complete" if finished else "stopped", reasoning_text, elapsed_ms)
        yield _event("done", stopped=not finished, conversationId=conversation_id, elapsedMs=elapsed_ms)
    except asyncio.CancelledError:
        _update_assistant(assistant_message_id, response_text, "stopped", reasoning_text, max(0, round((monotonic() - started_at) * 1000)))
        raise
    except (httpx.HTTPError, ValueError, HTTPException) as error:
        message = _upstream_error_message(error)
        content = f"{response_text}\n\n{message}" if response_text else message
        elapsed_ms = max(0, round((monotonic() - started_at) * 1000))
        _update_assistant(assistant_message_id, content, "error", reasoning_text, elapsed_ms)
        yield _event("error", message=message, conversationId=conversation_id, elapsedMs=elapsed_ms)
    finally:
        # Also invalidate a request if the outer SSE generator disconnects while
        # its child agent is suspended at a yield (before its waiter starts).
        with database() as connection:
            connection.execute(
                "UPDATE permission_requests SET status = 'cancelled' WHERE message_id = ? AND status = 'pending'",
                (assistant_message_id,),
            )
            connection.execute(
                "UPDATE secure_input_requests SET status = 'cancelled' WHERE message_id = ? AND status = 'pending'",
                (assistant_message_id,),
            )


@router.post("")
async def create_chat_completion(payload: ChatRequest, request: Request) -> StreamingResponse:
    """Stream model output and persist user and assistant messages to SQLite."""
    await run_in_threadpool(_validate_chat_attachments, payload)
    return StreamingResponse(
        _stream_reply(request, payload),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "X-Accel-Buffering": "no",
        },
    )


def _validate_chat_attachments(payload: ChatRequest) -> None:
    with database() as connection:
        conversation_id = str(payload.conversation_id or "")
        user_id, assistant_id = str(payload.user_message_id), str(payload.assistant_message_id)
        if user_id == assistant_id:
            raise HTTPException(status_code=422, detail="User and assistant messages must have different IDs.")
        for message_id, role in ((user_id, "user"), (assistant_id, "assistant")):
            row = connection.execute("SELECT conversation_id, role FROM messages WHERE id = ?", (message_id,)).fetchone()
            if row and (row["conversation_id"] != conversation_id or row["role"] != role):
                raise HTTPException(status_code=409, detail="This message ID is already in use.")
        validate_attachments(connection, [str(item) for item in payload.attachment_ids], user_id, conversation_id)