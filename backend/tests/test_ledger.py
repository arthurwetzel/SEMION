from datetime import datetime, timedelta, timezone

import psycopg
import pytest

from semiom import concepts, ledger, projections
from semiom.ledger import Event


def _create(conn, tenant, **kw):
    cid = concepts.next_concept_id(conn, tenant)
    terms = kw.pop("terms", [{"lang": "de", "text": "Sicherheitsventil", "status": "preferred"}])
    events, _ = concepts.create_concept_events(cid, actor="test", terms=terms, **kw)
    projections.commit_events(conn, tenant, events)
    conn.commit()
    return cid


def test_hash_chain_verifies_and_links(conn, tenant):
    _create(conn, tenant)
    _create(conn, tenant, terms=[{"lang": "en", "text": "pressure vessel", "status": "preferred"}])
    result = ledger.verify_chain(conn, tenant)
    assert result["ok"] is True
    assert result["events"] == 4
    events = ledger.load(conn, tenant)
    assert events[0].prev_hash is None
    for a, b in zip(events, events[1:]):
        assert b.prev_hash == a.hash


def test_ledger_is_append_only(conn, tenant):
    _create(conn, tenant)
    with pytest.raises(psycopg.errors.RaiseException):
        conn.execute("UPDATE ledger_event SET actor = 'x' WHERE tenant_id = %s", (tenant,))
    conn.rollback()
    with pytest.raises(psycopg.errors.RaiseException):
        conn.execute("DELETE FROM ledger_event WHERE tenant_id = %s", (tenant,))
    conn.rollback()


def test_tampering_is_detected(conn, tenant):
    _create(conn, tenant)
    # Manipulation an der Datenbank vorbei: Trigger kurz aus, Payload ändern
    conn.execute("ALTER TABLE ledger_event DISABLE TRIGGER ledger_event_no_update")
    conn.execute(
        "UPDATE ledger_event SET payload = jsonb_set(payload, '{text}', '\"Manipuliert\"')"
        " WHERE tenant_id = %s AND event_type = 'TermAdded'",
        (tenant,),
    )
    result = ledger.verify_chain(conn, tenant)
    conn.rollback()  # ALTER und UPDATE zurücknehmen
    assert result["ok"] is False
    assert result["broken_at_seq"] is not None


def test_time_travel_valid_at_and_known_at(conn, tenant):
    t0 = datetime(2025, 1, 1, tzinfo=timezone.utc)
    cid = concepts.next_concept_id(conn, tenant)
    events, _ = concepts.create_concept_events(
        cid, actor="test", valid_from=t0,
        terms=[{"lang": "fr", "text": "soupape de sûreté", "status": "preferred"}],
    )
    projections.commit_events(conn, tenant, events)
    conn.commit()
    state = concepts.load_state(conn, tenant, cid)
    term_id = next(iter(state["terms"]))

    # Ab 1. März 2025 gilt eine neue Benennung in Frankreich
    t1 = datetime(2025, 3, 1, tzinfo=timezone.utc)
    ev = concepts.update_term_event(state, term_id, {"text": "soupape de sécurité"}, actor="test", valid_from=t1)
    stored = projections.commit_events(conn, tenant, [ev])
    conn.commit()

    before = concepts.load_state(conn, tenant, cid, valid_at=t1 - timedelta(days=1))
    after = concepts.load_state(conn, tenant, cid, valid_at=t1)
    assert before["terms"][term_id]["text"] == "soupape de sûreté"
    assert after["terms"][term_id]["text"] == "soupape de sécurité"

    # Wissensstand vor der Buchung der Änderung kennt sie nicht, auch für spätere Gültigkeit
    known_before = concepts.load_state(
        conn, tenant, cid, valid_at=t1, known_at=stored[0].recorded_at - timedelta(microseconds=1)
    )
    assert known_before["terms"][term_id]["text"] == "soupape de sûreté"


def test_projection_rebuild_matches(conn, tenant):
    cid = _create(conn, tenant, terms=[
        {"lang": "de", "text": "Wartungsintervall", "status": "preferred"},
        {"lang": "en", "text": "maintenance interval", "status": "preferred"},
    ])
    before = conn.execute("SELECT lang, text, status FROM term WHERE tenant_id = %s ORDER BY lang", (tenant,)).fetchall()
    conn.execute("DELETE FROM concept WHERE tenant_id = %s", (tenant,))
    assert projections.rebuild_all(conn, tenant) == 1
    conn.commit()
    after = conn.execute("SELECT lang, text, status FROM term WHERE tenant_id = %s ORDER BY lang", (tenant,)).fetchall()
    assert before == after
    assert conn.execute("SELECT id FROM concept WHERE tenant_id = %s", (tenant,)).fetchone()["id"] == cid


def test_unknown_event_types_are_ignored(conn, tenant):
    cid = _create(conn, tenant)
    projections.commit_events(conn, tenant, [Event("concept", cid, "SomethingFromTheFuture", {"x": 1}, actor="test")])
    conn.commit()
    assert concepts.load_state(conn, tenant, cid)["exists"]
