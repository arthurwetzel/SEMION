"""Import aus Excel (.xlsx) und CSV.

Erste Zeile = Spaltenköpfe. Unterstützte Spalten (Groß-/Kleinschreibung egal):

- ``id`` / ``concept_id`` / ``ID``: externe ID der Quelle
- ``subject`` / ``subject_field`` / ``Sachgebiet``
- ``note`` / ``Notiz`` / ``Anmerkung``
- ``<sprache>`` (z. B. ``de``, ``en-GB``): bevorzugte Benennung; mehrere mit ``;`` getrennt,
  dann ist die erste bevorzugt und die weiteren erlaubt
- ``<sprache>:admitted`` / ``:erlaubt``, ``<sprache>:deprecated`` / ``:veraltet``,
  ``<sprache>:forbidden`` / ``:verboten``: weitere Benennungen mit diesem Status
- ``definition:<sprache>`` oder ``<sprache>:definition``
"""

from __future__ import annotations

import csv
import io
from typing import Any, Iterable

from ..concepts import DomainError, normalize_lang
from . import ConceptDraft

ID_COLS = {"id", "concept_id", "konzept_id", "konzept-id", "concept id", "entry_id"}
SUBJECT_COLS = {"subject", "subject_field", "subjectfield", "sachgebiet", "fachgebiet"}
NOTE_COLS = {"note", "notiz", "anmerkung", "kommentar", "comment"}
STATUS_SUFFIX = {
    "preferred": "preferred", "bevorzugt": "preferred",
    "admitted": "admitted", "erlaubt": "admitted", "zulässig": "admitted",
    "deprecated": "deprecated", "veraltet": "deprecated",
    "forbidden": "forbidden", "verboten": "forbidden",
}
DEFINITION_WORDS = {"definition", "def"}


def _column_role(header: str) -> tuple[str, Any] | None:
    h = (header or "").strip()
    low = h.lower()
    if not h:
        return None
    if low in ID_COLS:
        return ("id", None)
    if low in SUBJECT_COLS:
        return ("subject", None)
    if low in NOTE_COLS:
        return ("note", None)
    if ":" in h:
        a, b = (x.strip() for x in h.split(":", 1))
        if a.lower() in DEFINITION_WORDS:
            return ("definition", normalize_lang(b))
        if b.lower() in DEFINITION_WORDS:
            return ("definition", normalize_lang(a))
        if b.lower() in STATUS_SUFFIX:
            return ("term", (normalize_lang(a), STATUS_SUFFIX[b.lower()]))
        raise DomainError(f"Unbekannte Spalte {header!r}")
    try:
        return ("term", (normalize_lang(h), None))
    except DomainError:
        raise DomainError(f"Unbekannte Spalte {header!r} (weder Feld noch Sprachtag)") from None


def _split(cell: Any) -> list[str]:
    if cell is None:
        return []
    return [p.strip() for p in str(cell).split(";") if p.strip()]


def parse_rows(rows: Iterable[list[Any]]) -> list[ConceptDraft]:
    it = iter(rows)
    try:
        header = next(it)
    except StopIteration:
        return []
    roles = [_column_role(str(h) if h is not None else "") for h in header]
    if not any(r and r[0] == "term" for r in roles):
        raise DomainError("Keine Sprachspalte gefunden (z. B. de, en, fr)")
    drafts: list[ConceptDraft] = []
    for row in it:
        if row is None or all(c is None or str(c).strip() == "" for c in row):
            continue
        d = ConceptDraft()
        for role, cell in zip(roles, row):
            if role is None or cell is None or str(cell).strip() == "":
                continue
            kind, arg = role
            value = str(cell).strip()
            if kind == "id":
                d.external_id = value
            elif kind == "subject":
                d.subject_field = value
            elif kind == "note":
                d.note = value
            elif kind == "definition":
                d.definitions.append({"lang": arg, "text": value})
            elif kind == "term":
                lang, status = arg
                for i, text in enumerate(_split(cell)):
                    st = status or ("preferred" if i == 0 else "admitted")
                    d.terms.append({"lang": lang, "text": text, "status": st})
        drafts.append(d)
    return drafts


def parse_xlsx(data: bytes) -> list[ConceptDraft]:
    from openpyxl import load_workbook

    wb = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    ws = wb.worksheets[0]
    return parse_rows(list(r) for r in ws.iter_rows(values_only=True))


def parse_csv(data: bytes) -> list[ConceptDraft]:
    text = data.decode("utf-8-sig")
    try:
        dialect = csv.Sniffer().sniff(text[:4096], delimiters=",;\t")
    except csv.Error:
        dialect = csv.excel
    return parse_rows(list(r) for r in csv.reader(io.StringIO(text), dialect))
