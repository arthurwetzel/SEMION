"""Projektionen: lesbare Tabellen, abgeleitet aus dem Ledger.

Die Projektion eines Konzepts wird nach jeder Buchung aus seinen Ereignissen
neu berechnet. ``rebuild_all`` baut alle Projektionen eines Mandanten neu auf,
etwa nach einem Schemawechsel oder für Ereignisse mit späterer Gültigkeit.
"""

from __future__ import annotations

from typing import Iterable

import psycopg

from . import concepts, ledger
from .ledger import utcnow


def project_concept(conn: psycopg.Connection, tenant_id: str, concept_id: str) -> None:
    state = concepts.load_state(conn, tenant_id, concept_id, valid_at=utcnow())
    conn.execute("DELETE FROM concept WHERE tenant_id = %s AND id = %s", (tenant_id, concept_id))
    if not state["exists"]:
        return
    conn.execute(
        """
        INSERT INTO concept (tenant_id, id, status, subject_field, note, risk_class, owner,
                             external_id, created_at, updated_at, ledger_seq)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
        """,
        (tenant_id, concept_id, state["status"], state["subject_field"], state["note"],
         state["risk_class"], state["owner"], state["external_id"], state["created_at"], state["updated_at"],
         state["ledger_seq"]),
    )
    with conn.cursor() as cur:
        cur.executemany(
            """
            INSERT INTO term (tenant_id, id, concept_id, lang, text, status, part_of_speech, context, source)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
            """,
            [(tenant_id, t["id"], concept_id, t["lang"], t["text"], t["status"],
              t.get("part_of_speech"), t.get("context"), t.get("source"))
             for t in state["terms"].values()],
        )
        cur.executemany(
            "INSERT INTO definition (tenant_id, concept_id, lang, text, source) VALUES (%s, %s, %s, %s, %s)",
            [(tenant_id, concept_id, lang, d["text"], d.get("source"))
             for lang, d in state["definitions"].items()],
        )
        cur.executemany(
            "INSERT INTO relation (tenant_id, concept_id, type, target_id) VALUES (%s, %s, %s, %s)",
            [(tenant_id, concept_id, r["type"], r["target_id"]) for r in state["relations"]],
        )


def project_many(conn: psycopg.Connection, tenant_id: str, concept_ids: Iterable[str]) -> None:
    for cid in dict.fromkeys(concept_ids):
        project_concept(conn, tenant_id, cid)


def rebuild_all(conn: psycopg.Connection, tenant_id: str) -> int:
    ids = [r["aggregate_id"] for r in conn.execute(
        "SELECT DISTINCT aggregate_id FROM ledger_event WHERE tenant_id = %s AND aggregate_type = %s",
        (tenant_id, concepts.AGGREGATE),
    ).fetchall()]
    project_many(conn, tenant_id, ids)
    return len(ids)


def commit_events(conn: psycopg.Connection, tenant_id: str, events: list[ledger.Event]) -> list[ledger.StoredEvent]:
    """Bucht Ereignisse und aktualisiert die betroffenen Projektionen in einer Transaktion.

    Die Transaktion steuert der Aufrufer.
    """
    stored = ledger.append(conn, tenant_id, events)
    project_many(
        conn, tenant_id, (e.aggregate_id for e in stored if e.aggregate_type == concepts.AGGREGATE)
    )
    return stored
