"""SQLite storage for conversation history and long-term memories.

Thread-safety: each call opens its own short-lived connection, which is
safe with Flask's threaded server and keeps memory use low on phones.
"""
import os
import sqlite3
import threading
from datetime import datetime, timezone

_lock = threading.Lock()

SCHEMA = """
CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_session ON messages(session_id, id);
CREATE TABLE IF NOT EXISTS memories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    content TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL
);
"""


def _now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class MemoryStore:
    def __init__(self, db_path):
        self.db_path = db_path
        folder = os.path.dirname(db_path)
        if folder:
            os.makedirs(folder, exist_ok=True)
        with self._connect() as conn:
            conn.executescript(SCHEMA)

    def _connect(self):
        conn = sqlite3.connect(self.db_path, timeout=10)
        conn.row_factory = sqlite3.Row
        return conn

    # ----- conversation history -------------------------------------------
    def add_message(self, session_id, role, content):
        with _lock, self._connect() as conn:
            conn.execute(
                "INSERT INTO messages (session_id, role, content, created_at) VALUES (?, ?, ?, ?)",
                (session_id, role, content, _now()),
            )

    def recent_messages(self, session_id, limit=12):
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT role, content FROM messages WHERE session_id = ? ORDER BY id DESC LIMIT ?",
                (session_id, limit),
            ).fetchall()
        return [{"role": r["role"], "content": r["content"]} for r in reversed(rows)]

    def clear_history(self, session_id):
        with _lock, self._connect() as conn:
            conn.execute("DELETE FROM messages WHERE session_id = ?", (session_id,))

    # ----- long-term memory -----------------------------------------------
    def add_memory(self, content):
        content = content.strip()
        if not content:
            raise ValueError("Memory text is empty.")
        with _lock, self._connect() as conn:
            conn.execute(
                "INSERT OR IGNORE INTO memories (content, created_at) VALUES (?, ?)",
                (content[:500], _now()),
            )

    def list_memories(self):
        with self._connect() as conn:
            rows = conn.execute("SELECT id, content, created_at FROM memories ORDER BY id").fetchall()
        return [dict(r) for r in rows]

    def memory_texts(self, limit=30):
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT content FROM memories ORDER BY id DESC LIMIT ?", (limit,)
            ).fetchall()
        return [r["content"] for r in reversed(rows)]

    def delete_memory(self, memory_id):
        with _lock, self._connect() as conn:
            cur = conn.execute("DELETE FROM memories WHERE id = ?", (memory_id,))
            return cur.rowcount > 0
