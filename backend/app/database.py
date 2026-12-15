"""Small SQLite access layer with explicit connections and foreign keys."""

import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime

from app.config import get_settings


def now_iso() -> str:
    """Return a timezone-aware timestamp suitable for durable records."""
    return datetime.now(UTC).isoformat()


def connect() -> sqlite3.Connection:
    """Open a short-lived SQLite connection for one API operation."""
    path = get_settings().database_path
    path.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(path, timeout=15)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    connection.execute("PRAGMA busy_timeout = 15000")
    return connection


@contextmanager
def database() -> Iterator[sqlite3.Connection]:
    """Commit a database operation atomically and always close its connection."""
    connection = connect()
    try:
        yield connection
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.close()


def initialize_database() -> None:
    """Create the local workspace schema and enable concurrent-reader support."""
    path = get_settings().database_path
    path.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(path, timeout=15)
    try:
        connection.execute("PRAGMA journal_mode = WAL")
        connection.execute("PRAGMA foreign_keys = ON")
        connection.executescript(
            """
            CREATE TABLE IF NOT EXISTS providers (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                base_url TEXT NOT NULL,
                encrypted_api_key TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS plugins (
                id TEXT PRIMARY KEY,
                slug TEXT NOT NULL UNIQUE,
                name TEXT NOT NULL,
                description TEXT NOT NULL,
                version TEXT NOT NULL DEFAULT '',
                instructions TEXT NOT NULL,
                source_url TEXT NOT NULL DEFAULT '',
                source_commit TEXT NOT NULL DEFAULT '',
                size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
                active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
                built_in INTEGER NOT NULL DEFAULT 0 CHECK (built_in IN (0, 1)),
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS plugin_files (
                plugin_id TEXT NOT NULL REFERENCES plugins(id) ON DELETE CASCADE,
                path TEXT NOT NULL,
                content TEXT NOT NULL,
                PRIMARY KEY (plugin_id, path)
            );

            CREATE TABLE IF NOT EXISTS auth_sessions (
                id_hash TEXT PRIMARY KEY,
                created_at TEXT NOT NULL,
                last_seen_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS remote_connections (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                host TEXT NOT NULL,
                port INTEGER NOT NULL,
                username TEXT NOT NULL,
                auth_method TEXT NOT NULL,
                encrypted_credentials TEXT NOT NULL,
                host_key TEXT NOT NULL,
                active INTEGER NOT NULL DEFAULT 1,
                last_checked_at TEXT,
                last_status TEXT NOT NULL DEFAULT 'unknown',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS conversations (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                pinned INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1)),
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS messages (
                id TEXT PRIMARY KEY,
                conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
                role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
                content TEXT NOT NULL DEFAULT '',
                model_id TEXT,
                status TEXT NOT NULL DEFAULT 'complete' CHECK (status IN ('complete', 'error', 'stopped')),
                created_at TEXT NOT NULL,
                position INTEGER NOT NULL
            );

            CREATE INDEX IF NOT EXISTS messages_by_conversation
                ON messages(conversation_id, position);
            CREATE TABLE IF NOT EXISTS attachments (
                id TEXT PRIMARY KEY,
                message_id TEXT REFERENCES messages(id) ON DELETE CASCADE,
                name TEXT NOT NULL,
                size INTEGER NOT NULL,
                mime_type TEXT NOT NULL,
                data BLOB NOT NULL,
                content TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS attachments_by_message ON attachments(message_id);
            CREATE TABLE IF NOT EXISTS library_items (
                id TEXT PRIMARY KEY,
                conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
                kind TEXT NOT NULL CHECK (kind IN ('file', 'link')),
                attachment_id TEXT UNIQUE REFERENCES attachments(id) ON DELETE CASCADE,
                title TEXT NOT NULL,
                url TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                CHECK ((kind = 'file' AND attachment_id IS NOT NULL) OR
                       (kind = 'link' AND attachment_id IS NULL AND url != ''))
            );
            CREATE INDEX IF NOT EXISTS library_by_conversation ON library_items(conversation_id);
            CREATE UNIQUE INDEX IF NOT EXISTS library_unique_links
                ON library_items(conversation_id, url) WHERE kind = 'link';
            CREATE TABLE IF NOT EXISTS secure_store_items (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                credential_type TEXT NOT NULL CHECK (credential_type IN ('api_key', 'basic_auth', 'header')),
                allowed_hosts TEXT NOT NULL,
                encrypted_secret TEXT NOT NULL,
                header_name TEXT NOT NULL DEFAULT '',
                header_prefix TEXT NOT NULL DEFAULT '',
                active INTEGER NOT NULL DEFAULT 0 CHECK (active IN (0, 1)),
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS secure_store_by_name ON secure_store_items(name COLLATE NOCASE);
            CREATE TABLE IF NOT EXISTS secure_input_requests (
                id TEXT PRIMARY KEY,
                message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
                item_id TEXT REFERENCES secure_store_items(id) ON DELETE SET NULL,
                name TEXT NOT NULL,
                url TEXT NOT NULL,
                host TEXT NOT NULL,
                mode TEXT NOT NULL,
                username TEXT NOT NULL DEFAULT '',
                status TEXT NOT NULL DEFAULT 'pending',
                expires_at INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS secure_inputs_by_message ON secure_input_requests(message_id);
            CREATE TRIGGER IF NOT EXISTS library_assistant_files
            AFTER INSERT ON attachments WHEN NEW.message_id IS NOT NULL
            BEGIN
                INSERT INTO library_items (id, conversation_id, kind, attachment_id, title, url, created_at)
                SELECT 'file-' || NEW.id, conversation_id, 'file', NEW.id, NEW.name, '', NEW.created_at
                FROM messages WHERE id = NEW.message_id AND role = 'assistant';
            END;
            CREATE TABLE IF NOT EXISTS permission_requests (
                id TEXT PRIMARY KEY,
                message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
                connection_id TEXT NOT NULL,
                connection_name TEXT NOT NULL,
                command TEXT NOT NULL,
                reason TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'approved', 'rejected', 'expired', 'cancelled')),
                expires_at INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS permissions_by_message ON permission_requests(message_id);
            CREATE INDEX IF NOT EXISTS conversations_by_updated_at
                ON conversations(updated_at DESC);
            """
        )
        provider_columns = {row[1] for row in connection.execute("PRAGMA table_info(providers)")}
        if "active" not in provider_columns:
            connection.execute("ALTER TABLE providers ADD COLUMN active INTEGER NOT NULL DEFAULT 1")
        message_columns = {row[1] for row in connection.execute("PRAGMA table_info(messages)")}
        if "reasoning_effort" not in message_columns:
            connection.execute("ALTER TABLE messages ADD COLUMN reasoning_effort TEXT")
        if "reasoning" not in message_columns:
            connection.execute("ALTER TABLE messages ADD COLUMN reasoning TEXT NOT NULL DEFAULT ''")
        if "elapsed_ms" not in message_columns:
            connection.execute("ALTER TABLE messages ADD COLUMN elapsed_ms INTEGER")
        conversation_columns = {row[1] for row in connection.execute("PRAGMA table_info(conversations)")}
        if "title_state" not in conversation_columns:
            # Existing titles may be user-written; never replace them automatically.
            connection.execute("ALTER TABLE conversations ADD COLUMN title_state TEXT NOT NULL DEFAULT 'manual'")
        if "summary" not in conversation_columns:
            connection.execute("ALTER TABLE conversations ADD COLUMN summary TEXT NOT NULL DEFAULT ''")
        if "summary_upto" not in conversation_columns:
            connection.execute("ALTER TABLE conversations ADD COLUMN summary_upto INTEGER NOT NULL DEFAULT -1")
        if not connection.execute("SELECT 1 FROM settings WHERE key = 'library_initialized'").fetchone():
            connection.execute(
                """INSERT OR IGNORE INTO library_items
                   (id, conversation_id, kind, attachment_id, title, url, created_at)
                   SELECT 'file-' || a.id, m.conversation_id, 'file', a.id, a.name, '', a.created_at
                   FROM attachments a JOIN messages m ON m.id = a.message_id WHERE m.role = 'assistant'"""
            )
            connection.execute("INSERT INTO settings (key, value) VALUES ('library_initialized', '1')")
        connection.execute(
            "UPDATE conversations SET title = 'New chat' WHERE title_state = 'pending' AND title = 'New conversation'"
        )
        from app.auth import ensure_auth_settings
        from app.services.plugins import seed_humanizer

        ensure_auth_settings(connection)
        seed_humanizer(connection, now_iso())
        connection.execute(
            """INSERT OR IGNORE INTO plugin_files (plugin_id, path, content)
               SELECT id, 'SKILL.md', instructions FROM plugins"""
        )
        connection.execute(
            "INSERT INTO settings (key, value) VALUES ('permission_mode', 'ask') "
            "ON CONFLICT(key) DO NOTHING"
        )
        connection.execute("DELETE FROM settings WHERE key = 'web_search_tavily_api_key'")
        if not connection.execute("SELECT 1 FROM settings WHERE key = 'default_provider_id'").fetchone():
            provider = connection.execute("SELECT id FROM providers WHERE active = 1 ORDER BY created_at LIMIT 1").fetchone()
            if provider:
                connection.execute("INSERT INTO settings (key, value) VALUES ('default_provider_id', ?)", (provider[0],))
        connection.commit()
    finally:
        connection.close()


def row_to_conversation(connection: sqlite3.Connection, row: sqlite3.Row) -> dict:
    """Serialize a conversation and its message history for the Next.js client."""
    messages = connection.execute(
        """SELECT id, role, content, model_id, status, created_at, reasoning_effort, reasoning, elapsed_ms
           FROM messages WHERE conversation_id = ? ORDER BY position""",
        (row["id"],),
    ).fetchall()
    updated_at = datetime.fromisoformat(row["updated_at"]).timestamp() * 1000
    return {
        "id": row["id"],
        "title": row["title"],
        "updatedAt": updated_at,
        "pinned": bool(row["pinned"]),
        "messages": [
            {
                "id": message["id"],
                "role": message["role"],
                "content": message["content"],
                "attachments": [
                    {"id": file["id"], "name": file["name"], "size": file["size"],
                     "mimeType": file["mime_type"], "stored": True}
                    for file in connection.execute(
                        "SELECT id, name, size, mime_type FROM attachments WHERE message_id = ? ORDER BY rowid",
                        (message["id"],),
                    )
                ],
                "model": message["model_id"],
                "secureInputs": [
                    {"id": item["id"], "name": item["name"], "url": item["url"],
                     "host": item["host"], "mode": item["mode"], "username": item["username"],
                     "needsSecret": item["item_id"] is None, "status": item["status"],
                     "expiresAt": item["expires_at"]}
                    for item in connection.execute(
                        "SELECT * FROM secure_input_requests WHERE message_id = ? ORDER BY rowid", (message["id"],),
                    )
                ],
                "permissions": [
                    {"id": item["id"], "connectionId": item["connection_id"],
                     "connectionName": item["connection_name"], "command": item["command"],
                     "reason": item["reason"], "status": item["status"], "expiresAt": item["expires_at"]}
                    for item in connection.execute(
                        "SELECT * FROM permission_requests WHERE message_id = ? ORDER BY rowid", (message["id"],),
                    )
                ],
                "thinking": message["reasoning_effort"],
                "reasoning": message["reasoning"],
                "elapsedMs": message["elapsed_ms"],
                "error": message["status"] == "error",
                "stopped": message["status"] == "stopped",
                "createdAt": message["created_at"],
            }
            for message in messages
        ],
    }


def get_conversation(connection: sqlite3.Connection, conversation_id: str) -> dict | None:
    """Return one conversation with messages, or ``None`` when it does not exist."""
    row = connection.execute(
        "SELECT id, title, pinned, updated_at FROM conversations WHERE id = ?",
        (conversation_id,),
    ).fetchone()
    return row_to_conversation(connection, row) if row else None