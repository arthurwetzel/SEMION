import pytest

from semion.concepts import DomainError, normalize_lang


@pytest.mark.parametrize("raw,expected", [
    ("de", "de"), ("DE-de", "de-DE"), ("pt_br", "pt-BR"), ("zh-hant-tw", "zh-Hant-TW"),
    ("es-419", "es-419"), ("ar", "ar"),
])
def test_normalize_lang(raw, expected):
    assert normalize_lang(raw) == expected


@pytest.mark.parametrize("raw", ["", "deutsch", "d", "de--DE", "12"])
def test_normalize_lang_rejects(raw):
    with pytest.raises(DomainError):
        normalize_lang(raw)


def H(tenant, user="kurator"):
    return {"X-Semion-Tenant": tenant, "X-Semion-User": user}


def test_concept_lifecycle_via_api(client, tenant):
    r = client.post("/concepts", headers=H(tenant), json={
        "subject_field": "Druckgeräte",
        "risk_class": "kritisch",
        "terms": [
            {"lang": "de-DE", "text": "Sicherheitsventil", "status": "preferred"},
            {"lang": "de-DE", "text": "Überdruckventil", "status": "forbidden"},
            {"lang": "en", "text": "safety valve", "status": "preferred"},
            {"lang": "ar", "text": "صمام الأمان", "status": "preferred"},
        ],
        "definitions": [{"lang": "de", "text": "Ventil, das bei Überdruck öffnet."}],
    })
    assert r.status_code == 201, r.text
    c = r.json()
    cid = c["id"]
    assert cid.startswith("SEM-")
    assert c["status"] == "draft"
    assert [t["text"] for t in c["terms"]["de-DE"]] == ["Sicherheitsventil", "Überdruckventil"]
    assert c["terms"]["ar"][0]["text"] == "صمام الأمان"

    # Zweite bevorzugte Benennung in derselben Sprache wird abgelehnt
    r = client.post(f"/concepts/{cid}/terms", headers=H(tenant),
                    json={"lang": "en", "text": "relief valve", "status": "preferred"})
    assert r.status_code == 409

    r = client.post(f"/concepts/{cid}/terms", headers=H(tenant),
                    json={"lang": "it", "text": "valvola di sicurezza", "status": "preferred"})
    assert r.status_code == 201

    r = client.post(f"/concepts/{cid}/status", headers=H(tenant, "council"),
                    json={"status": "approved", "reason": "Language Council 9.12."})
    assert r.status_code == 200
    assert r.json()["status"] == "approved"

    hist = client.get(f"/concepts/{cid}/history", headers=H(tenant)).json()["events"]
    assert hist[-1]["event_type"] == "ConceptStatusChanged"
    assert hist[-1]["actor"] == "council"
    assert hist[-1]["reason"] == "Language Council 9.12."

    assert client.get("/ledger/verify", headers=H(tenant)).json()["ok"] is True


def test_approval_needs_preferred_term(client, tenant):
    r = client.post("/concepts", headers=H(tenant), json={
        "terms": [{"lang": "de", "text": "Druckentlastung", "status": "admitted"}],
    })
    cid = r.json()["id"]
    r = client.post(f"/concepts/{cid}/status", headers=H(tenant), json={"status": "approved"})
    assert r.status_code == 422


def test_lookup_finds_forbidden_and_preferred(client, tenant):
    client.post("/concepts", headers=H(tenant), json={"terms": [
        {"lang": "de", "text": "Sicherheitsventil", "status": "preferred"},
        {"lang": "de", "text": "Überdruckventil", "status": "forbidden"},
        {"lang": "it", "text": "valvola di sicurezza", "status": "preferred"},
    ]})
    r = client.get("/lookup", headers=H(tenant), params={"text": "überdruckventil", "target_lang": "it-IT"})
    assert r.status_code == 200
    res = r.json()["results"][0]
    assert res["match"]["status"] == "forbidden"
    assert res["warning"]
    assert res["preferred"]["text"] == "valvola di sicurezza"

    # Unscharfe Suche (Tippfehler)
    r = client.get("/lookup", headers=H(tenant), params={"text": "Sicherheitsventill"})
    assert r.json()["results"][0]["match"]["text"] == "Sicherheitsventil"


def test_list_and_search(client, tenant):
    for de, en in [("Wartungsintervall", "maintenance interval"), ("Druckbehälter", "pressure vessel")]:
        client.post("/concepts", headers=H(tenant), json={"terms": [
            {"lang": "de", "text": de, "status": "preferred"},
            {"lang": "en", "text": en, "status": "preferred"},
        ]})
    r = client.get("/concepts", headers=H(tenant), params={"q": "vessel", "lang": "de"})
    body = r.json()
    assert body["total"] == 1
    assert body["items"][0]["label"] == "Druckbehälter"
    assert client.get("/concepts", headers=H(tenant)).json()["total"] == 2


def test_tenants_are_isolated(client, tenant):
    client.post("/concepts", headers=H(tenant), json={"terms": [{"lang": "de", "text": "Ventil", "status": "preferred"}]})
    other = tenant + "x"
    assert client.get("/concepts", headers=H(other)).json()["total"] == 0
    assert client.get("/concepts/SEM-000001", headers=H(other)).status_code == 404


def test_relations_are_bidirectional(client, tenant):
    a = client.post("/concepts", headers=H(tenant), json={"terms": [{"lang": "de", "text": "Ventil", "status": "preferred"}]}).json()["id"]
    b = client.post("/concepts", headers=H(tenant), json={"terms": [{"lang": "de", "text": "Sicherheitsventil", "status": "preferred"}]}).json()["id"]
    r = client.post(f"/concepts/{b}/relations", headers=H(tenant), json={"type": "broader", "target_id": a})
    assert r.status_code == 201
    assert {"type": "broader", "target_id": a} in r.json()["relations"]
    assert {"type": "narrower", "target_id": b} in client.get(f"/concepts/{a}", headers=H(tenant)).json()["relations"]


def test_time_travel_via_api(client, tenant):
    c = client.post("/concepts", headers=H(tenant), json={
        "valid_from": "2025-01-01T00:00:00Z",
        "terms": [{"lang": "fr-FR", "text": "soupape de sûreté", "status": "preferred"}],
    }).json()
    term_id = c["terms"]["fr-FR"][0]["id"]
    client.patch(f"/concepts/{c['id']}/terms/{term_id}", headers=H(tenant),
                 json={"text": "soupape de sécurité", "valid_from": "2025-03-01T00:00:00Z"})
    old = client.get(f"/concepts/{c['id']}", headers=H(tenant), params={"valid_at": "2025-02-15T00:00:00Z"}).json()
    new = client.get(f"/concepts/{c['id']}", headers=H(tenant)).json()
    assert old["terms"]["fr-FR"][0]["text"] == "soupape de sûreté"
    assert old["as_of"]["valid_at"].startswith("2025-02-15")
    assert new["terms"]["fr-FR"][0]["text"] == "soupape de sécurité"
    r = client.get(f"/concepts/{c['id']}", headers=H(tenant), params={"valid_at": "2024-06-01T00:00:00Z"})
    assert r.status_code == 404
