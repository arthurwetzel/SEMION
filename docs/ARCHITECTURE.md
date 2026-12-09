# Architektur (Kurzfassung)

Semion ist im MVP ein modularer Monolith: PostgreSQL mit pgvector, Python mit FastAPI, später React-Oberfläche und Mistral-Modelle auf IONOS.

## Bedeutungs-Ledger

- `ledger_event` ist die einzige Quelle der Wahrheit. Update, Delete und Truncate sind per Trigger gesperrt.
- Jedes Ereignis trägt `valid_from` und `recorded_at` und ist per SHA-256 mit dem Vorgänger desselben Mandanten verkettet (`/ledger/verify`).
- `semion.concepts.apply` ist ein reiner Reducer. Er baut sowohl die Projektionen (`concept`, `term`, `definition`, `relation`) als auch Zeitreise-Abfragen.
- Ereignisse mit Gültigkeit in der Zukunft erscheinen in den Projektionen nach `POST /admin/rebuild` (im Betrieb später per Zeitplan).

## Ereignistypen (Konzept)

`ConceptCreated`, `ConceptUpdated`, `ConceptStatusChanged`, `TermAdded`, `TermUpdated`, `TermRemoved`, `DefinitionSet`, `DefinitionRemoved`, `RelationAdded`, `RelationRemoved`. Unbekannte Typen werden beim Abspielen ignoriert, damit ältere Versionen neue Ledger lesen können.

## Nächste Bausteine

- Woche 2: Contentpool (`ContentItem` → `Variant` je Sprache → `Unit` mit Embedding, Konzept-IDs und Modalität).
- Woche 3: Antwortpfad und Antwortquittung mit Verweis auf den Ledger-Stand (`/ledger/head`).

Fachliche Grundlage: Konzeptpapier und MVP-Spezifikation (Claude Docs des Projekts).
