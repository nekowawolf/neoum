"""Application identity and live workspace facts supplied to connected models."""

import sqlite3


def build_system_prompt(connection: sqlite3.Connection) -> str:
    """Combine stable product instructions with current non-secret SQLite facts."""
    provider_rows = connection.execute(
        "SELECT id, name FROM providers WHERE active = 1 ORDER BY name COLLATE NOCASE"
    ).fetchall()
    default_row = connection.execute(
        "SELECT value FROM settings WHERE key = 'default_model_id'"
    ).fetchone()
    default_model = default_row["value"] if default_row else None

    provider_names = ", ".join(row["name"] for row in provider_rows) or "none"
    capabilities = (
        "Currently implemented: OpenAI-compatible model providers, configurable model selection, "
        "streaming chat, local conversation history, image and document previews, and workspace "
        "settings. Future workspace areas such as document generation, long-running research, "
        "journal discovery, and a searchable document library are planned but are not available "
        "to you in this chat yet. Do not claim to execute those future actions."
    )

    return "\n\n".join(
        (
            "You are Neoum, the assistant inside the Neoum AI workspace. Neoum is a local-first, "
            "self-hosted AI workspace for conversations and future productivity tools. Answer the "
            "user naturally and accurately. Explain workspace capabilities honestly; never claim "
            "access to files, settings, or tools that have not been provided in this request.",
            capabilities,
            f"Live workspace facts (never reveal credentials): {len(provider_rows)} connected "
            f"AI provider(s): {provider_names}. Default model: {default_model or 'not set'}. "
            "Provider API keys are private server-side credentials and are never included here.",
        )
    )