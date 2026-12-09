"""TBX-Import (ISO 30042): TBX 2008/TBX-Basic (termEntry/langSet/tig) und TBX 2019 (conceptEntry/langSec/termSec).

XML wird mit defusedxml gelesen, damit Entity-Angriffe aus fremden Dateien ins Leere laufen.
"""

from __future__ import annotations

from typing import Any
from xml.etree.ElementTree import Element

from defusedxml import ElementTree as SafeET

from . import ConceptDraft

XML_LANG = "{http://www.w3.org/XML/1998/namespace}lang"

STATUS_MAP = {
    "preferredterm-admn-sts": "preferred",
    "preferred": "preferred",
    "admittedterm-admn-sts": "admitted",
    "admitted": "admitted",
    "deprecatedterm-admn-sts": "deprecated",
    "deprecated": "deprecated",
    "supersededterm-admn-sts": "deprecated",
    "superseded": "deprecated",
    "legalterm-admn-sts": "preferred",
    "regulatedterm-admn-sts": "preferred",
    "standardizedterm-admn-sts": "preferred",
    # häufige Freitexte aus MultiTerm, Quickterm u. a.
    "forbidden": "forbidden",
    "do not use": "forbidden",
    "not recommended": "forbidden",
    "notrecommended": "forbidden",
    "verboten": "forbidden",
    "nicht verwenden": "forbidden",
    "bevorzugt": "preferred",
    "erlaubt": "admitted",
    "veraltet": "deprecated",
}

STATUS_TYPES = {"administrativestatus", "normativeauthorization", "usage", "status", "usagestatus"}


def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def _children(el: Element, *names: str) -> list[Element]:
    wanted = set(names)
    return [c for c in el if _local(c.tag) in wanted]


def _text(el: Element) -> str:
    return "".join(el.itertext()).strip()


def _typed(el: Element, kinds: tuple[str, ...], type_name: str) -> list[Element]:
    """Findet descrip/termNote/admin mit type=... auch innerhalb von descripGrp/adminGrp."""
    out = []
    for c in el:
        name = _local(c.tag)
        if name in ("descripGrp", "adminGrp", "termNoteGrp"):
            out.extend(_typed(c, kinds, type_name))
        elif name in kinds and (c.get("type") or "").lower() == type_name.lower():
            out.append(c)
    return out


def _first(el: Element, kinds: tuple[str, ...], type_name: str) -> str | None:
    found = _typed(el, kinds, type_name)
    return _text(found[0]) if found else None


def _status(el: Element) -> str | None:
    for c in el.iter():
        name = _local(c.tag)
        if name in ("termNote", "descrip", "admin") and (c.get("type") or "").lower() in STATUS_TYPES:
            v = _text(c).lower()
            if v in STATUS_MAP:
                return STATUS_MAP[v]
    return None


def _term_entry(entry: Element) -> ConceptDraft:
    d = ConceptDraft(
        external_id=entry.get("id"),
        subject_field=_first(entry, ("descrip",), "subjectField"),
        note=next((_text(n) for n in _children(entry, "note")), None)
        or _first(entry, ("descrip",), "note"),
    )
    for ls in _children(entry, "langSet", "langSec"):
        lang = ls.get(XML_LANG) or ls.get("lang")
        if not lang:
            continue
        definition = _first(ls, ("descrip",), "definition")
        if definition:
            d.definitions.append({
                "lang": lang, "text": definition,
                "source": _first(ls, ("admin", "descrip"), "source"),
            })
        term_groups = _children(ls, "tig", "ntig", "termSec")
        for tg in term_groups:
            term_el = next((c for c in tg.iter() if _local(c.tag) == "term"), None)
            if term_el is None:
                continue
            text = _text(term_el)
            if not text:
                continue
            t: dict[str, Any] = {
                "lang": lang,
                "text": text,
                "status": _status(tg),
                "part_of_speech": _first_in_tree(tg, "partOfSpeech"),
                "context": _first_in_tree(tg, "context"),
                "source": _first_in_tree(tg, "source"),
            }
            d.terms.append(t)
    return d


def _first_in_tree(el: Element, type_name: str) -> str | None:
    for c in el.iter():
        if _local(c.tag) in ("termNote", "descrip", "admin") and (c.get("type") or "").lower() == type_name.lower():
            v = _text(c)
            if v:
                return v
    return None


def parse_tbx(data: bytes) -> list[ConceptDraft]:
    root = SafeET.fromstring(data)
    entries = [e for e in root.iter() if _local(e.tag) in ("termEntry", "conceptEntry")]
    return [_term_entry(e) for e in entries]
