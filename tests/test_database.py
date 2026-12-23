import pytest

from server import database


def test_local_sqlite_connection_does_not_require_psycopg(tmp_path, monkeypatch):
    monkeypatch.setattr(database, "psycopg", None)
    monkeypatch.setattr(database, "_PSYCOPG_IMPORT_ERROR", ImportError("driver unavailable"))
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("POSTGRES_URL", raising=False)
    monkeypatch.delenv("VERCEL", raising=False)

    connection = database.connect(tmp_path / "local.db")

    assert isinstance(connection, database.SqliteDatabase)
    connection.close()


def test_postgres_connection_reports_unavailable_driver(tmp_path, monkeypatch):
    monkeypatch.setattr(database, "psycopg", None)
    monkeypatch.setattr(database, "_PSYCOPG_IMPORT_ERROR", ImportError("driver unavailable"))
    monkeypatch.setenv("DATABASE_URL", "postgresql://localhost/test")
    monkeypatch.delenv("VERCEL", raising=False)

    with pytest.raises(RuntimeError, match="psycopg could not be loaded"):
        database.connect(tmp_path / "local.db")
