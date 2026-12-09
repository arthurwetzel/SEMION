"""REST-API von Semion (MVP Woche 1): Konzepte, Benennungen, Ledger, Importe."""

from __future__ import annotations

from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import Annotated, Any, Literal

import psycopg
from fastapi import Depends, FastAPI, File, Header, HTTPException, Query, UploadFile
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from .. import concepts, db, ledger, projections
from ..concepts import DomainError, NotFound
from ..config import get_settings
from ..importers import run_import
from ..importers.table import parse_csv, parse_xlsx
from ..importers.tbx import parse_tbx

MAX_UPLOAD = 25 * 1024 * 1024


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    pool = db.init_pool(settings.database_url)
    with pool.connection() as conn:
        db.migrate(conn)
    yield
    db.close_pool()


app = FastAPI(
    title="Semion API",
    version="0.1.0",
    description="Multilinguales Knowledge-Management-System: Konzepte, Benennungen und Bedeutungs-Ledger.",
    lifespan=lifespan,
)


@app.exception_handler(DomainError)
async def domain_error_handler(_, exc: DomainError):
    status = {"not_found": 404, "conflict": 409, "no_change": 409}.get(exc.code, 422)
    return JSONResponse(status_code=status, content={"error": exc.code, "detail": str(exc)})


# ---------------------------------------------------------------------------
# Abhängigkeiten
# ---------------------------------------------------------------------------

def get_conn():
    with db.connection() as conn:
        yield conn


def get_tenant(x_semion_tenant: Annotated[str | None, Header()] = None) -> str:
    # Authentifizierung (OIDC) folgt zu Produkt 1.0; bis dahin Mandant per Header.
    return (x_semion_tenant or get_settings().default_tenant).strip()


def get_actor(x_semion_user: Annotated[str | None, Header()] = None) -> str:
    return (x_semion_user or "anonymous").strip()


Conn = Annotated[psycopg.Connection, Depends(get_conn)]
Tenant = Annotated[str, Depends(get_tenant)]
Actor = Annotated[str, Depends(get_actor)]


def _aware(dt: datetime | None) -> datetime | None:
    if dt is not None and dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------

TermStatus = Literal["preferred", "admitted", "deprecated", "forbidden"]


class TermIn(BaseModel):
    lang: str = Field(examples=["de-DE"])
    text: str = Field(examples=["Sicherheitsventil"])
    status: TermStatus = "admitted"
    part_of_speech: str | None = None
    context: str | None = None
    source: str | None = None


class DefinitionIn(BaseModel):
    lang: str
    text: str
    source: str | None = None


class ConceptIn(BaseModel):
    subject_field: str | None = None
    note: str | None = None
    risk_class: Literal["kritisch", "sensibel", "standard"] = "standard"
    owner: str | None = None
    terms: list[TermIn] = Field(min_length=1)
    definitions: list[DefinitionIn] = []
    reason: str | None = None
    valid_from: datetime | None = None


class TermPatch(BaseModel):
    text: str | None = None
    status: TermStatus | None = None
    part_of_speech: str | None = None
    context: str | None = None
    source: str | None = None
    reason: str | None = None
    valid_from: datetime | None = None


class StatusIn(BaseModel):
    status: Literal["draft", "approved", "retired"]
    reason: str | None = None
    valid_from: datetime | None = None


class RelationIn(BaseModel):
    type: Literal["broader", "narrower", "related", "partOf", "hasPart"]
    target_id: str
    reason: str | None = None


class DefinitionPut(BaseModel):
    text: str
    source: str | None = None
    reason: str | None = None


# ---------------------------------------------------------------------------
# Hilfen
# ---------------------------------------------------------------------------

def _commit(conn: psycopg.Connection, tenant: str, events: list[ledger.Event]) -> list[ledger.StoredEvent]:
    try:
        stored = projections.commit_events(conn, tenant, events)
        conn.commit()
        return stored
    except Exception:
        conn.rollback()
        raise


def _passport(conn: psycopg.Connection, tenant: str, concept_id: str) -> dict[str, Any]:
    state = concepts.load_state(conn, tenant, concept_id)
    if not state["exists"]:
        raise NotFound(f"Konzept {concept_id} existiert nicht")
    return concepts.snapshot(state)


# ---------------------------------------------------------------------------
# Endpunkte
# ---------------------------------------------------------------------------

@app.get("/health", tags=["Betrieb"])
def health(conn: Conn) -> dict[str, Any]:
    conn.execute("SELECT 1")
    return {"status": "ok"}


@app.post("/concepts", status_code=201, tags=["Konzepte"])
def create_concept(body: ConceptIn, conn: Conn, tenant: Tenant, actor: Actor) -> dict[str, Any]:
    cid = concepts.next_concept_id(conn, tenant)
    events, _ = concepts.create_concept_events(
        cid, actor=actor, subject_field=body.subject_field, note=body.note,
        risk_class=body.risk_class, owner=body.owner,
        terms=[t.model_dump() for t in body.terms],
        definitions=[d.model_dump() for d in body.definitions],
        reason=body.reason, valid_from=_aware(body.valid_from),
    )
    _commit(conn, tenant, events)
    return _passport(conn, tenant, cid)


@app.get("/concepts", tags=["Konzepte"])
def list_concepts(
    conn: Conn, tenant: Tenant,
    q: str | None = None,
    lang: str | None = None,
    status: str | None = None,
    limit: int = Query(50, ge=1, le=500),
    offset: int = Query(0, ge=0),
) -> dict[str, Any]:
    """Liste mit Suche über alle Benennungen; ``lang`` bestimmt die angezeigte Benennung."""
    where = ["c.tenant_id = %s"]
    params: list[Any] = [tenant]
    if status:
        where.append("c.status = %s")
        params.append(status)
    if q:
        where.append(
            "EXISTS (SELECT 1 FROM term t WHERE t.tenant_id = c.tenant_id AND t.concept_id = c.id"
            " AND lower(t.text) LIKE '%%' || lower(%s) || '%%')"
        )
        params.append(q)
    display_lang = concepts.normalize_lang(lang) if lang else None
    sql = f"""
        SELECT c.id, c.status, c.subject_field, c.risk_class, c.updated_at,
               (SELECT t.text FROM term t
                 WHERE t.tenant_id = c.tenant_id AND t.concept_id = c.id AND t.status = 'preferred'
                 ORDER BY (t.lang = %s) DESC, (split_part(t.lang, '-', 1) = split_part(%s, '-', 1)) DESC, t.lang
                 LIMIT 1) AS label,
               count(*) OVER () AS total
        FROM concept c
        WHERE {' AND '.join(where)}
        ORDER BY c.id
        LIMIT %s OFFSET %s
    """
    rows = conn.execute(sql, [display_lang or "", display_lang or ""] + params + [limit, offset]).fetchall()
    total = rows[0]["total"] if rows else 0
    return {
        "total": total,
        "items": [
            {k: (v.isoformat() if isinstance(v, datetime) else v) for k, v in r.items() if k != "total"}
            for r in rows
        ],
    }


@app.get("/concepts/{concept_id}", tags=["Konzepte"])
def get_concept(
    concept_id: str, conn: Conn, tenant: Tenant,
    valid_at: datetime | None = Query(None, description="Fachlich gültiger Stand zu diesem Zeitpunkt"),
    known_at: datetime | None = Query(None, description="Nur bis zu diesem Zeitpunkt erfasstes Wissen"),
) -> dict[str, Any]:
    """Konzeptpass. Mit ``valid_at``/``known_at`` als Zeitreise über das Ledger."""
    state = concepts.load_state(conn, tenant, concept_id, valid_at=_aware(valid_at), known_at=_aware(known_at))
    if not state["exists"]:
        raise NotFound(f"Konzept {concept_id} existierte zu diesem Zeitpunkt nicht")
    snap = concepts.snapshot(state)
    if valid_at or known_at:
        snap["as_of"] = {
            "valid_at": _aware(valid_at).isoformat() if valid_at else None,
            "known_at": _aware(known_at).isoformat() if known_at else None,
        }
    return snap


@app.get("/concepts/{concept_id}/history", tags=["Konzepte"])
def concept_history(concept_id: str, conn: Conn, tenant: Tenant) -> dict[str, Any]:
    events = ledger.load(conn, tenant, concepts.AGGREGATE, concept_id)
    if not events:
        raise NotFound(f"Konzept {concept_id} existiert nicht")
    return {"concept_id": concept_id, "events": [e.as_dict() for e in events]}


@app.post("/concepts/{concept_id}/terms", status_code=201, tags=["Konzepte"])
def add_term(concept_id: str, body: TermIn, conn: Conn, tenant: Tenant, actor: Actor) -> dict[str, Any]:
    state = concepts.load_state(conn, tenant, concept_id)
    ev = concepts.add_term_event(state, actor=actor, **body.model_dump())
    _commit(conn, tenant, [ev])
    return _passport(conn, tenant, concept_id)


@app.patch("/concepts/{concept_id}/terms/{term_id}", tags=["Konzepte"])
def patch_term(
    concept_id: str, term_id: str, body: TermPatch, conn: Conn, tenant: Tenant, actor: Actor
) -> dict[str, Any]:
    state = concepts.load_state(conn, tenant, concept_id)
    changes = body.model_dump(exclude_unset=True, exclude={"reason", "valid_from"})
    ev = concepts.update_term_event(
        state, term_id, changes, actor=actor, reason=body.reason, valid_from=_aware(body.valid_from)
    )
    _commit(conn, tenant, [ev])
    return _passport(conn, tenant, concept_id)


@app.delete("/concepts/{concept_id}/terms/{term_id}", tags=["Konzepte"])
def remove_term(
    concept_id: str, term_id: str, conn: Conn, tenant: Tenant, actor: Actor, reason: str | None = None
) -> dict[str, Any]:
    state = concepts.load_state(conn, tenant, concept_id)
    if not state["exists"]:
        raise NotFound(f"Konzept {concept_id} existiert nicht")
    if term_id not in state["terms"]:
        raise NotFound(f"Benennung {term_id} gibt es nicht")
    ev = ledger.Event(concepts.AGGREGATE, concept_id, "TermRemoved", {"term_id": term_id},
                      actor=actor, reason=reason)
    _commit(conn, tenant, [ev])
    return _passport(conn, tenant, concept_id)


@app.put("/concepts/{concept_id}/definitions/{lang}", tags=["Konzepte"])
def put_definition(
    concept_id: str, lang: str, body: DefinitionPut, conn: Conn, tenant: Tenant, actor: Actor
) -> dict[str, Any]:
    state = concepts.load_state(conn, tenant, concept_id)
    if not state["exists"]:
        raise NotFound(f"Konzept {concept_id} existiert nicht")
    text = body.text.strip()
    if not text:
        raise DomainError("Definition darf nicht leer sein")
    ev = ledger.Event(concepts.AGGREGATE, concept_id, "DefinitionSet",
                      {"lang": concepts.normalize_lang(lang), "text": text, "source": body.source},
                      actor=actor, reason=body.reason)
    _commit(conn, tenant, [ev])
    return _passport(conn, tenant, concept_id)


@app.post("/concepts/{concept_id}/status", tags=["Freigabe"])
def change_status(concept_id: str, body: StatusIn, conn: Conn, tenant: Tenant, actor: Actor) -> dict[str, Any]:
    state = concepts.load_state(conn, tenant, concept_id)
    ev = concepts.set_status_event(
        state, body.status, actor=actor, reason=body.reason, valid_from=_aware(body.valid_from)
    )
    _commit(conn, tenant, [ev])
    return _passport(conn, tenant, concept_id)


@app.post("/concepts/{concept_id}/relations", status_code=201, tags=["Konzepte"])
def add_relation(concept_id: str, body: RelationIn, conn: Conn, tenant: Tenant, actor: Actor) -> dict[str, Any]:
    src = concepts.load_state(conn, tenant, concept_id)
    tgt = concepts.load_state(conn, tenant, body.target_id)
    events = concepts.relation_events(src, tgt, body.type, actor=actor, reason=body.reason)
    _commit(conn, tenant, events)
    return _passport(conn, tenant, concept_id)


@app.get("/lookup", tags=["Terminologie"])
def lookup(
    conn: Conn, tenant: Tenant,
    text: str = Query(..., min_length=1, description="Benennung in beliebiger Sprache"),
    target_lang: str | None = Query(None, description="Sprache, in der die freigegebene Benennung gebraucht wird"),
) -> dict[str, Any]:
    """Findet Konzepte zu einer Benennung und nennt die bevorzugte Benennung in der Zielsprache.

    Grundlage für das MCP-Werkzeug ``lookup_concept`` und die Antwortprüfung.
    """
    tl = concepts.normalize_lang(target_lang) if target_lang else None
    rows = conn.execute(
        """
        SELECT t.concept_id, t.lang, t.text, t.status, c.status AS concept_status,
               similarity(lower(t.text), lower(%s)) AS score
        FROM term t JOIN concept c ON c.tenant_id = t.tenant_id AND c.id = t.concept_id
        WHERE t.tenant_id = %s AND c.status <> 'retired'
          AND (lower(t.text) = lower(%s) OR lower(t.text) %% lower(%s))
        ORDER BY (lower(t.text) = lower(%s)) DESC, score DESC
        LIMIT 20
        """,
        (text, tenant, text, text, text),
    ).fetchall()
    results: dict[str, dict[str, Any]] = {}
    for r in rows:
        cid = r["concept_id"]
        if cid in results:
            continue
        exact = r["text"].lower() == text.lower()
        entry: dict[str, Any] = {
            "concept_id": cid,
            "concept_status": r["concept_status"],
            "match": {"text": r["text"], "lang": r["lang"], "status": r["status"], "exact": exact,
                      "score": round(float(r["score"]), 3)},
            "warning": None,
        }
        if r["status"] in ("forbidden", "deprecated"):
            entry["warning"] = f"{r['text']!r} ist {'verboten' if r['status'] == 'forbidden' else 'veraltet'}"
        if tl:
            pref = conn.execute(
                """
                SELECT text, lang FROM term
                WHERE tenant_id = %s AND concept_id = %s AND status = 'preferred'
                  AND (lang = %s OR split_part(lang, '-', 1) = split_part(%s, '-', 1))
                ORDER BY (lang = %s) DESC LIMIT 1
                """,
                (tenant, cid, tl, tl, tl),
            ).fetchone()
            entry["preferred"] = dict(pref) if pref else None
        results[cid] = entry
    return {"query": text, "target_lang": tl, "results": list(results.values())}


@app.post("/import", tags=["Import"])
async def import_termbase(
    conn: Conn, tenant: Tenant, actor: Actor,
    file: UploadFile = File(...),
    status: Literal["draft", "approved"] = "draft",
) -> dict[str, Any]:
    """Importiert TBX, Excel (.xlsx) oder CSV. Neue Konzepte starten als Entwurf."""
    data = await file.read(MAX_UPLOAD + 1)
    if len(data) > MAX_UPLOAD:
        raise HTTPException(413, "Datei größer als 25 MB")
    name = (file.filename or "upload").lower()
    if name.endswith((".tbx", ".xml")):
        drafts = parse_tbx(data)
    elif name.endswith(".xlsx"):
        drafts = parse_xlsx(data)
    elif name.endswith((".csv", ".tsv", ".txt")):
        drafts = parse_csv(data)
    else:
        raise HTTPException(415, "Unterstützt: .tbx, .xml, .xlsx, .csv")
    try:
        result = run_import(conn, tenant, drafts, actor=actor, source_name=file.filename or "Upload",
                            status=status)
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    return result.as_dict()


@app.get("/ledger/head", tags=["Ledger"])
def ledger_head(conn: Conn, tenant: Tenant) -> dict[str, Any]:
    return {"head": ledger.head(conn, tenant)}


@app.get("/ledger/verify", tags=["Ledger"])
def ledger_verify(conn: Conn, tenant: Tenant) -> dict[str, Any]:
    return ledger.verify_chain(conn, tenant)


@app.post("/admin/rebuild", tags=["Ledger"])
def rebuild(conn: Conn, tenant: Tenant) -> dict[str, Any]:
    n = projections.rebuild_all(conn, tenant)
    conn.commit()
    return {"rebuilt_concepts": n}
