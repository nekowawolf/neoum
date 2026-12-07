"""OpenAI-compatible model discovery and capability-driven reasoning levels."""

import json
import logging

import httpx
from fastapi import HTTPException

logger = logging.getLogger(__name__)
PROVIDER_TIMEOUT = httpx.Timeout(20.0, connect=8.0)

VALID_EFFORTS = ("none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra")
FORMAT_LEVELS = {
    "openai": ["none", "minimal", "low", "medium", "high", "xhigh"],
    "claude-adaptive": ["none", "low", "medium", "high", "xhigh", "max"],
    "claude-budget": ["none", "low", "medium", "high", "xhigh", "max"],
    "commandcode": ["none", "low", "medium", "high", "xhigh", "max"],
    "gemini-level": ["minimal", "low", "medium", "high"],
    "gemini-budget": ["none", "low", "medium", "high"],
    "qwen": ["none", "low", "medium", "high"],
    "hunyuan": ["none", "low", "medium", "high"],
    "step": ["none", "low", "medium", "high"],
    "nous": ["none", "low", "medium", "high"],
    "kimi": ["none", "low", "medium", "high", "max"],
    "deepseek": ["none", "high", "max"],
}


def model_efforts(model: dict) -> list[str]:
    capabilities = model.get("capabilities") or {}
    if not isinstance(capabilities, dict):
        capabilities = {}
    levels = model.get("thinkingLevels") or model.get("reasoningEfforts")
    if not levels and capabilities.get("reasoning"):
        thinking_format = capabilities.get("thinkingFormat")
        if not isinstance(thinking_format, str) or thinking_format not in FORMAT_LEVELS:
            return []
        levels = FORMAT_LEVELS[thinking_format]
        model_id = str(model.get("id") or "").lower()
        if "gemini-4" in model_id:
            levels = ["low", "medium", "high"]
        elif "claude" in model_id and ("4.6" in model_id or "4-6" in model_id):
            levels = ["none", "low", "medium", "high", "max"]
        elif "codex" in model_id:
            levels = ["low", "medium", "high", "xhigh"]
        elif "deepseek-v4." in model_id:
            levels = ["none", "low", "medium", "high", "xhigh", "max"]
        if str(model.get("owned_by") or "").lower() in {"codebuddy-cn", "codebuddy-intl", "kiro"} or model_id.startswith("kr/"):
            levels = []
    if not isinstance(levels, list):
        return []
    return list(dict.fromkeys(
        level for level in levels
        if isinstance(level, str) and level in VALID_EFFORTS
        and not (level == "none" and capabilities.get("thinkingCanDisable") is False)
    ))


async def fetch_models(client: httpx.AsyncClient, base_url: str, api_key: str) -> list[dict]:
    """Fetch and normalize the configured provider's model catalog."""
    try:
        response = await client.get(
            f"{base_url}/models",
            headers={"Authorization": f"Bearer {api_key}", "Accept": "application/json"},
            timeout=PROVIDER_TIMEOUT,
        )
    except httpx.TimeoutException as error:
        raise HTTPException(status_code=504, detail="The provider took too long to respond.") from error
    except httpx.HTTPError as error:
        raise HTTPException(
            status_code=502, detail="Could not connect to the provider. Check the Base URL."
        ) from error

    if not response.is_success:
        logger.warning("Provider model-list request failed with HTTP %s", response.status_code)
        safe_status = response.status_code if 400 <= response.status_code < 500 else 502
        messages = {
            401: "Invalid API key.",
            403: "Invalid API key.",
            404: "Models endpoint not found. Check the Base URL.",
            429: "Provider rate limit reached.",
        }
        raise HTTPException(
            status_code=safe_status,
            detail=messages.get(response.status_code, f"Provider returned HTTP {response.status_code}."),
        )
    try:
        data = response.json().get("data", [])
        if not isinstance(data, list):
            raise ValueError("Invalid model data")
        return [
            {
                "id": model["id"],
                "name": str(model.get("name") or model["id"]),
                "reasoningEfforts": model_efforts(model),
            }
            for model in data
            if isinstance(model, dict) and isinstance(model.get("id"), str) and model["id"].strip()
        ]
    except (json.JSONDecodeError, AttributeError, TypeError, ValueError) as error:
        raise HTTPException(
            status_code=502, detail="The provider returned an invalid models response."
        ) from error