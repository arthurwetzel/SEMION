import { useCallback, useEffect, useMemo, useState } from "react";
import { api, Concept, ConceptListItem, LedgerEvent, Term, TermStatus } from "./api";

const STATUS_LABEL: Record<TermStatus, string> = {
  preferred: "bevorzugt",
  admitted: "erlaubt",
  deprecated: "veraltet",
  forbidden: "verboten",
};
const CONCEPT_STATUS: Record<string, string> = {
  draft: "Entwurf",
  approved: "freigegeben",
  retired: "stillgelegt",
};
const EVENT_LABEL: Record<string, string> = {
  ConceptCreated: "Konzept angelegt",
  ConceptUpdated: "Konzept geändert",
  ConceptStatusChanged: "Status geändert",
  TermAdded: "Benennung hinzugefügt",
  TermUpdated: "Benennung geändert",
  TermRemoved: "Benennung entfernt",
  DefinitionSet: "Definition gesetzt",
  DefinitionRemoved: "Definition entfernt",
  RelationAdded: "Relation hinzugefügt",
  RelationRemoved: "Relation entfernt",
};
const RELATION_LABEL: Record<string, string> = {
  broader: "Oberbegriff",
  narrower: "Unterbegriff",
  related: "verwandt",
  partOf: "Teil von",
  hasPart: "hat Teil",
};

const fmtDate = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" }) : "–";

function preferredLabel(c: Concept, lang: string): string {
  const base = lang.split("-")[0];
  const langs = Object.keys(c.terms);
  const pick = langs.find((l) => l === lang) ?? langs.find((l) => l.split("-")[0] === base) ?? langs[0];
  const terms = pick ? c.terms[pick] : [];
  return terms.find((t) => t.status === "preferred")?.text ?? terms[0]?.text ?? c.id;
}

export default function App() {
  const [query, setQuery] = useState("");
  const [lang, setLang] = useState(() => localStorage.getItem("semion.lang") || "de");
  const [statusFilter, setStatusFilter] = useState("");
  const [items, setItems] = useState<ConceptListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [panel, setPanel] = useState<"none" | "import" | "new">("none");
  const [user, setUser] = useState(() => localStorage.getItem("semion.user") || "kurator");

  const refresh = useCallback(() => {
    api
      .list(query, lang, statusFilter)
      .then((r) => {
        setItems(r.items);
        setTotal(r.total);
        setError(null);
      })
      .catch((e: Error) => setError(e.message));
  }, [query, lang, statusFilter]);

  useEffect(() => {
    const t = setTimeout(refresh, 200);
    return () => clearTimeout(t);
  }, [refresh]);

  useEffect(() => localStorage.setItem("semion.lang", lang), [lang]);
  useEffect(() => localStorage.setItem("semion.user", user), [user]);

  return (
    <div className="app">
      <header className="top">
        <div className="brand">Semion</div>
        <div className="top-actions">
          <button onClick={() => setPanel(panel === "new" ? "none" : "new")}>Neues Konzept</button>
          <button onClick={() => setPanel(panel === "import" ? "none" : "import")}>Termbank importieren</button>
          <label className="user">
            Angemeldet als
            <input value={user} onChange={(e) => setUser(e.target.value)} aria-label="Nutzername" />
          </label>
        </div>
      </header>

      {panel === "import" && <ImportPanel onDone={() => { setPanel("none"); refresh(); }} />}
      {panel === "new" && (
        <NewConceptPanel
          defaultLang={lang}
          onCreated={(id) => { setPanel("none"); refresh(); setSelected(id); }}
        />
      )}
      {error && <div className="error" role="alert">{error}</div>}

      <div className="layout">
        <aside className="list">
          <input
            className="search"
            placeholder="Suche in allen Sprachen …"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Suche"
          />
          <div className="filters">
            <label>
              Anzeigesprache
              <input value={lang} onChange={(e) => setLang(e.target.value)} size={6} aria-label="Anzeigesprache" />
            </label>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Status">
              <option value="">alle</option>
              <option value="draft">Entwurf</option>
              <option value="approved">freigegeben</option>
              <option value="retired">stillgelegt</option>
            </select>
          </div>
          <div className="count">{total} Konzepte</div>
          <ul>
            {items.map((i) => (
              <li key={i.id}>
                <button className={i.id === selected ? "item active" : "item"} onClick={() => setSelected(i.id)}>
                  <span className="label" dir="auto">{i.label ?? i.id}</span>
                  <span className="meta">
                    {i.id} · <span className={`cs cs-${i.status}`}>{CONCEPT_STATUS[i.status] ?? i.status}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </aside>
        <main className="detail">
          {selected ? (
            <ConceptPass id={selected} lang={lang} onChanged={refresh} onOpen={setSelected} />
          ) : (
            <div className="empty">
              <h2>Bedeutung statt Wörter</h2>
              <p>Wähle links ein Konzept oder importiere eine Termbank (TBX, Excel, CSV).</p>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

function ConceptPass(props: { id: string; lang: string; onChanged: () => void; onOpen: (id: string) => void }) {
  const { id, lang, onChanged, onOpen } = props;
  const [concept, setConcept] = useState<Concept | null>(null);
  const [history, setHistory] = useState<LedgerEvent[]>([]);
  const [validAt, setValidAt] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState("");

  const load = useCallback(() => {
    const iso = validAt ? new Date(validAt + "T23:59:59").toISOString() : undefined;
    api.get(id, iso).then((c) => { setConcept(c); setError(null); }).catch((e: Error) => { setConcept(null); setError(e.message); });
    api.history(id).then((h) => setHistory(h.events)).catch(() => setHistory([]));
  }, [id, validAt]);

  useEffect(load, [load]);

  const apply = async (p: Promise<Concept>) => {
    try {
      setConcept(await p);
      setError(null);
      setReason("");
      onChanged();
      api.history(id).then((h) => setHistory(h.events));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const langs = useMemo(() => (concept ? Object.keys(concept.terms).sort() : []), [concept]);
  const readOnly = Boolean(validAt);

  if (!concept) return <div className="error">{error ?? "Lade …"}</div>;

  return (
    <article className="pass">
      <div className="pass-head">
        <div>
          <h1 dir="auto">{preferredLabel(concept, lang)}</h1>
          <div className="sub">
            {concept.id}
            {concept.subject_field && <> · {concept.subject_field}</>}
            {concept.external_id && <> · Quelle-ID {concept.external_id}</>}
          </div>
        </div>
        <div className="badges">
          <span className={`cs cs-${concept.status}`}>{CONCEPT_STATUS[concept.status]}</span>
          <span className={`risk risk-${concept.risk_class}`}>Risiko: {concept.risk_class}</span>
        </div>
      </div>

      <div className="timetravel">
        <label>
          Stand am
          <input type="date" value={validAt} onChange={(e) => setValidAt(e.target.value)} />
        </label>
        {validAt ? (
          <>
            <span className="hint">Zeitreise: so galt das Konzept an diesem Tag. Bearbeiten ist aus.</span>
            <button onClick={() => setValidAt("")}>Heute</button>
          </>
        ) : (
          <span className="hint">Aktueller Stand · Ledger #{concept.ledger_seq} · geändert {fmtDate(concept.updated_at)}</span>
        )}
      </div>

      {error && <div className="error" role="alert">{error}</div>}

      <section>
        <h2>Benennungen</h2>
        <table className="terms">
          <thead>
            <tr><th>Sprache</th><th>Benennungen</th><th>Definition</th></tr>
          </thead>
          <tbody>
            {langs.map((l) => (
              <tr key={l}>
                <td className="lang">{l}</td>
                <td>
                  {concept.terms[l].map((t) => (
                    <TermRow key={t.id} term={t} readOnly={readOnly}
                      onStatus={(s) => apply(api.patchTerm(id, t.id, { status: s }))} />
                  ))}
                </td>
                <td dir="auto" className="def">{concept.definitions[l]?.text ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!readOnly && <AddTerm onAdd={(t) => apply(api.addTerm(id, t))} />}
      </section>

      {concept.relations.length > 0 && (
        <section>
          <h2>Relationen</h2>
          <ul className="relations">
            {concept.relations.map((r) => (
              <li key={r.type + r.target_id}>
                {RELATION_LABEL[r.type] ?? r.type}:{" "}
                <button className="link" onClick={() => onOpen(r.target_id)}>{r.target_id}</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!readOnly && (
        <section className="approve">
          <h2>Freigabe</h2>
          <input placeholder="Begründung (wird im Ledger gespeichert)" value={reason}
            onChange={(e) => setReason(e.target.value)} aria-label="Begründung" />
          {concept.status !== "approved" && (
            <button className="primary" onClick={() => apply(api.setStatus(id, "approved", reason))}>Freigeben</button>
          )}
          {concept.status === "approved" && (
            <button onClick={() => apply(api.setStatus(id, "draft", reason))}>Zurück auf Entwurf</button>
          )}
          {concept.status !== "retired" && (
            <button onClick={() => apply(api.setStatus(id, "retired", reason))}>Stilllegen</button>
          )}
        </section>
      )}

      <section>
        <h2>Zeitachse</h2>
        <ol className="history">
          {[...history].reverse().map((e) => (
            <li key={e.seq}>
              <div className="ev-head">
                <b>{EVENT_LABEL[e.event_type] ?? e.event_type}</b> · {e.actor} · gültig ab {fmtDate(e.valid_from)}
              </div>
              <div className="ev-body" dir="auto">{describe(e)}</div>
              {e.reason && <div className="ev-reason">Begründung: {e.reason}</div>}
              <div className="ev-hash" title={e.hash}>#{e.seq} · erfasst {fmtDate(e.recorded_at)} · {e.hash.slice(0, 12)}</div>
            </li>
          ))}
        </ol>
      </section>
    </article>
  );
}

function describe(e: LedgerEvent): string {
  const p = e.payload as Record<string, any>;
  switch (e.event_type) {
    case "TermAdded":
      return `${p.lang}: „${p.text}“ (${STATUS_LABEL[p.status as TermStatus] ?? p.status})`;
    case "TermUpdated":
      return Object.entries(p.changes ?? {})
        .map(([k, v]) => `${k} → ${k === "status" ? STATUS_LABEL[v as TermStatus] ?? v : v}`)
        .join(", ");
    case "ConceptStatusChanged":
      return CONCEPT_STATUS[p.status] ?? p.status;
    case "DefinitionSet":
      return `${p.lang}: ${p.text}`;
    case "RelationAdded":
    case "RelationRemoved":
      return `${RELATION_LABEL[p.type] ?? p.type} ${p.target_id}`;
    default:
      return "";
  }
}

function TermRow(props: { term: Term; readOnly: boolean; onStatus: (s: TermStatus) => void }) {
  const { term, readOnly, onStatus } = props;
  return (
    <div className={`term term-${term.status}`}>
      <span className="term-text" dir="auto">{term.text}</span>
      {readOnly ? (
        <span className={`st st-${term.status}`}>{STATUS_LABEL[term.status]}</span>
      ) : (
        <select className={`st st-${term.status}`} value={term.status}
          onChange={(e) => onStatus(e.target.value as TermStatus)} aria-label={`Status von ${term.text}`}>
          {(Object.keys(STATUS_LABEL) as TermStatus[]).map((s) => (
            <option key={s} value={s}>{STATUS_LABEL[s]}</option>
          ))}
        </select>
      )}
    </div>
  );
}

function AddTerm(props: { onAdd: (t: { lang: string; text: string; status: TermStatus }) => void }) {
  const [lang, setLang] = useState("");
  const [text, setText] = useState("");
  const [status, setStatus] = useState<TermStatus>("admitted");
  return (
    <form className="add-term" onSubmit={(e) => {
      e.preventDefault();
      if (!lang || !text) return;
      props.onAdd({ lang, text, status });
      setText("");
    }}>
      <input placeholder="Sprache, z. B. pt-BR" value={lang} onChange={(e) => setLang(e.target.value)} size={10} aria-label="Sprache" />
      <input placeholder="Benennung" value={text} onChange={(e) => setText(e.target.value)} dir="auto" aria-label="Benennung" />
      <select value={status} onChange={(e) => setStatus(e.target.value as TermStatus)} aria-label="Status">
        {(Object.keys(STATUS_LABEL) as TermStatus[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
      </select>
      <button type="submit">Hinzufügen</button>
    </form>
  );
}

function ImportPanel(props: { onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [status, setStatus] = useState("draft");
  const [result, setResult] = useState<{ created: number; skipped: number; warnings: string[]; errors: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="panel">
      <h2>Termbank importieren</h2>
      <p>TBX (2008 oder 2019), Excel oder CSV. Neue Konzepte starten als Entwurf; der Import steht mit Dateiname im Ledger.</p>
      <input type="file" accept=".tbx,.xml,.xlsx,.csv" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status nach Import">
        <option value="draft">als Entwurf</option>
        <option value="approved">direkt freigeben</option>
      </select>
      <button className="primary" disabled={!file || busy} onClick={async () => {
        if (!file) return;
        setBusy(true);
        try {
          setResult(await api.importFile(file, status));
          setError(null);
        } catch (e) {
          setError((e as Error).message);
        } finally {
          setBusy(false);
        }
      }}>{busy ? "Importiere …" : "Importieren"}</button>
      {error && <div className="error">{error}</div>}
      {result && (
        <div className="result">
          <b>{result.created} Konzepte angelegt</b>, {result.skipped} übersprungen, {result.errors.length} Fehler.
          {result.errors.length > 0 && <ul>{result.errors.map((w) => <li key={w}>{w}</li>)}</ul>}
          {result.warnings.length > 0 && (
            <details>
              <summary>{result.warnings.length} Hinweise</summary>
              <ul>{result.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
            </details>
          )}
          <button onClick={props.onDone}>Fertig</button>
        </div>
      )}
    </div>
  );
}

function NewConceptPanel(props: { defaultLang: string; onCreated: (id: string) => void }) {
  const [subject, setSubject] = useState("");
  const [rows, setRows] = useState([{ lang: props.defaultLang, text: "", status: "preferred" as TermStatus }]);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="panel">
      <h2>Neues Konzept</h2>
      <input placeholder="Sachgebiet" value={subject} onChange={(e) => setSubject(e.target.value)} aria-label="Sachgebiet" />
      {rows.map((r, i) => (
        <div key={i} className="add-term">
          <input value={r.lang} size={8} aria-label="Sprache"
            onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, lang: e.target.value } : x)))} />
          <input value={r.text} placeholder="Benennung" dir="auto" aria-label="Benennung"
            onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} />
          <select value={r.status} aria-label="Status"
            onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, status: e.target.value as TermStatus } : x)))}>
            {(Object.keys(STATUS_LABEL) as TermStatus[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </select>
        </div>
      ))}
      <button onClick={() => setRows([...rows, { lang: "", text: "", status: "preferred" }])}>Weitere Sprache</button>
      <button className="primary" onClick={async () => {
        try {
          const c = await api.create({
            subject_field: subject || null,
            terms: rows.filter((r) => r.lang && r.text),
          });
          props.onCreated(c.id);
        } catch (e) {
          setError((e as Error).message);
        }
      }}>Anlegen</button>
      {error && <div className="error">{error}</div>}
    </div>
  );
}
