"""Konzepte: Reducer über Ledger-Ereignisse und Befehle, die Ereignisse erzeugen.

Ein Konzept ist sprachneutral. Benennungen (Terms) hängen je Sprache (BCP 47)
am Konzept. Es gibt keine Quellsprache.
"""

from __future__ import annotations

import copy
import re
import uuid
from datetime import datetime
from typing import Any, Iterable

import psycopg

from . import ledger
from .ledger import Event, StoredEvent

AGGREGATE = "concept"

CONCEPT_STATUSES = {"draft", "approved", "retired"}
TERM_STATUSES = {"preferred", "admitted", "deprecated", "forbidden"}
RISK_CLASSES = {"kritisch", "sensibel", "standard"}
RELATION_TYPES = {"broader", "narrower", "related", "partOf", "hasPart"}
INVERSE_RELATION = {
    "broader": "narrower",
    "narrower": "broader",
    "related": "related",
    "partOf": "hasPart",
    "hasPart": "partOf",
}

# Vereinfachte BCP-47-Prüfung: Sprache, optional Schrift und Region/Variante
_BCP47 = re.compile(r"^[a-zA-Z]{2,3}(-[a-zA-Z]{4})?(-([a-zA-Z]{2}|[0-9]{3}))?(-[a-zA-Z0-9]{5,8})*$")


class DomainError(ValueError):
    """Fachlicher Fehler, der dem Aufrufer gemeldet wird."""

    def __init__(self, message: str, code: str = "invalid") -> None:
        super().__init__(message)
        self.code = code


class NotFound(DomainError):
    def __init__(self, message: str) -> None:
        super().__init__(message, code="not_found")


def normalize_lang(tag: str) -> str:
    """Normalisiert ein BCP-47-Tag (de-de -> de-DE, zh-hant-tw -> zh-Hant-TW)."""
    tag = (tag or "").strip().replace("_", "-")
    if not _BCP47.match(tag):
        raise DomainError(f"Ungültiges Sprachtag (BCP 47 erwartet): {tag!r}")
    parts = tag.split("-")
    out = [parts[0].lower()]
    for p in parts[1:]:
        if len(p) == 4 and p.isalpha():
            out.append(p.title())
        elif len(p) == 2 and p.isalpha():
            out.append(p.upper())
        else:
            out.append(p.lower())
    return "-".join(out)


# ---------------------------------------------------------------------------
# Reducer
# ---------------------------------------------------------------------------

def empty_state(concept_id: str) -> dict[str, Any]:
    return {
        "id": concept_id,
        "exists": False,
        "status": None,
        "subject_field": None,
        "note": None,
        "risk_class": "standard",
        "owner": None,
        "external_id": None,
        "created_at": None,
        "updated_at": None,
        "ledger_seq": None,
        "terms": {},
        "definitions": {},
        "relations": [],
    }


def apply(state: dict[str, Any], ev: StoredEvent) -> dict[str, Any]:
    """Wendet ein Ereignis auf den Zustand an (rein, ohne Datenbank)."""
    s = state
    p = ev.payload
    t = ev.event_type
    if t == "ConceptCreated":
        s["exists"] = True
        s["status"] = p.get("status", "draft")
        for k in ("subject_field", "note", "owner", "external_id"):
            s[k] = p.get(k)
        s["risk_class"] = p.get("risk_class") or "standard"
        s["created_at"] = ev.valid_from
    elif t == "ConceptUpdated":
        for k in ("subject_field", "note", "owner", "risk_class"):
            if k in p:
                s[k] = p[k]
    elif t == "ConceptStatusChanged":
        s["status"] = p["status"]
    elif t == "TermAdded":
        s["terms"][p["term_id"]] = {
            "id": p["term_id"],
            "lang": p["lang"],
            "text": p["text"],
            "status": p["status"],
            "part_of_speech": p.get("part_of_speech"),
            "context": p.get("context"),
            "source": p.get("source"),
        }
    elif t == "TermUpdated":
        term = s["terms"].get(p["term_id"])
        if term is not None:
            for k, v in p.get("changes", {}).items():
                term[k] = v
    elif t == "TermRemoved":
        s["terms"].pop(p["term_id"], None)
    elif t == "DefinitionSet":
        s["definitions"][p["lang"]] = {"text": p["text"], "source": p.get("source")}
    elif t == "DefinitionRemoved":
        s["definitions"].pop(p["lang"], None)
    elif t == "RelationAdded":
        rel = {"type": p["type"], "target_id": p["target_id"]}
        if rel not in s["relations"]:
            s["relations"].append(rel)
    elif t == "RelationRemoved":
        rel = {"type": p["type"], "target_id": p["target_id"]}
        if rel in s["relations"]:
            s["relations"].remove(rel)
    else:  # unbekannte Ereignisse werden ignoriert (vorwärtskompatibel)
        return s
    s["updated_at"] = ev.valid_from if s["updated_at"] is None else max(s["updated_at"], ev.valid_from)
    s["ledger_seq"] = ev.seq
    return s


def replay(
    concept_id: str,
    events: Iterable[StoredEvent],
    valid_at: datetime | None = None,
) -> dict[str, Any]:
    """Baut den Zustand aus Ereignissen; fachlich gültig zum Zeitpunkt ``valid_at``.

    Reihenfolge: nach fachlicher Gültigkeit, bei Gleichstand nach Buchung.
    """
    evs = [e for e in events if valid_at is None or e.valid_from <= valid_at]
    evs.sort(key=lambda e: (e.valid_from, e.seq))
    state = empty_state(concept_id)
    for e in evs:
        apply(state, e)
    return state


def load_state(
    conn: psycopg.Connection,
    tenant_id: str,
    concept_id: str,
    valid_at: datetime | None = None,
    known_at: datetime | None = None,
) -> dict[str, Any]:
    events = ledger.load(conn, tenant_id, AGGREGATE, concept_id, known_at=known_at)
    return replay(concept_id, events, valid_at=valid_at)


# ---------------------------------------------------------------------------
# Befehle
# ---------------------------------------------------------------------------

def next_concept_id(conn: psycopg.Connection, tenant_id: str) -> str:
    r = conn.execute(
        """
        INSERT INTO concept_counter (tenant_id, last_no) VALUES (%s, 1)
        ON CONFLICT (tenant_id) DO UPDATE SET last_no = concept_counter.last_no + 1
        RETURNING last_no
        """,
        (tenant_id,),
    ).fetchone()
    return f"SEM-{r['last_no']:06d}"


def _require(state: dict[str, Any]) -> None:
    if not state["exists"]:
        raise NotFound(f"Konzept {state['id']} existiert nicht")


def _clean(value: str | None) -> str | None:
    if value is None:
        return None
    value = value.strip()
    return value or None


def validate_term(lang: str, text: str, status: str) -> tuple[str, str, str]:
    lang = normalize_lang(lang)
    text = (text or "").strip()
    if not text:
        raise DomainError("Benennung darf nicht leer sein")
    if status not in TERM_STATUSES:
        raise DomainError(f"Unbekannter Status {status!r}; erlaubt: {sorted(TERM_STATUSES)}")
    return lang, text, status


def _check_preferred(state: dict[str, Any], lang: str, except_id: str | None = None) -> None:
    for t in state["terms"].values():
        if t["lang"] == lang and t["status"] == "preferred" and t["id"] != except_id:
            raise DomainError(
                f"Konzept {state['id']} hat in {lang} schon die bevorzugte Benennung "
                f"{t['text']!r}; erst diese umstufen",
                code="conflict",
            )


def create_concept_events(
    concept_id: str,
    *,
    actor: str,
    subject_field: str | None = None,
    note: str | None = None,
    risk_class: str = "standard",
    owner: str | None = None,
    external_id: str | None = None,
    status: str = "draft",
    terms: list[dict[str, Any]] | None = None,
    definitions: list[dict[str, Any]] | None = None,
    reason: str | None = None,
    valid_from: datetime | None = None,
    lenient: bool = False,
) -> tuple[list[Event], list[str]]:
    """Erzeugt die Ereignisse für ein neues Konzept samt Benennungen.

    ``lenient`` (für Importe): eine zweite bevorzugte Benennung derselben Sprache
    wird zu ``admitted`` herabgestuft statt abgelehnt; Warnungen gehen zurück.
    """
    if status not in CONCEPT_STATUSES:
        raise DomainError(f"Unbekannter Konzeptstatus {status!r}")
    if risk_class not in RISK_CLASSES:
        raise DomainError(f"Unbekannte Risikoklasse {risk_class!r}")
    warnings: list[str] = []
    events = [
        Event(AGGREGATE, concept_id, "ConceptCreated", {
            "status": status, "subject_field": _clean(subject_field), "note": _clean(note),
            "risk_class": risk_class, "owner": _clean(owner), "external_id": _clean(external_id),
        }, actor=actor, reason=reason, valid_from=valid_from)
    ]
    preferred_langs: set[str] = set()
    seen: set[tuple[str, str]] = set()
    for t in terms or []:
        lang, text, st = validate_term(t["lang"], t["text"], t.get("status", "admitted"))
        if (lang, text.casefold()) in seen:
            warnings.append(f"{concept_id}: doppelte Benennung {text!r} ({lang}) übersprungen")
            continue
        seen.add((lang, text.casefold()))
        if st == "preferred":
            if lang in preferred_langs:
                if not lenient:
                    raise DomainError(f"Mehr als eine bevorzugte Benennung in {lang}", code="conflict")
                warnings.append(
                    f"{concept_id}: zweite bevorzugte Benennung {text!r} ({lang}) als admitted übernommen"
                )
                st = "admitted"
            preferred_langs.add(lang)
        events.append(Event(AGGREGATE, concept_id, "TermAdded", {
            "term_id": uuid.uuid4().hex[:12], "lang": lang, "text": text, "status": st,
            "part_of_speech": _clean(t.get("part_of_speech")), "context": _clean(t.get("context")),
            "source": _clean(t.get("source")),
        }, actor=actor, reason=reason, valid_from=valid_from))
    for d in definitions or []:
        lang = normalize_lang(d["lang"])
        text = (d.get("text") or "").strip()
        if text:
            events.append(Event(AGGREGATE, concept_id, "DefinitionSet", {
                "lang": lang, "text": text, "source": _clean(d.get("source")),
            }, actor=actor, reason=reason, valid_from=valid_from))
    return events, warnings


def add_term_event(
    state: dict[str, Any], *, lang: str, text: str, status: str, actor: str,
    part_of_speech: str | None = None, context: str | None = None, source: str | None = None,
    reason: str | None = None, valid_from: datetime | None = None,
) -> Event:
    _require(state)
    lang, text, status = validate_term(lang, text, status)
    for t in state["terms"].values():
        if t["lang"] == lang and t["text"].casefold() == text.casefold():
            raise DomainError(f"Benennung {text!r} ({lang}) gibt es schon", code="conflict")
    if status == "preferred":
        _check_preferred(state, lang)
    return Event(AGGREGATE, state["id"], "TermAdded", {
        "term_id": uuid.uuid4().hex[:12], "lang": lang, "text": text, "status": status,
        "part_of_speech": _clean(part_of_speech), "context": _clean(context), "source": _clean(source),
    }, actor=actor, reason=reason, valid_from=valid_from)


def update_term_event(
    state: dict[str, Any], term_id: str, changes: dict[str, Any], *, actor: str,
    reason: str | None = None, valid_from: datetime | None = None,
) -> Event:
    _require(state)
    term = state["terms"].get(term_id)
    if term is None:
        raise NotFound(f"Benennung {term_id} gibt es in {state['id']} nicht")
    allowed = {"text", "status", "part_of_speech", "context", "source"}
    clean: dict[str, Any] = {}
    for k, v in changes.items():
        if k not in allowed:
            raise DomainError(f"Feld {k!r} kann nicht geändert werden")
        if k == "status":
            if v not in TERM_STATUSES:
                raise DomainError(f"Unbekannter Status {v!r}")
            if v == "preferred":
                _check_preferred(state, term["lang"], except_id=term_id)
        if k == "text":
            v = (v or "").strip()
            if not v:
                raise DomainError("Benennung darf nicht leer sein")
        if v != term.get(k):
            clean[k] = v
    if not clean:
        raise DomainError("Keine Änderung", code="no_change")
    return Event(AGGREGATE, state["id"], "TermUpdated", {"term_id": term_id, "changes": clean},
                 actor=actor, reason=reason, valid_from=valid_from)


def set_status_event(
    state: dict[str, Any], status: str, *, actor: str, reason: str | None = None,
    valid_from: datetime | None = None,
) -> Event:
    _require(state)
    if status not in CONCEPT_STATUSES:
        raise DomainError(f"Unbekannter Konzeptstatus {status!r}")
    if status == state["status"]:
        raise DomainError("Keine Änderung", code="no_change")
    if status == "approved" and not any(t["status"] == "preferred" for t in state["terms"].values()):
        raise DomainError("Freigabe braucht mindestens eine bevorzugte Benennung")
    return Event(AGGREGATE, state["id"], "ConceptStatusChanged", {"status": status},
                 actor=actor, reason=reason, valid_from=valid_from)


def relation_events(
    source: dict[str, Any], target: dict[str, Any], rel_type: str, *, actor: str,
    remove: bool = False, reason: str | None = None,
) -> list[Event]:
    """Relationen werden beidseitig gebucht (broader <-> narrower usw.)."""
    _require(source)
    _require(target)
    if rel_type not in RELATION_TYPES:
        raise DomainError(f"Unbekannter Relationstyp {rel_type!r}")
    if source["id"] == target["id"]:
        raise DomainError("Ein Konzept kann nicht mit sich selbst verknüpft werden")
    et = "RelationRemoved" if remove else "RelationAdded"
    return [
        Event(AGGREGATE, source["id"], et, {"type": rel_type, "target_id": target["id"]},
              actor=actor, reason=reason),
        Event(AGGREGATE, target["id"], et, {"type": INVERSE_RELATION[rel_type], "target_id": source["id"]},
              actor=actor, reason=reason),
    ]


def snapshot(state: dict[str, Any]) -> dict[str, Any]:
    """Zustand als JSON-fähiges Objekt für die API (Konzeptpass)."""
    s = copy.deepcopy(state)
    by_lang: dict[str, list[dict[str, Any]]] = {}
    order = {"preferred": 0, "admitted": 1, "deprecated": 2, "forbidden": 3}
    for t in sorted(s["terms"].values(), key=lambda t: (t["lang"], order[t["status"]], t["text"])):
        by_lang.setdefault(t["lang"], []).append(t)
    for k in ("created_at", "updated_at"):
        if s[k] is not None:
            s[k] = s[k].isoformat()
    s["terms"] = by_lang
    s.pop("exists")
    return s
