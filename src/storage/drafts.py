"""SQLite storage for article drafts."""

import json
import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from uuid import uuid4

SQLITE_PREFIX = "sqlite:///"

SCHEMA = """
CREATE TABLE IF NOT EXISTS drafts (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    topic TEXT,
    content TEXT NOT NULL,
    word_count INTEGER NOT NULL,
    sources TEXT NOT NULL,
    quality_score REAL,
    version INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
)
"""


class DraftStorageError(RuntimeError):
    """Raised when the draft database cannot be used."""


class DraftNotFoundError(LookupError):
    """Raised when a draft does not exist."""


class DraftConflictError(RuntimeError):
    """Raised when a draft was saved somewhere else since it was loaded."""


class DraftStore:
    """
    Keep drafts in a SQLite file.

    The file is created on first use, and every call opens its own connection
    because FastAPI runs the routes in different threads.
    """

    def __init__(self, database_url: str | None):
        self.database_url = database_url

    def _path(self) -> str:
        if not self.database_url:
            raise DraftStorageError("Draft storage is turned off; set DATABASE_URL to use it")
        path = self.database_url.removeprefix(SQLITE_PREFIX)
        if path == self.database_url or not path or path == ":memory:":
            raise DraftStorageError("DATABASE_URL must point to a SQLite file, like sqlite:///./data/app.db")
        return path

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        path = self._path()
        try:
            Path(path).parent.mkdir(parents=True, exist_ok=True)
            connection = sqlite3.connect(path, timeout=10)
            try:
                connection.row_factory = sqlite3.Row
                with connection:
                    connection.execute(SCHEMA)
                    yield connection
            finally:
                connection.close()
        except (sqlite3.Error, OSError) as exc:
            raise DraftStorageError(f"Draft storage is not available: {exc}") from exc

    def list_all(self) -> list[dict[str, Any]]:
        """Return every draft without its content, last edited first."""
        with self._connect() as connection:
            rows = connection.execute(
                "SELECT id, title, word_count, version, created_at, updated_at"
                " FROM drafts ORDER BY updated_at DESC"
            ).fetchall()
        return [dict(row) for row in rows]

    def get(self, draft_id: str) -> dict[str, Any]:
        with self._connect() as connection:
            return self._read(connection, draft_id)

    def create(
        self,
        title: str,
        content: dict[str, Any],
        word_count: int = 0,
        topic: str | None = None,
        sources: list[dict[str, str]] | None = None,
        quality_score: float | None = None,
    ) -> dict[str, Any]:
        draft_id = uuid4().hex
        now = _now()
        with self._connect() as connection:
            connection.execute(
                "INSERT INTO drafts VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)",
                (
                    draft_id, title, topic, json.dumps(content), word_count,
                    json.dumps(sources or []), quality_score, now, now,
                ),
            )
            return self._read(connection, draft_id)

    def update(
        self, draft_id: str, title: str, content: dict[str, Any], word_count: int, version: int
    ) -> dict[str, Any]:
        """Save a draft if it is still at the version the caller loaded."""
        with self._connect() as connection:
            changed = connection.execute(
                "UPDATE drafts SET title = ?, content = ?, word_count = ?,"
                " version = version + 1, updated_at = ? WHERE id = ? AND version = ?",
                (title, json.dumps(content), word_count, _now(), draft_id, version),
            ).rowcount
            draft = self._read(connection, draft_id)
            if not changed:
                raise DraftConflictError("This draft was changed somewhere else")
            return draft

    def delete(self, draft_id: str) -> None:
        with self._connect() as connection:
            if not connection.execute("DELETE FROM drafts WHERE id = ?", (draft_id,)).rowcount:
                raise DraftNotFoundError("Draft not found")

    @staticmethod
    def _read(connection: sqlite3.Connection, draft_id: str) -> dict[str, Any]:
        row = connection.execute("SELECT * FROM drafts WHERE id = ?", (draft_id,)).fetchone()
        if row is None:
            raise DraftNotFoundError("Draft not found")
        return {**dict(row), "content": json.loads(row["content"]), "sources": json.loads(row["sources"])}


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()
