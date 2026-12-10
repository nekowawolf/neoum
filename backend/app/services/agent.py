"""Stream provider replies across a bounded, cancellation-aware SSH tool loop."""

import json
from collections.abc import AsyncIterator

import httpx

from app.services.remote_tools import TOOLS, execute_tool

MAX_TOOL_ROUNDS = 8
MAX_TOOL_CALLS = 12


def _text(value: object) -> str:
    if isinstance(value, str):
        return value
    if isinstance(value, list):
        return "".join(part["text"] for part in value if isinstance(part, dict) and isinstance(part.get("text"), str))
    return ""


async def stream_agent(client: httpx.AsyncClient, url: str, api_key: str, body: dict, timeout: httpx.Timeout, tools_enabled: bool) -> AsyncIterator[dict]:
    """Accumulate streamed function arguments, execute them, then resume model output."""
    total_calls = 0
    for round_index in range(MAX_TOOL_ROUNDS + 1):
        outgoing = dict(body)
        if tools_enabled:
            outgoing["tools"] = TOOLS
            outgoing["tool_choice"] = "none" if round_index == MAX_TOOL_ROUNDS or total_calls >= MAX_TOOL_CALLS else "auto"
        calls: dict[int, dict] = {}
        content, reasoning, finish_reason = "", "", None
        finished = False
        async with client.stream("POST", url, headers={"Authorization": f"Bearer {api_key}", "Accept": "text/event-stream"}, json=outgoing, timeout=timeout) as upstream:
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
                        if len(call["function"]["arguments"]) > 65536 or len(call["id"]) > 512 or len(call["function"]["name"]) > 100:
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
        if not tools_enabled or finish_reason != "tool_calls" or not (finished or finish_reason) or round_index == MAX_TOOL_ROUNDS:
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
            result = await execute_tool(function["name"], function["arguments"]) if total_calls <= MAX_TOOL_CALLS else {"error": "Tool call limit reached. Summarize the available results."}
            body["messages"].append({"role": "tool", "tool_call_id": call["id"], "content": json.dumps(result, ensure_ascii=False)})
            yield {"type": "tool", "name": function["name"], "status": "complete"}
        if content:
            yield {"type": "delta", "text": "\n\n"}