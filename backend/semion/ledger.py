"""Bedeutungs-Ledger: unveränderliche, zweizeitige Ereignisse mit Hash-Kette.

Jede Änderung an Bedeutung wird hier als Ereignis gebucht. ``valid_from`` ist
die fachliche Gültigkeit, ``recorded_at`` der Erfassungszeitpunkt. Die
Hash-Kette je Mandant macht nachträgliche Manipulation erkennbar.
"""

from __future__ import annotations

import hashlib
import json
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Iterable

import psycopg


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


@dataclass(frozen=True)
class Event:
    aggregate_type: str
    aggregate_id: str
    event_type: str
    payload: dict[str, Any]
    actor: str
    reason: str | None = None
    valid_from: datetime | None = None
    event_id: uuid.UUID = field(default_factory=uuid.uuid4)


@dataclass(frozen=True)
class StoredEvent:
    seq: int
    event_id: uuid.UUID
    tenant_id: str
    aggregate_type: str
    aggregate_id: str
    event_type: str
    payload: dict[str, Any]
    valid_from: datetime
    recorded_at: datetime
    actor: str
    reason: str | None
    prev_hash: str | None
    hash: str

    def as_dict(self) -> dict[str, Any]:
        return {
            "seq": self.seq,
            "event_id": str(self.event_id),
            "aggregate_type": self.aggregate_type,
            "aggregate_id": self.aggregate_id,
            "event_type": self.event_type,
            "payload": self.payload,
            "valid_from": self.valid_from.isoformat(),
            "recorded_at": self.recorded_at.isoformat(),
            "actor": self.actor,
            "reason": self.reason,
            "hash": self.hash,
        }


def _canonical(obj: Any) -> str:
    return json.dumps(obj, sort_keys=True, ensure_ascii=False, separators=(",", ":"), default=str)


def compute_hash(
    prev_hash: str | None,
    *,
    event_id: uuid.UUID,
    tenant_id: str,
    aggregate_type: str,
    aggregate_id: str,
    event_type: str,
    payload: dict[str, Any],
    valid_from: datetime,
    recorded_at: datetime,
    actor: str,
    reason: str | None,
) -> str:
    body = _canonical(
        {
            "prev": prev_hash,
            "event_id": str(event_id),
            "tenant": tenant_id,
            "aggregate": [aggregate_type, aggregate_id],
            "type": event_type,
            "payload": payload,
            "valid_from": valid_from.astimezone(timezone.utc).isoformat(),
            "recorded_at": recorded_at.astimezone(timezone.utc).isoformat(),
            "actor": actor,
            "reason": reason,
        }
    )
    return hashlib.sha256(body.encode("utf-8")).hexdigest()


def append(conn: psycopg.Connection, tenant_id: str, events: Iterable[Event]) -> list[StoredEvent]:
    """Bucht Ereignisse innerhalb der laufenden Transaktion.

    Ein Advisory-Lock je Mandant serialisiert die Hash-Kette.
    """
    conn.execute("SELECT pg_advisory_xact_lock(hashtext(%s))", ("ledger:" + tenant_id,))
    row = conn.execute(
        "SELECT hash FROM ledger_event WHERE tenant_id = %s ORDER BY seq DESC LIMIT 1",
        (tenant_id,),
    ).fetchone()
    prev_hash = row["hash"] if row else None
    stored: list[StoredEvent] = []
    for ev in events:
        recorded_at = utcnow()
        valid_from = ev.valid_from or recorded_at
        if valid_from.tzinfo is None:
            raise ValueError("valid_from braucht eine Zeitzone")
        h = compute_hash(
            prev_hash,
            event_id=ev.event_id,
            tenant_id=tenant_id,
            aggregate_type=ev.aggregate_type,
            aggregate_id=ev.aggregate_id,
            event_type=ev.event_type,
            payload=ev.payload,
            valid_from=valid_from,
            recorded_at=recorded_at,
            actor=ev.actor,
            reason=ev.reason,
        )
        r = conn.execute(
            """
            INSERT INTO ledger_event (event_id, tenant_id, aggregate_type, aggregate_id,
                event_type, payload, valid_from, recorded_at, actor, reason, prev_hash, hash)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            RETURNING seq
            """,
            (
                ev.event_id, tenant_id, ev.aggregate_type, ev.aggregate_id, ev.event_type,
                psycopg.types.json.Jsonb(ev.payload), valid_from, recorded_at, ev.actor,
                ev.reason, prev_hash, h,
            ),
        ).fetchone()
        stored.append(
            StoredEvent(
                seq=r["seq"], event_id=ev.event_id, tenant_id=tenant_id,
                aggregate_type=ev.aggregate_type, aggregate_id=ev.aggregate_id,
                event_type=ev.event_type, payload=ev.payload, valid_from=valid_from,
                recorded_at=recorded_at, actor=ev.actor, reason=ev.reason,
                prev_hash=prev_hash, hash=h,
            )
        )
        prev_hash = h
    return stored


def _row_to_event(r: dict[str, Any]) -> StoredEvent:
    return StoredEvent(
        seq=r["seq"], event_id=r["event_id"], tenant_id=r["tenant_id"],
        aggregate_type=r["aggregate_type"], aggregate_id=r["aggregate_id"],
        event_type=r["event_type"], payload=r["payload"], valid_from=r["valid_from"],
        recorded_at=r["recorded_at"], actor=r["actor"], reason=r["reason"],
        prev_hash=r["prev_hash"], hash=r["hash"],
    )


def load(
    conn: psycopg.Connection,
    tenant_id: str,
    aggregate_type: str | None = None,
    aggregate_id: str | None = None,
    known_at: datetime | None = None,
) -> list[StoredEvent]:
    """Lädt Ereignisse in Buchungsreihenfolge, optional nur die bis ``known_at`` erfassten."""
    sql = "SELECT * FROM ledger_event WHERE tenant_id = %s"
    params: list[Any] = [tenant_id]
    if aggregate_type is not None:
        sql += " AND aggregate_type = %s"
        params.append(aggregate_type)
    if aggregate_id is not None:
        sql += " AND aggregate_id = %s"
        params.append(aggregate_id)
    if known_at is not None:
        sql += " AND recorded_at <= %s"
        params.append(known_at)
    sql += " ORDER BY seq"
    return [_row_to_event(r) for r in conn.execute(sql, params).fetchall()]


def head(conn: psycopg.Connection, tenant_id: str) -> dict[str, Any] | None:
    """Aktueller Ledger-Stand eines Mandanten (für Antwortquittungen)."""
    r = conn.execute(
        "SELECT seq, hash, recorded_at FROM ledger_event WHERE tenant_id = %s"
        " ORDER BY seq DESC LIMIT 1",
        (tenant_id,),
    ).fetchone()
    if r is None:
        return None
    return {"seq": r["seq"], "hash": r["hash"], "recorded_at": r["recorded_at"].isoformat()}


def verify_chain(conn: psycopg.Connection, tenant_id: str) -> dict[str, Any]:
    """Prüft die Hash-Kette eines Mandanten vollständig."""
    prev: str | None = None
    count = 0
    for ev in load(conn, tenant_id):
        expected = compute_hash(
            prev,
            event_id=ev.event_id, tenant_id=ev.tenant_id, aggregate_type=ev.aggregate_type,
            aggregate_id=ev.aggregate_id, event_type=ev.event_type, payload=ev.payload,
            valid_from=ev.valid_from, recorded_at=ev.recorded_at, actor=ev.actor,
            reason=ev.reason,
        )
        if ev.prev_hash != prev or ev.hash != expected:
            return {"ok": False, "events": count, "broken_at_seq": ev.seq}
        prev = ev.hash
        count += 1
    return {"ok": True, "events": count, "head": prev}
