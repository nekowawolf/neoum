"""Stream provider replies across bounded file-generation and SSH tool rounds."""

import asyncio
import json
from collections.abc import AsyncIterator

import httpx
from fastapi import HTTPException
from starlette.concurrency import run_in_threadpool

from app.database import database
from app.services.attachments import validate_context
from app.services.document_fonts import DocumentFontError
from app.services.generated_files import FILE_TOOL, FileRequest, store_generated_file
from app.services.library import (
    LIBRARY_TOOLS,
    LibraryDownloadRequest,
    LibraryLinkRequest,
    download_library_file,
    list_message_library,
    save_library_link,
)
from app.services.permissions import (
    cancel_permission,
    create_permission,
    get_permission,
    get_permission_mode,
    wait_for_permission,
)
from app.services.plugins import SKILL_TOOL, read_skill
from app.services.remote_tools import TOOLS, AgentRemoteCommand, execute_tool
from app.services.search import SEARCH_TOOLS, execute_search_tool
from app.services.secure_inputs import (
    SecureAccess,
    apply_input,
    cancel_input,
    prepare_input,
    wait_for_input,
)
from app.services.secure_store import execute_secure_request, secure_store_tools

MAX_TOOL_ROUNDS = 8
MAX_TOOL_CALLS = 12


def _text(value: object) -> str:
    if isinstance(value, str):
        return value
    if isinstance(value, list):
        return "".join(part["text"] for part in value if isinstance(part, dict) and isinstance(part.get("text"), str))
    return ""


async def stream_agent(client: httpx.AsyncClient, url: str, api_key: str, body: dict, timeout: httpx.Timeout, tools_enabled: bool, message_id: str | None = None, permission_mode: str = "ask", search_tools_enabled: bool = True) -> AsyncIterator[dict]:
    """Accumulate streamed function arguments, execute them, then resume model output."""
    total_calls = 0
    available_tools = ([FILE_TOOL, *LIBRARY_TOOLS, *secure_store_tools(), SKILL_TOOL] if message_id else []) + (TOOLS if tools_enabled else [])
    if search_tools_enabled:
        available_tools += SEARCH_TOOLS
    for round_index in range(MAX_TOOL_ROUNDS + 1):
        outgoing = dict(body)
        if available_tools:
            outgoing["tools"] = available_tools
            outgoing["tool_choice"] = "none" if round_index == MAX_TOOL_ROUNDS or total_calls >= MAX_TOOL_CALLS else "auto"
        calls: dict[int, dict] = {}
        content, reasoning, finish_reason = "", "", None
        finished = False
        async with client.stream("POST", url, headers={"Authorization": f"Bearer {api_key}", "Accept": "text/event-stream"}, json=outgoing, timeout=timeout) as upstream:
            if upstream.status_code in {400, 422} and message_id and not tools_enabled and round_index == 0:
                # Older text-only providers must not lose ordinary chat when file tools are added.
                error_body = (await upstream.aread()).decode("utf-8", errors="replace").lower()
                if any(term in error_body for term in ("tool", "function calling", "function_call")):
                    fallback = {**body, "messages": [*body["messages"], {"role": "system", "content": (
                        "This provider rejected function tools. File tools, imported skill loading, Library actions, web search and academic search are unavailable for this reply. "
                        "Answer ordinary questions normally. If a downloadable document is requested, "
                        "explain that a tool-capable model is required; never invent a file or download URL."
                    )}]}
                    async for event in stream_agent(client, url, api_key, fallback, timeout, False, permission_mode=permission_mode, search_tools_enabled=False):
                        yield event
                    return
            upstream.raise_for_status()
            async for line in upstream.aiter_lines():
                if not line.startswith("data:"):
                    continue
                data = line[5:].strip()
                if data == "[DONE]":
                    finished = True
                    break
                try:
                    chunk = json.loads(data)
                    choice = chunk.get("choices", [])[0]
                    finish_reason = choice.get("finish_reason") or finish_reason
                    delta = choice.get("delta", {})
                    if not isinstance(delta, dict):
                        continue
                    text = _text(delta.get("content"))
                    thought = _text(delta.get("reasoning_content")) or _text(delta.get("reasoning"))
                    for part in delta.get("tool_calls") or []:
                        index = part.get("index")
                        if not isinstance(index, int) or index < 0 or index >= MAX_TOOL_CALLS:
                            raise ValueError("Invalid tool call index")
                        call = calls.setdefault(index, {"id": "", "type": "function", "function": {"name": "", "arguments": ""}})
                        call["id"] += part.get("id") or ""
                        function = part.get("function") or {}
                        call["function"]["name"] += function.get("name") or ""
                        call["function"]["arguments"] += function.get("arguments") or ""
                        if sum(len(item["function"]["arguments"]) for item in calls.values()) > 4_000_000 or len(call["id"]) > 512 or len(call["function"]["name"]) > 100:
                            raise ValueError("Tool call too large")
                except (json.JSONDecodeError, IndexError, AttributeError, TypeError):
                    continue
                if thought:
                    reasoning += thought
                    yield {"type": "reasoning", "text": thought}
                if text:
                    content += text
                    yield {"type": "delta", "text": text}
        if not calls:
            yield {"type": "finish", "finished": finished or finish_reason == "stop"}
            return
        if not available_tools or finish_reason != "tool_calls" or not (finished or finish_reason) or round_index == MAX_TOOL_ROUNDS:
            raise ValueError("Incomplete or unavailable tool call")
        ordered = [calls[index] for index in sorted(calls)]
        if any(not call["id"] or not call["function"]["name"] for call in ordered):
            raise ValueError("Incomplete tool call")
        assistant = {"role": "assistant", "content": content or None, "tool_calls": ordered}
        if reasoning:
            assistant["reasoning_content"] = reasoning
        body["messages"].append(assistant)
        for call in ordered:
            total_calls += 1
            function = call["function"]
            yield {"type": "tool", "name": function["name"], "status": "running"}
            if total_calls > MAX_TOOL_CALLS:
                result = {"error": "Tool call limit reached. Summarize the available results."}
            elif function["name"] == "read_skill" and message_id:
                try:
                    result = await run_in_threadpool(read_skill, function["arguments"])
                    proposed = {"role": "tool", "tool_call_id": call["id"], "content": json.dumps(result, ensure_ascii=False)}
                    validate_context([*body["messages"], proposed])
                except HTTPException:
                    result = {"error": "Loading this skill page would exceed Neoum's 200,000-character context limit. Stop loading; explain incomplete coverage and ask for a smaller skill or a new chat. No page was loaded."}
                except ValueError:
                    result = {"error": "Invalid skill read. Use an enabled skill name, a listed relative path and a valid offset."}
            elif function["name"] == "create_file" and message_id:
                try:
                    file_request = FileRequest.model_validate_json(function["arguments"])
                    attachment = await run_in_threadpool(store_generated_file, file_request, message_id)
                except DocumentFontError as error:
                    result = {"error": str(error)}
                except ValueError:
                    result = {"error": "Invalid file request. Check the filename, supported extension, valid JSON when applicable, text-only contents, 500,000-character limit and 20-file chat limit."}
                except Exception:  # noqa: BLE001 -- Isolate renderer failures and never expose internal file paths to the model.
                    result = {"error": "The file could not be created. Do not claim that a file was attached. Try a simpler document or a supported text format."}
                else:
                    result = {"attachment": attachment, "message": "File created. Its attachment card is already visible. For a file-only request, finish without additional text. Do not repeat the filename, contents, success announcement, preview/download instructions or links. Only add text if the user also requested an explanation."}
                    yield {"type": "attachment", "attachment": attachment}
            elif function["name"] in {"save_library_link", "download_library_file", "list_library_items"} and message_id:
                try:
                    if function["name"] == "download_library_file":
                        download_request = LibraryDownloadRequest.model_validate_json(function["arguments"])
                        result = await download_library_file(download_request, message_id)
                        if result.get("attachment"):
                            yield {"type": "attachment", "attachment": result["attachment"]}
                    elif function["name"] == "save_library_link":
                        link_request = LibraryLinkRequest.model_validate_json(function["arguments"])
                        result = await run_in_threadpool(save_library_link, link_request, message_id)
                    else:
                        if json.loads(function["arguments"]) != {}:
                            raise ValueError("This tool takes no arguments.")
                        result = await run_in_threadpool(list_message_library, message_id)
                except ValueError:
                    result = {"error": "Invalid Library request or chat limit reached. Use a real public HTTP(S) URL without credentials, a non-empty title, and a supported plain filename for downloads. Maximum 200 links and 20 files per chat. The chat must still exist."}
                except Exception:  # noqa: BLE001 -- Keep storage and network internals private.
                    result = {"error": "The Library action could not be completed. Do not claim it was saved or downloaded."}
                else:
                    yield {"type": "library_updated"}
            elif function["name"] == "secure_store_access" and message_id:
                try:
                    request = SecureAccess.model_validate_json(function["arguments"])
                    private_input = prepare_input(message_id, request)
                    if private_input:
                        request_id = private_input["id"]
                        waiter = None
                        try:
                            yield {"type": "secure_input_request", "secureInput": private_input}
                            waiter = asyncio.create_task(wait_for_input(request_id))
                            while not waiter.done():
                                await asyncio.wait({waiter}, timeout=10)
                                if not waiter.done():
                                    yield {"type": "heartbeat"}
                            decision = await waiter
                        finally:
                            if waiter is not None and not waiter.done():
                                waiter.cancel()
                                await asyncio.gather(waiter, return_exceptions=True)
                            cancel_input(request_id)
                        yield {"type": "secure_input_result", "secureInput": decision}
                        if decision["status"] != "saved":
                            yield {"type": "delta", "text": "\n\nPrivate input was cancelled or expired. No credentials were sent."}
                            yield {"type": "finish", "finished": True}
                            return
                        apply_input(request_id, request)
                    result = await execute_secure_request(request.item_id, request.url, request.mode, request.username, request.read_url)
                except ValueError:
                    result = {"error": "Invalid Secure Store request. Use an enabled item, a public HTTPS URL, and a same-host data URL. Request a private input card if the secret is missing."}
            elif function["name"] in {"web_search", "academic_search"} and len(function["arguments"]) <= 8192:
                result = await execute_search_tool(function["name"], function["arguments"], client)
            elif tools_enabled and len(function["arguments"]) <= 65536:
                if function["name"] == "run_remote_command" and (permission_mode != "full_access" or get_permission_mode() != "full_access"):
                    try:
                        command = AgentRemoteCommand.model_validate_json(function["arguments"])
                    except ValueError:
                        result = {"error": "Invalid remote command arguments. Assess the entire action and supply risk (safe or risky) and a non-empty riskReason. No command was executed."}
                        body["messages"].append({"role": "tool", "tool_call_id": call["id"], "content": json.dumps(result)})
                        continue
                    if command.risk == "risky":
                        if not message_id:
                            raise ValueError("Approval requires a durable assistant message")
                        try:
                            permission = create_permission(message_id, command.connection_id, command.command, command.risk_reason)
                        except HTTPException:
                            result = {"error": "The SSH connection is unavailable or disabled."}
                            body["messages"].append({"role": "tool", "tool_call_id": call["id"], "content": json.dumps(result)})
                            continue
                        with database() as connection:
                            remote_version = connection.execute("SELECT updated_at FROM remote_connections WHERE id = ?", (command.connection_id,)).fetchone()[0]
                        request_id = permission["id"]
                        waiter = None
                        try:
                            yield {"type": "permission_request", "permission": permission}
                            waiter = asyncio.create_task(wait_for_permission(request_id))
                            while not waiter.done():
                                await asyncio.wait({waiter}, timeout=10)
                                if not waiter.done():
                                    yield {"type": "heartbeat"}
                            decision = await waiter
                        finally:
                            if waiter is not None and not waiter.done():
                                waiter.cancel()
                                await asyncio.gather(waiter, return_exceptions=True)
                            cancel_permission(request_id)
                        yield {"type": "permission_result", "permission": get_permission(request_id)}
                        if decision != "approved":
                            message = "Approval timed out after 10 minutes. The action was automatically rejected and this task was stopped." if decision == "expired" else "The action was rejected or cancelled. This task was stopped without running the command."
                            yield {"type": "delta", "text": f"\n\n{message}"}
                            yield {"type": "finish", "finished": True}
                            return
                        with database() as connection:
                            current = connection.execute("SELECT updated_at, active FROM remote_connections WHERE id = ?", (command.connection_id,)).fetchone()
                        if not current or not current["active"] or current["updated_at"] != remote_version:
                            yield {"type": "delta", "text": "\n\nThe SSH connection changed after approval. The command was not executed. Retry to request fresh approval."}
                            yield {"type": "finish", "finished": True}
                            return
                        result = await execute_tool(function["name"], function["arguments"])
                    else:
                        result = await execute_tool(function["name"], function["arguments"])
                else:
                    result = await execute_tool(function["name"], function["arguments"])
            else:
                result = {"error": "This tool is not available."}
            body["messages"].append({"role": "tool", "tool_call_id": call["id"], "content": json.dumps(result, ensure_ascii=False)})
            yield {"type": "tool", "name": function["name"], "status": "complete"}
        if content:
            yield {"type": "delta", "text": "\n\n"}