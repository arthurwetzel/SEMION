"""Testumgebung: eine frische Datenbank je Testlauf.

SEMION_TEST_ADMIN_URL zeigt auf eine Postgres-Instanz mit pgvector, in der eine
Datenbank angelegt und gelöscht werden darf.
"""

from __future__ import annotations

import os
import uuid

import psycopg
import pytest
from psycopg.conninfo import make_conninfo
from psycopg.rows import dict_row

ADMIN_URL = os.environ.get("SEMION_TEST_ADMIN_URL", "postgresql://postgres@localhost:5432/postgres")


def _url_for(dbname: str) -> str:
    return make_conninfo(ADMIN_URL, dbname=dbname)


@pytest.fixture(scope="session")
def database_url():
    name = f"semion_test_{uuid.uuid4().hex[:8]}"
    with psycopg.connect(ADMIN_URL, autocommit=True) as admin:
        admin.execute(f'CREATE DATABASE "{name}"')
    url = _url_for(name)
    os.environ["SEMION_DATABASE_URL"] = url
    from semion import db

    with psycopg.connect(url, row_factory=dict_row) as conn:
        db.migrate(conn)
    yield url
    db.close_pool()
    with psycopg.connect(ADMIN_URL, autocommit=True) as admin:
        admin.execute(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)')


@pytest.fixture
def conn(database_url):
    with psycopg.connect(database_url, row_factory=dict_row) as c:
        yield c


@pytest.fixture
def tenant():
    """Jeder Test bekommt einen eigenen Mandanten und damit eine eigene Ledger-Kette."""
    return f"t_{uuid.uuid4().hex[:8]}"


@pytest.fixture
def client(database_url):
    from fastapi.testclient import TestClient

    from semion.api.main import app

    with TestClient(app) as c:
        yield c
