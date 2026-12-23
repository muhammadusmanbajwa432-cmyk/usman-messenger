"""Database connections: Postgres when DATABASE_URL is set, otherwise local SQLite.

Queries elsewhere are written once, with `?` placeholders and SQL that both
engines understand. All queries run synchronously on the event loop thread, so
one connection per process is enough and transactions never interleave.
"""

from __future__ import annotations

import logging
import os
import sqlite3
import time
from pathlib import Path
from typing import Any, Iterable, Optional, Sequence

try:
    import psycopg
    from psycopg.rows import dict_row
except ImportError as exc:
    psycopg = None
    dict_row = None
    _PSYCOPG_IMPORT_ERROR = exc
else:
    _PSYCOPG_IMPORT_ERROR = None

logger = logging.getLogger(__name__)

# Either engine's "unique / foreign key constraint failed" error.
INTEGRITY_ERRORS = (sqlite3.IntegrityError,) + (
    (psycopg.IntegrityError,) if psycopg is not None else ()
)

# Neon closes idle connections and Vercel freezes idle instances, so a
# connection unused for this long is checked before it is trusted again.
IDLE_CHECK_SECONDS = 20
CONNECT_TIMEOUT_SECONDS = 15
SCHEMA_LOCK_ID = 7283401


def database_url() -> str:
    return (os.environ.get("DATABASE_URL") or os.environ.get("POSTGRES_URL") or "").strip()


class PostgresDatabase:
    """Offers the small part of the sqlite3 connection API that the app uses."""

    def __init__(self, url: str) -> None:
        if psycopg is None:
            raise RuntimeError(
                "PostgreSQL support is unavailable because psycopg could not be loaded."
            ) from _PSYCOPG_IMPORT_ERROR
        self._url = url
        self._last_used = 0.0
        self._conn = self._connect()

    def _connect(self) -> psycopg.Connection:
        conn = psycopg.connect(
            self._url,
            autocommit=True,
            row_factory=dict_row,
            # Client-side binding and no prepared statements: both are needed
            # for Neon's pooled (PgBouncer) connection string.
            cursor_factory=psycopg.ClientCursor,
            prepare_threshold=None,
            connect_timeout=CONNECT_TIMEOUT_SECONDS,
            # Give up on a dead connection in seconds instead of minutes.
            keepalives_idle=30,
            tcp_user_timeout=10_000,
        )
        self._last_used = time.time()
        return conn

    def _connection(self) -> psycopg.Connection:
        in_transaction = self._conn.info.transaction_status != psycopg.pq.TransactionStatus.IDLE
        if self._conn.closed:
            self._conn = self._connect()
        elif not in_transaction and time.time() - self._last_used > IDLE_CHECK_SECONDS:
            try:
                self._conn.execute("SELECT 1")
            except psycopg.OperationalError:
                logger.info("Postgres connection was dropped while idle; reconnecting")
                self._conn.close()
                self._conn = self._connect()
        self._last_used = time.time()
        return self._conn

    def execute(self, sql: str, params: Optional[Sequence[Any]] = None) -> psycopg.Cursor:
        if params is None:
            return self._connection().execute(sql)
        return self._connection().execute(sql.replace("?", "%s"), params)

    def executemany(self, sql: str, rows: Iterable[Sequence[Any]]) -> None:
        # psycopg's own executemany uses pipeline mode, which poolers may not support.
        for row in rows:
            self.execute(sql, row)

    def begin_write(self) -> None:
        self.execute("BEGIN")

    def commit(self) -> None:
        self._conn.commit()

    def rollback(self) -> None:
        if not self._conn.closed:
            self._conn.rollback()

    def create_schema(self, schema: str) -> None:
        self.execute("BEGIN")
        try:
            # Several instances can cold-start at once; let one create tables.
            self.execute("SELECT pg_advisory_xact_lock(?)", (SCHEMA_LOCK_ID,))
            self.execute(schema)
            self.execute("ALTER TABLE uploads ADD COLUMN IF NOT EXISTS image_data BYTEA")
            self.commit()
        except Exception:
            self.rollback()
            raise

    def close(self) -> None:
        self._conn.close()


class SqliteDatabase:
    """Local development database."""

    def __init__(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(path, check_same_thread=False, timeout=30, isolation_level=None)
        self._conn.row_factory = sqlite3.Row
        self._conn.execute("PRAGMA journal_mode = WAL")
        self._conn.execute("PRAGMA foreign_keys = ON")

    def execute(self, sql: str, params: Sequence[Any] = ()) -> sqlite3.Cursor:
        return self._conn.execute(sql, params)

    def executemany(self, sql: str, rows: Iterable[Sequence[Any]]) -> None:
        self._conn.executemany(sql, rows)

    def begin_write(self) -> None:
        self._conn.execute("BEGIN IMMEDIATE")

    def commit(self) -> None:
        self._conn.commit()

    def rollback(self) -> None:
        self._conn.rollback()

    def create_schema(self, schema: str) -> None:
        self._conn.executescript(schema)
        columns = self._conn.execute("PRAGMA table_info(uploads)").fetchall()
        if not any(column["name"] == "image_data" for column in columns):
            self._conn.execute("ALTER TABLE uploads ADD COLUMN image_data BLOB")

    def close(self) -> None:
        self._conn.close()


def connect(sqlite_path: Path):
    url = database_url()
    if url:
        return PostgresDatabase(url)
    if os.environ.get("VERCEL"):
        raise RuntimeError(
            "DATABASE_URL is not set. Connect the Neon database to this Vercel project and redeploy."
        )
    return SqliteDatabase(sqlite_path)
