"""Stream provider replies across bounded file-generation and SSH tool rounds."""

import json
from collections.abc import AsyncIterator

import httpx
from starlette.concurrency import run_in_threadpool

from app.services.generated_files import FILE_TOOL, FileRequest, store_generated_file
from app.services.remote_tools import TOOLS, execute_tool

MAX_TOOL_ROUNDS = 8
MAX_TOOL_CALLS = 12


def _text(value: object) -> str:
    if isinstance(value, str):
        return value
    if isinstance(value, list):
        return "".join(part["text"] for part in value if isinstance(part, dict) and isinstance(part.get("text"), str))
    return ""


async def stream_agent(client: httpx.AsyncClient, url: str, api_key: str, body: dict, timeout: httpx.Timeout, tools_enabled: bool, message_id: str | None = None) -> AsyncIterator[dict]:
    """Accumulate streamed function arguments, execute them, then resume model output."""
    total_calls = 0
    available_tools = ([FILE_TOOL] if message_id else []) + (TOOLS if tools_enabled else [])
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
                        "This provider rejected file/function tools. Tools are unavailable for this reply. "
                        "Answer ordinary questions normally. If a downloadable document is requested, "
                        "explain that a tool-capable model is required; never invent a file or download URL."
                    )}]}
                    async for event in stream_agent(client, url, api_key, fallback, timeout, False):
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
            elif function["name"] == "create_file" and message_id:
                try:
                    file_request = FileRequest.model_validate_json(function["arguments"])
                    attachment = await run_in_threadpool(store_generated_file, file_request, message_id)
                except ValueError:
                    result = {"error": "Invalid file request. Check the filename, supported extension, valid JSON when applicable, text-only contents, 500,000-character limit and 20-file chat limit."}
                except Exception:  # noqa: BLE001 -- Isolate renderer failures and never expose internal file paths to the model.
                    result = {"error": "The file could not be created. Do not claim that a file was attached. Try a simpler document or a supported text format."}
                else:
                    result = {"attachment": attachment, "message": "File created. Its attachment card is already visible. For a file-only request, finish without additional text. Do not repeat the filename, contents, success announcement, preview/download instructions or links. Only add text if the user also requested an explanation."}
                    yield {"type": "attachment", "attachment": attachment}
            elif tools_enabled and len(function["arguments"]) <= 65536:
                result = await execute_tool(function["name"], function["arguments"])
            else:
                result = {"error": "This tool is not available."}
            body["messages"].append({"role": "tool", "tool_call_id": call["id"], "content": json.dumps(result, ensure_ascii=False)})
            yield {"type": "tool", "name": function["name"], "status": "complete"}
        if content:
            yield {"type": "delta", "text": "\n\n"}