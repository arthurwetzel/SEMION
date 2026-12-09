-- Semion: Bedeutungs-Ledger und Konzept-Projektionen (MVP Woche 1)
--
-- Grundsatz: Geschrieben wird ausschließlich in ledger_event. Alle anderen
-- Tabellen sind Projektionen und lassen sich jederzeit aus dem Ledger neu
-- aufbauen (siehe semion.projections.rebuild_all).

CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;

-- ---------------------------------------------------------------------------
-- Ledger
-- ---------------------------------------------------------------------------
CREATE TABLE ledger_event (
    seq            BIGSERIAL PRIMARY KEY,
    event_id       UUID        NOT NULL UNIQUE,
    tenant_id      TEXT        NOT NULL,
    aggregate_type TEXT        NOT NULL,          -- z. B. 'concept'
    aggregate_id   TEXT        NOT NULL,          -- z. B. 'SEM-000417'
    event_type     TEXT        NOT NULL,          -- z. B. 'TermAdded'
    payload        JSONB       NOT NULL,
    valid_from     TIMESTAMPTZ NOT NULL,          -- fachliche Gültigkeit
    recorded_at    TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(), -- Erfassung
    actor          TEXT        NOT NULL,
    reason         TEXT,
    prev_hash      TEXT,
    hash           TEXT        NOT NULL
);

CREATE INDEX ledger_event_aggregate_idx
    ON ledger_event (tenant_id, aggregate_type, aggregate_id, seq);
CREATE INDEX ledger_event_recorded_idx ON ledger_event (tenant_id, recorded_at);

-- Append-only: Änderungen und Löschungen sind verboten.
CREATE FUNCTION ledger_event_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'ledger_event ist append-only (% verboten)', TG_OP;
END;
$$;

CREATE TRIGGER ledger_event_no_update
    BEFORE UPDATE OR DELETE ON ledger_event
    FOR EACH ROW EXECUTE FUNCTION ledger_event_immutable();

CREATE TRIGGER ledger_event_no_truncate
    BEFORE TRUNCATE ON ledger_event
    FOR EACH STATEMENT EXECUTE FUNCTION ledger_event_immutable();

-- Fortlaufende Konzeptnummern je Mandant
CREATE TABLE concept_counter (
    tenant_id TEXT PRIMARY KEY,
    last_no   BIGINT NOT NULL
);

-- ---------------------------------------------------------------------------
-- Projektionen
-- ---------------------------------------------------------------------------
CREATE TABLE concept (
    tenant_id     TEXT        NOT NULL,
    id            TEXT        NOT NULL,
    status        TEXT        NOT NULL,           -- draft | approved | retired
    subject_field TEXT,
    note          TEXT,
    risk_class    TEXT        NOT NULL DEFAULT 'standard', -- kritisch | sensibel | standard
    owner         TEXT,
    external_id   TEXT,                           -- ID aus der Quelle (TBX, Excel)
    created_at    TIMESTAMPTZ NOT NULL,
    updated_at    TIMESTAMPTZ NOT NULL,
    ledger_seq    BIGINT      NOT NULL,
    PRIMARY KEY (tenant_id, id)
);

CREATE UNIQUE INDEX concept_external_idx ON concept (tenant_id, external_id)
    WHERE external_id IS NOT NULL;

CREATE TABLE term (
    tenant_id   TEXT NOT NULL,
    id          TEXT NOT NULL,                     -- stabil innerhalb des Konzepts
    concept_id  TEXT NOT NULL,
    lang        TEXT NOT NULL,                     -- BCP 47, z. B. de, de-CH, pt-BR
    text        TEXT NOT NULL,
    status      TEXT NOT NULL,                     -- preferred | admitted | deprecated | forbidden
    part_of_speech TEXT,
    context     TEXT,
    source      TEXT,
    PRIMARY KEY (tenant_id, concept_id, id),
    FOREIGN KEY (tenant_id, concept_id) REFERENCES concept (tenant_id, id) ON DELETE CASCADE
);

CREATE INDEX term_lookup_idx ON term (tenant_id, lower(text));
CREATE INDEX term_trgm_idx ON term USING gin (lower(text) gin_trgm_ops);
CREATE INDEX term_lang_idx ON term (tenant_id, lang);

CREATE TABLE definition (
    tenant_id  TEXT NOT NULL,
    concept_id TEXT NOT NULL,
    lang       TEXT NOT NULL,
    text       TEXT NOT NULL,
    source     TEXT,
    PRIMARY KEY (tenant_id, concept_id, lang),
    FOREIGN KEY (tenant_id, concept_id) REFERENCES concept (tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE relation (
    tenant_id  TEXT NOT NULL,
    concept_id TEXT NOT NULL,                      -- Quelle
    type       TEXT NOT NULL,                      -- broader | narrower | related | partOf | hasPart
    target_id  TEXT NOT NULL,
    PRIMARY KEY (tenant_id, concept_id, type, target_id),
    FOREIGN KEY (tenant_id, concept_id) REFERENCES concept (tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE schema_migration (
    name       TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
