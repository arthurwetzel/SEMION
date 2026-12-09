import io
from pathlib import Path

import pytest
from openpyxl import Workbook

from semion.concepts import DomainError
from semion.importers.table import parse_csv, parse_rows
from semion.importers.tbx import parse_tbx

FIX = Path(__file__).parent / "fixtures"


def H(tenant):
    return {"X-Semion-Tenant": tenant, "X-Semion-User": "import-test"}


def test_parse_tbx_basic():
    drafts = parse_tbx((FIX / "sample.tbx").read_bytes())
    assert len(drafts) == 2
    d = drafts[0]
    assert d.external_id == "c1"
    assert d.subject_field == "Druckgeräte"
    by = {(t["lang"], t["text"]): t for t in d.terms}
    assert by[("de", "Sicherheitsventil")]["status"] == "preferred"
    assert by[("de", "Sicherheitsventil")]["part_of_speech"] == "noun"
    assert by[("de", "Überdruckventil")]["status"] == "deprecated"
    assert by[("it", "valvola di sicurezza")]["status"] is None
    assert d.definitions[0]["lang"] == "de"
    assert drafts[1].terms[1]["text"] == "intervalle de maintenance"


def test_parse_tbx_v3_namespaced():
    drafts = parse_tbx((FIX / "sample_v3.tbx").read_bytes())
    assert drafts[0].external_id == "k1"
    assert {t["text"] for t in drafts[0].terms} == {"pressure vessel", "recipiente a presión"}


def test_tbx_rejects_entity_expansion():
    evil = b"""<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;&a;">]>
    <martif><text><body><termEntry><langSet xml:lang="de"><tig><term>&b;</term></tig></langSet></termEntry></body></text></martif>"""
    with pytest.raises(Exception):
        parse_tbx(evil)


def test_parse_rows_columns():
    drafts = parse_rows([
        ["ID", "Sachgebiet", "de", "de:verboten", "en", "definition:de"],
        ["A1", "Service", "Wartungsintervall; Wartungszyklus", "Wartungsperiode", "maintenance interval", "Zeit zwischen zwei Wartungen"],
        [None, None, None, None, None, None],
    ])
    assert len(drafts) == 1
    d = drafts[0]
    assert d.external_id == "A1"
    assert [(t["text"], t["status"]) for t in d.terms if t["lang"] == "de"] == [
        ("Wartungsintervall", "preferred"), ("Wartungszyklus", "admitted"), ("Wartungsperiode", "forbidden")
    ]
    assert d.definitions == [{"lang": "de", "text": "Zeit zwischen zwei Wartungen"}]


def test_parse_rows_unknown_column():
    with pytest.raises(DomainError):
        parse_rows([["de", "Farbe"], ["x", "y"]])


def test_parse_csv_semicolon():
    data = "id;de;en\nB1;Druckbehälter;pressure vessel\n".encode("utf-8-sig")
    drafts = parse_csv(data)
    assert drafts[0].terms[1]["text"] == "pressure vessel"


def test_import_tbx_via_api_is_idempotent(client, tenant):
    data = (FIX / "sample.tbx").read_bytes()
    r = client.post("/import", headers=H(tenant), files={"file": ("demo.tbx", data, "application/xml")})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["created"] == 2
    assert any("ohne Status" in w for w in body["warnings"])
    cid = body["concept_ids"][0]
    c = client.get(f"/concepts/{cid}", headers=H(tenant)).json()
    assert c["external_id"] == "c1"
    assert c["terms"]["it"][0]["status"] == "preferred"
    hist = client.get(f"/concepts/{cid}/history", headers=H(tenant)).json()["events"]
    assert hist[0]["reason"] == "Import aus demo.tbx"

    again = client.post("/import", headers=H(tenant), files={"file": ("demo.tbx", data, "application/xml")}).json()
    assert again["created"] == 0
    assert again["skipped"] == 2


def test_import_xlsx_via_api(client, tenant):
    wb = Workbook()
    ws = wb.active
    ws.append(["id", "de", "en", "fr", "de:forbidden"])
    ws.append(["X1", "Sicherheitsventil", "safety valve", "soupape de sécurité", "Überdruckventil"])
    ws.append(["X2", "Druckbehälter", "pressure vessel", None, None])
    ws.append(["X3", None, None, None, None])  # leere Benennungen
    buf = io.BytesIO()
    wb.save(buf)
    r = client.post("/import", headers=H(tenant), params={"status": "approved"},
                    files={"file": ("glossar.xlsx", buf.getvalue(),
                                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")})
    body = r.json()
    assert body["created"] == 2
    assert body["errors"] == ["X3: keine Benennungen"]
    items = client.get("/concepts", headers=H(tenant), params={"status": "approved"}).json()
    assert items["total"] == 2


def test_import_rejects_unknown_format(client, tenant):
    r = client.post("/import", headers=H(tenant), files={"file": ("x.pdf", b"%PDF", "application/pdf")})
    assert r.status_code == 415
