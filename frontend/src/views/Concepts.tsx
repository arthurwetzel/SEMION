import { useEffect, useState } from "react";
import { api, type ConceptListItem, type TermStatus } from "../api";
import { useData } from "../App";
import { Button, Empty, Icon, Modal, RiskBadge, Skeleton, StatusBadge, useToast } from "../components/ui";
import { COMMON_LANGS, langName, relTime, TERM_STATUS } from "../lib/labels";
import { go, href } from "../lib/router";
import { Passport } from "./Passport";

const FILTERS = [
  { v: "", label: "Alle" },
  { v: "approved", label: "Freigegeben" },
  { v: "draft", label: "Entwürfe" },
  { v: "retired", label: "Stillgelegt" },
];

export function ConceptsView({ id }: { id?: string }) {
  const { version } = useData();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [lang, setLang] = useState(() => localStorage.getItem("semion.lang") || "de");
  const [items, setItems] = useState<ConceptListItem[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => localStorage.setItem("semion.lang", lang), [lang]);
  useEffect(() => {
    const t = setTimeout(() => {
      api
        .list({ q, lang, status })
        .then((r) => {
          setItems(r.items);
          setTotal(r.total);
          setError(null);
        })
        .catch((e: Error) => setError(e.message));
    }, 150);
    return () => clearTimeout(t);
  }, [q, lang, status, version]);

  return (
    <div className={"split" + (id ? " split-detail" : "")}>
      <section className="list-pane">
        <header className="pane-head">
          <div>
            <p className="eyebrow">Konzeptkern</p>
            <h1 className="h1">Konzepte</h1>
          </div>
          <Button variant="primary" icon="plus" size="sm" onClick={() => setCreating(true)}>
            Neues Konzept
          </Button>
        </header>
        <div className="search-field">
          <Icon name="search" size={16} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Benennung in beliebiger Sprache" aria-label="Konzepte durchsuchen" dir="auto" />
        </div>
        <div className="filter-row">
          <div className="segmented" role="tablist">
            {FILTERS.map((f) => (
              <button key={f.v} role="tab" aria-selected={status === f.v} className={status === f.v ? "on" : ""} onClick={() => setStatus(f.v)}>
                {f.label}
              </button>
            ))}
          </div>
          <label className="select-inline" title="Sprache der angezeigten Benennung">
            <select value={lang} onChange={(e) => setLang(e.target.value)} aria-label="Anzeigesprache">
              {COMMON_LANGS.map((l) => (
                <option key={l} value={l}>
                  {l.toUpperCase()} · {langName(l)}
                </option>
              ))}
            </select>
          </label>
        </div>
        {error && <div className="alert alert-error">{error}</div>}
        {!items && !error && <Skeleton lines={6} />}
        {items && (
          <>
            <p className="caption muted list-count">
              {total.toLocaleString("de-DE")} {total === 1 ? "Konzept" : "Konzepte"}
            </p>
            {items.length === 0 ? (
              <Empty title={q ? "Kein Konzept passt zur Suche." : "Noch keine Konzepte."}>
                {q ? "Die Suche läuft über alle Benennungen in allen Sprachen." : "Importieren Sie eine Termbank, SEMION legt je Eintrag ein Konzept an."}
              </Empty>
            ) : (
              <ul className="concept-list">
                {items.map((c) => (
                  <li key={c.id}>
                    <a href={href({ view: "concepts", id: c.id })} className={"concept-row" + (c.id === id ? " active" : "")}>
                      <span className="concept-row-main">
                        <span className="concept-row-label" dir="auto">
                          {c.label ?? <em className="muted">ohne bevorzugte Benennung</em>}
                        </span>
                        <span className="concept-row-meta">
                          <span className="mono">{c.id}</span>
                          {c.subject_field && <span>{c.subject_field}</span>}
                          <span>{relTime(c.updated_at)}</span>
                        </span>
                      </span>
                      <span className="concept-row-side">
                        <StatusBadge status={c.status} />
                        <RiskBadge risk={c.risk_class} />
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>
      <section className="detail-pane">
        {id ? (
          <>
            <a className="back-link" href={href({ view: "concepts" })}>
              <Icon name="back" size={16} /> Alle Konzepte
            </a>
            <Passport id={id} />
          </>
        ) : (
          <Empty title="Wählen Sie ein Konzept.">Der Konzeptpass zeigt Benennungen je Sprache, Definitionen, Relationen und die Geschichte im Ledger.</Empty>
        )}
      </section>
      {creating && <NewConceptModal onClose={() => setCreating(false)} />}
    </div>
  );
}

function NewConceptModal({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const { bump } = useData();
  const [field, setField] = useState("");
  const [risk, setRisk] = useState("standard");
  const [terms, setTerms] = useState<{ lang: string; text: string; status: TermStatus }[]>([
    { lang: "de", text: "", status: "preferred" },
    { lang: "en", text: "", status: "preferred" },
  ]);
  const [defLang, setDefLang] = useState("de");
  const [def, setDef] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    const valid = terms.filter((t) => t.text.trim());
    if (!valid.length) {
      setError("Mindestens eine Benennung ist nötig.");
      return;
    }
    setBusy(true);
    try {
      const c = await api.create({
        subject_field: field || null,
        risk_class: risk,
        terms: valid.map((t) => ({ ...t, text: t.text.trim() })),
        definitions: def.trim() ? [{ lang: defLang, text: def.trim() }] : [],
        reason: "In der Oberfläche angelegt",
      });
      toast(`Konzept ${c.id} als Entwurf angelegt.`);
      bump();
      onClose();
      go({ view: "concepts", id: c.id });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Neues Konzept" onClose={onClose} wide>
      <div className="form-grid">
        <label className="field">
          <span>Sachgebiet</span>
          <input value={field} onChange={(e) => setField(e.target.value)} placeholder="z. B. Vertragsrecht" />
        </label>
        <label className="field">
          <span>Risikoklasse</span>
          <select value={risk} onChange={(e) => setRisk(e.target.value)}>
            <option value="standard">Standard</option>
            <option value="sensibel">sensibel</option>
            <option value="kritisch">kritisch</option>
          </select>
        </label>
      </div>
      <fieldset className="fieldset">
        <legend>Benennungen</legend>
        {terms.map((t, i) => (
          <div className="term-edit" key={i}>
            <input
              className="lang-input"
              value={t.lang}
              list="langs"
              aria-label="Sprache"
              onChange={(e) => setTerms(terms.map((x, k) => (k === i ? { ...x, lang: e.target.value } : x)))}
            />
            <input
              value={t.text}
              dir="auto"
              placeholder="Benennung"
              aria-label="Benennung"
              onChange={(e) => setTerms(terms.map((x, k) => (k === i ? { ...x, text: e.target.value } : x)))}
            />
            <select value={t.status} aria-label="Status" onChange={(e) => setTerms(terms.map((x, k) => (k === i ? { ...x, status: e.target.value as TermStatus } : x)))}>
              {Object.entries(TERM_STATUS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <button className="icon-btn" aria-label="Entfernen" onClick={() => setTerms(terms.filter((_, k) => k !== i))}>
              <Icon name="close" size={16} />
            </button>
          </div>
        ))}
        <datalist id="langs">
          {COMMON_LANGS.map((l) => (
            <option key={l} value={l}>
              {langName(l)}
            </option>
          ))}
        </datalist>
        <Button variant="quiet" icon="plus" size="sm" onClick={() => setTerms([...terms, { lang: "", text: "", status: "admitted" }])}>
          Sprachfassung hinzufügen
        </Button>
      </fieldset>
      <label className="field">
        <span>
          Definition{" "}
          <select className="inline-select" value={defLang} onChange={(e) => setDefLang(e.target.value)} aria-label="Sprache der Definition">
            {COMMON_LANGS.map((l) => (
              <option key={l} value={l}>
                {l.toUpperCase()}
              </option>
            ))}
          </select>
        </span>
        <textarea rows={3} value={def} onChange={(e) => setDef(e.target.value)} dir="auto" placeholder="Optional" />
      </label>
      {error && <div className="alert alert-error">{error}</div>}
      <footer className="modal-foot">
        <span className="caption muted">Neue Konzepte starten als Entwurf. Freigegeben wird in der Kurator-Inbox.</span>
        <Button variant="quiet" onClick={onClose}>
          Abbrechen
        </Button>
        <Button variant="primary" onClick={submit} disabled={busy}>
          Anlegen
        </Button>
      </footer>
    </Modal>
  );
}
