"""Legt Demodaten über die REST-API an (für Oberfläche, Screenshots und Vorführung).

    python scripts/seed_demo.py [http://localhost:8000]

Nutzt nur die öffentliche API; Ledger und Projektionen entstehen wie im Echtbetrieb.
"""

from __future__ import annotations

import json
import sys
import urllib.request

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8000").rstrip("/")


def call(method: str, path: str, body: dict | None = None, user: str = "import") -> dict:
    req = urllib.request.Request(
        BASE + path,
        method=method,
        data=json.dumps(body).encode() if body is not None else None,
        headers={"Content-Type": "application/json", "X-Semion-User": user},
    )
    with urllib.request.urlopen(req) as r:
        return json.loads(r.read() or b"{}")


T = lambda lang, text, status="preferred": {"lang": lang, "text": text, "status": status}  # noqa: E731
D = lambda lang, text, source=None: {"lang": lang, "text": text, "source": source}  # noqa: E731

CONCEPTS = [
    # (Sachgebiet, Risiko, Benennungen, Definitionen, freigeben)
    ("Vertragsrecht", "kritisch",
     [T("de", "Kündigungsfrist"), T("en", "notice period"), T("fr", "délai de préavis"),
      T("it", "termine di preavviso"), T("pl", "okres wypowiedzenia"),
      T("en", "cancellation deadline", "forbidden")],
     [D("de", "Zeitraum zwischen Zugang der Kündigung und Ende des Vertragsverhältnisses.",
        "Rahmenvertrag_2024.pdf, Seite 12"),
      D("en", "Period between receipt of the notice of termination and the end of the contract.",
        "Master Agreement, clause 14.2")], True),
    ("Vertragsrecht", "kritisch",
     [T("de", "Rahmenvertrag"), T("en", "master agreement"), T("fr", "contrat-cadre"),
      T("it", "contratto quadro"), T("en", "framework contract", "admitted")],
     [D("de", "Vertrag, der die Bedingungen für künftige Einzelaufträge festlegt.", "Rahmenvertrag_2024.pdf")], True),
    ("Druckgeräte", "kritisch",
     [T("de", "Sicherheitsventil"), T("de", "Überdruckventil", "forbidden"), T("en", "safety valve"),
      T("fr", "soupape de sûreté"), T("ja", "安全弁"), T("ar", "صمام الأمان")],
     [D("de", "Armatur, die bei Überschreiten des zulässigen Drucks selbsttätig öffnet.",
        "Betriebsanleitung DGR-7, Kap. 4.1"),
      D("en", "Valve that opens automatically when the permissible pressure is exceeded.",
        "Operating manual DGR-7, ch. 4.1")], True),
    ("Druckgeräte", "sensibel",
     [T("de", "zulässiger Betriebsdruck"), T("en", "maximum allowable pressure"),
      T("en", "max pressure", "deprecated"), T("fr", "pression maximale admissible")],
     [D("de", "Vom Hersteller angegebener höchster Druck, für den das Gerät ausgelegt ist.",
        "Druckgeräterichtlinie 2014/68/EU, Art. 2")], True),
    ("Medizintechnik", "kritisch",
     [T("de", "Gebrauchsanweisung"), T("en", "instructions for use"), T("en", "IFU", "admitted"),
      T("fr", "notice d'utilisation"), T("it", "istruzioni per l'uso"), T("de", "Bedienungsanleitung", "deprecated")],
     [D("de", "Vom Hersteller bereitgestellte Informationen zur sicheren Anwendung eines Medizinprodukts.",
        "MDR (EU) 2017/745, Art. 2 Nr. 14")], True),
    ("Medizintechnik", "kritisch",
     [T("de", "schwerwiegendes Vorkommnis"), T("en", "serious incident"), T("fr", "incident grave"),
      T("pl", "poważny incydent")],
     [D("de", "Vorkommnis, das direkt oder indirekt zum Tod oder zu einer schwerwiegenden Verschlechterung des Gesundheitszustands geführt hat oder hätte führen können.",
        "MDR (EU) 2017/745, Art. 2 Nr. 65")], True),
    ("Qualitätsmanagement", "standard",
     [T("de", "Korrekturmaßnahme"), T("en", "corrective action"), T("fr", "action corrective"),
      T("en", "CAPA", "admitted")],
     [D("de", "Maßnahme zur Beseitigung der Ursache eines erkannten Fehlers.", "ISO 9001:2015, 10.2")], True),
    ("Qualitätsmanagement", "standard",
     [T("de", "Lieferantenaudit"), T("en", "supplier audit"), T("fr", "audit fournisseur")], [], True),
    ("Versicherung", "sensibel",
     [T("de", "Selbstbeteiligung"), T("en", "deductible"), T("en", "excess", "admitted"),
      T("pl", "udział własny"), T("de", "Eigenanteil", "forbidden")],
     [D("de", "Betrag, den die versicherte Person im Schadenfall selbst trägt.", "AVB Sach 2025, § 7")], True),
    # Entwürfe für die Kurator-Inbox (Import und KI-Vorschläge)
    ("Versicherung", "sensibel",
     [T("de", "Obliegenheit"), T("en", "obligation", "admitted"), T("pl", "powinność")],
     [D("de", "Verhaltenspflicht der versicherten Person, deren Verletzung den Versicherungsschutz gefährdet.",
        "AVB Sach 2025, § 11")], False),
    ("Druckgeräte", "sensibel",
     [T("de", "Druckprüfung"), T("en", "pressure test"), T("fr", "épreuve de pression")], [], False),
    ("Medizintechnik", "kritisch",
     [T("de", "Konformitätsbewertung"), T("en", "conformity assessment"),
      T("it", "valutazione della conformità")], [], False),
    ("Logistik", "standard",
     [T("de", "Lieferzeit"), T("en", "lead time"), T("en", "delivery time", "admitted"), T("ja", "リードタイム")],
     [], False),
    ("Personal", "standard",
     [T("de", "Probezeit"), T("en", "probationary period"), T("fr", "période d'essai")], [], False),
]


def main() -> None:
    created = []
    for i, (field, risk, terms, defs, approve) in enumerate(CONCEPTS):
        actor = "ki-vorschlag" if (not approve and i % 2) else "import"
        c = call("POST", "/concepts", {
            "subject_field": field, "risk_class": risk, "terms": terms, "definitions": defs,
            "reason": "Demodaten" if approve else "Vorschlag aus Dokumentanalyse",
        }, user=actor)
        if approve:
            call("POST", f"/concepts/{c['id']}/status",
                 {"status": "approved", "reason": "Fachlich geprüft"}, user="a.wetzel")
        created.append(c["id"])
    # Relationen
    call("POST", f"/concepts/{created[0]}/relations", {"type": "partOf", "target_id": created[1]})
    call("POST", f"/concepts/{created[3]}/relations", {"type": "related", "target_id": created[2]})
    call("POST", f"/concepts/{created[6]}/relations", {"type": "related", "target_id": created[5]})
    print(f"{len(created)} Konzepte angelegt: {created[0]} … {created[-1]}")


if __name__ == "__main__":
    main()
