# Semion

Semion ist ein multilinguales Knowledge-Management-System: das „Hirn“ eines Unternehmens, das Bedeutung statt Wörter speichert. Jeder Sachverhalt ist ein sprachneutrales **Konzept** mit freigegebenen Benennungen in allen Sprachen. Darauf setzen Antworten mit Quellen, Antwortprüfung und Schnittstellen für KI-Assistenten (MCP) auf.

Stand: **MVP Woche 1** – Bedeutungs-Ledger, Konzeptmodell, Import, REST-API.

## Grundsätze

- **Sprachagnostisch.** Es gibt keine Quellsprache. Sprache (BCP 47, z. B. `de-CH`, `pt-BR`, `ar`) ist ein Attribut jeder Benennung.
- **Bedeutungs-Ledger.** Geschrieben wird ausschließlich als Ereignis in die Tabelle `ledger_event` (append-only, per Trigger geschützt, Hash-Kette je Mandant). Alle anderen Tabellen sind Projektionen und lassen sich neu aufbauen.
- **Zweizeitig.** Jedes Ereignis hat `valid_from` (fachlich gültig ab) und `recorded_at` (erfasst am). Damit beantwortet Semion: „Welche Benennung galt am 1. März 2025 in Frankreich – nach damaligem Wissensstand?“
- **Mensch entscheidet.** Importe und KI-Vorschläge landen als Entwurf; freigegeben wird durch Menschen, mit Begründung im Ledger.

## Schnell starten

```bash
docker compose up --build
# API:  http://localhost:8000/docs

python scripts/seed_demo.py          # optional: Demodaten in sieben Sprachen

cd frontend && npm install && npm run dev
# Oberfläche: http://localhost:5173
```

Beispiel:

```bash
curl -X POST localhost:8000/concepts -H 'Content-Type: application/json' -H 'X-Semion-User: arthur' -d '{
  "subject_field": "Druckgeräte",
  "terms": [
    {"lang": "de", "text": "Sicherheitsventil", "status": "preferred"},
    {"lang": "de", "text": "Überdruckventil", "status": "forbidden"},
    {"lang": "en", "text": "safety valve", "status": "preferred"}
  ]
}'

curl 'localhost:8000/lookup?text=Überdruckventil&target_lang=en'
curl 'localhost:8000/concepts/SEM-000001?valid_at=2025-03-01T00:00:00Z'
curl -F file=@termbank.tbx localhost:8000/import
```

## Oberfläche

React + TypeScript + Vite, gestaltet nach dem SEMION-Designsystem (`frontend/src/styles/tokens.css`, helles und dunkles Thema). Schriften liegen lokal im Bundle (kein Abruf bei Google Fonts).

| Ansicht | Inhalt |
|---|---|
| **Fragen** | Frage in jeder Sprache, Antwortkarte mit Quellen, Sprach-Chips und Prüfsiegel. Nutzt `POST /ask`, sobald die Antwortschicht bereitsteht; bis dahin antwortet sie aus dem Konzeptkern (erkannte Konzepte, Definitionen mit Quelle, Benennungen in allen Sprachen). |
| **Konzepte** | Suche über alle Sprachen, Konzeptpass mit Benennungen je Sprache, Definitionen, Relationen, Ledger-Verlauf und Zeitreise. |
| **Kurator-Inbox** | Entwürfe aus Import und KI-Vorschlägen, Prüfhinweise, Freigabe mit Begründung, Tastatur (J/K, F, X, E). |
| **Text prüfen** | Markiert verbotene und veraltete Benennungen und ersetzt sie durch die bevorzugte. Läuft vorerst im Browser über `/lookup`; ein Server-Endpunkt `check_text` soll das ablösen. |
| **Import** | TBX, Excel, CSV per Drag-and-drop, als Entwurf oder freigegeben. |

Dazu: Befehlspalette (⌘K / Strg+K), Ledger-Status, Akteur-Wechsel, RTL-fähige Benennungen, mobiles Layout.

![Fragen](docs/screenshots/02-antwort-it.png)
![Konzeptpass](docs/screenshots/04-konzeptpass.png)

## API (Woche 1)

| Endpunkt | Zweck |
|---|---|
| `POST /concepts` | Konzept mit Benennungen und Definitionen anlegen (Entwurf) |
| `GET /concepts?q=&lang=&status=` | Liste und Suche über alle Sprachen |
| `GET /concepts/{id}?valid_at=&known_at=` | Konzeptpass, optional als Zeitreise |
| `GET /concepts/{id}/history` | Alle Ledger-Ereignisse des Konzepts |
| `POST /concepts/{id}/terms`, `PATCH`/`DELETE …/terms/{term_id}` | Benennungen pflegen |
| `PUT /concepts/{id}/definitions/{lang}` | Definition je Sprache |
| `POST /concepts/{id}/status` | Freigabe (`approved`), Rückstufung, Stilllegung |
| `POST /concepts/{id}/relations` | Relationen, beidseitig gebucht |
| `GET /lookup?text=&target_lang=` | Benennung finden, verbotene erkennen, bevorzugte in Zielsprache nennen |
| `POST /import` | TBX (2008 und 2019), Excel, CSV |
| `GET /ledger/head`, `GET /ledger/verify` | Ledger-Stand und Prüfung der Hash-Kette |

Mandant und Nutzer kommen bis zur OIDC-Anbindung (Produkt 1.0) aus den Headern `X-Semion-Tenant` und `X-Semion-User`. Die API ist deshalb in Docker Compose nur an `127.0.0.1` gebunden.

## Excel- und CSV-Format

Erste Zeile = Spaltenköpfe: `id`, `Sachgebiet`, `Notiz`, Sprachspalten wie `de`, `en-GB` (erste Benennung bevorzugt, weitere mit `;` getrennt), Statusspalten wie `de:verboten`, `en:admitted`, `fr:deprecated` und Definitionen wie `definition:de`.

## Entwicklung

```bash
cd backend
pip install -e ".[dev]"
export SEMION_TEST_ADMIN_URL=postgresql://postgres:postgres@localhost:5432/postgres  # Postgres mit pgvector
pytest
```

## Fahrplan MVP (6 Wochen)

1. ✅ Ledger, Datenmodell, API, TBX/Excel-Import, Konzeptpass (Oberfläche mit Zeitreise und Zeitachse)
2. Contentpool (ContentItem, Variant, Unit), Dokument-Upload, Embeddings (BGE-M3), hybride Suche
3. Antwortpfad mit Quellen (Mistral), Antwortquittung, Testset
4. Antwortprüfung, `check_text`, Prüfsiegel
5. KI-Vorschläge in der Kurator-Inbox, MCP-Server (Spezifikation 2026-07-28), SKOS-Export
6. Cockpit, Demodaten, Betrieb auf IONOS

Konzept und Spezifikation: siehe `docs/`.
