"""Datenbankzugriff und Migrationen."""

from __future__ import annotations

from contextlib import contextmanager
from importlib import resources
from typing import Iterator

import psycopg
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

_pool: ConnectionPool | None = None


def init_pool(database_url: str) -> ConnectionPool:
    global _pool
    if _pool is None:
        _pool = ConnectionPool(
            database_url, min_size=1, max_size=10, kwargs={"row_factory": dict_row}, open=True
        )
    return _pool


def close_pool() -> None:
    global _pool
    if _pool is not None:
        _pool.close()
        _pool = None


@contextmanager
def connection() -> Iterator[psycopg.Connection]:
    if _pool is None:
        raise RuntimeError("Datenbank-Pool ist nicht initialisiert")
    with _pool.connection() as conn:
        yield conn


def migrate(conn: psycopg.Connection) -> list[str]:
    """Spielt alle noch nicht angewendeten SQL-Migrationen in Namensreihenfolge ein."""
    conn.execute(
        "CREATE TABLE IF NOT EXISTS schema_migration ("
        " name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())"
    )
    done = {r["name"] if isinstance(r, dict) else r[0]
            for r in conn.execute("SELECT name FROM schema_migration").fetchall()}
    applied: list[str] = []
    files = sorted(
        (f for f in resources.files("semion.migrations").iterdir() if f.name.endswith(".sql")),
        key=lambda f: f.name,
    )
    for f in files:
        if f.name in done:
            continue
        sql = f.read_text(encoding="utf-8")
        # schema_migration wird oben bereits angelegt
        sql = sql.replace("CREATE TABLE schema_migration", "CREATE TABLE IF NOT EXISTS schema_migration")
        conn.execute(sql)
        conn.execute("INSERT INTO schema_migration (name) VALUES (%s)", (f.name,))
        applied.append(f.name)
    conn.commit()
    return applied
