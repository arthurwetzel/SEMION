"""Importe für Termbanken (TBX, Excel, CSV).

Jeder Parser liefert neutrale Konzeptentwürfe; ``run_import`` bucht sie als
Ereignisse ins Ledger. Ein Konzept, dessen externe ID schon existiert, wird
übersprungen und als Warnung gemeldet.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

import psycopg

from .. import concepts, projections
from ..concepts import DomainError


@dataclass
class ConceptDraft:
    external_id: str | None = None
    subject_field: str | None = None
    note: str | None = None
    terms: list[dict[str, Any]] = field(default_factory=list)
    definitions: list[dict[str, Any]] = field(default_factory=list)


@dataclass
class ImportResult:
    created: list[str] = field(default_factory=list)
    skipped: int = 0
    warnings: list[str] = field(default_factory=list)
    errors: list[str] = field(default_factory=list)

    def as_dict(self) -> dict[str, Any]:
        return {
            "created": len(self.created),
            "concept_ids": self.created,
            "skipped": self.skipped,
            "warnings": self.warnings,
            "errors": self.errors,
        }


def ensure_preferred(draft: ConceptDraft) -> list[str]:
    """Hat eine Sprache keinen Status, wird die erste Benennung bevorzugt."""
    warnings = []
    langs = {t["lang"] for t in draft.terms}
    for lang in sorted(langs):
        terms = [t for t in draft.terms if t["lang"] == lang]
        if any(t.get("status") == "preferred" for t in terms):
            continue
        unset = [t for t in terms if not t.get("status")]
        if unset:
            unset[0]["status"] = "preferred"
            warnings.append(
                f"{draft.external_id or '?'}: {unset[0]['text']!r} ({lang}) ohne Status, als bevorzugt übernommen"
            )
    for t in draft.terms:
        t.setdefault("status", "admitted")
        if t["status"] is None:
            t["status"] = "admitted"
    return warnings


def run_import(
    conn: psycopg.Connection,
    tenant_id: str,
    drafts: list[ConceptDraft],
    *,
    actor: str,
    source_name: str,
    status: str = "draft",
) -> ImportResult:
    """Bucht alle Entwürfe in einer Transaktion. Fehlerhafte Einträge werden gemeldet, nicht gebucht."""
    result = ImportResult()
    existing = {
        r["external_id"]
        for r in conn.execute(
            "SELECT external_id FROM concept WHERE tenant_id = %s AND external_id IS NOT NULL",
            (tenant_id,),
        ).fetchall()
    }
    events = []
    reason = f"Import aus {source_name}"
    for i, d in enumerate(drafts, start=1):
        label = d.external_id or f"Eintrag {i}"
        if d.external_id and d.external_id in existing:
            result.skipped += 1
            result.warnings.append(f"{label}: existiert schon, übersprungen")
            continue
        if not d.terms:
            result.errors.append(f"{label}: keine Benennungen")
            continue
        try:
            result.warnings.extend(ensure_preferred(d))
            cid = concepts.next_concept_id(conn, tenant_id)
            evs, warns = concepts.create_concept_events(
                cid, actor=actor, subject_field=d.subject_field, note=d.note,
                external_id=d.external_id, status=status, terms=d.terms,
                definitions=d.definitions, reason=reason, lenient=True,
            )
        except DomainError as e:
            result.errors.append(f"{label}: {e}")
            continue
        if d.external_id:
            existing.add(d.external_id)
        result.warnings.extend(warns)
        events.extend(evs)
        result.created.append(cid)
    if events:
        projections.commit_events(conn, tenant_id, events)
    return result
