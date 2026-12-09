import { useCallback, useEffect, useState } from "react";
import { api, type Concept, type ConceptStatus, type LedgerEvent, type TermStatus } from "../api";
import { useData } from "../App";
import { Button, Icon, LangChip, RiskBadge, Skeleton, StatusBadge, useToast } from "../components/ui";
import { anyPreferred, pickTerm } from "../lib/answer";
import { actorLabel, COMMON_LANGS, EVENT_LABEL, fmtDate, fmtDateTime, langName, RELATION_LABEL, TERM_STATUS } from "../lib/labels";
import { href } from "../lib/router";

const STATUS_ORDER: TermStatus[] = ["preferred", "admitted", "deprecated", "forbidden"];

export function Passport({ id, compact = false, onChanged }: { id: string; compact?: boolean; onChanged?: (c: Concept) => void }) {
  const toast = useToast();
  const { bump, version } = useData();
  const [c, setC] = useState<Concept | null>(null);
  const [events, setEvents] = useState<LedgerEvent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [validAt, setValidAt] = useState("");
  const [relLabels, setRelLabels] = useState<Record<string, string>>({});
  const lang = localStorage.getItem("semion.lang") || "de";

  const load = useCallback(() => {
    const iso = validAt ? new Date(validAt + "T23:59:59").toISOString() : undefined;
    api
      .get(id, iso)
      .then((x) => {
        setC(x);
        setError(null);
      })
      .catch((e: Error) => {
        setC(null);
        setError(e.message);
      });
    api
      .history(id)
      .then((h) => setEvents(h.events))
      .catch(() => setEvents([]));
  }, [id, validAt]);

  useEffect(load, [load, version]);
  useEffect(() => setValidAt(""), [id]);

  useEffect(() => {
    if (!c) return;
    const missing = c.relations.map((r) => r.target_id).filter((t) => !(t in relLabels));
    if (!missing.length) return;
    Promise.all(missing.map((t) => api.get(t).then((x) => [t, pickTerm(x, lang)?.text ?? anyPreferred(x)?.text ?? t] as const).catch(() => [t, t] as const))).then((pairs) =>
      setRelLabels((m) => ({ ...m, ...Object.fromEntries(pairs) })),
    );
  }, [c, lang, relLabels]);

  const readOnly = Boolean(validAt);

  const mutate = async (fn: () => Promise<Concept>, ok: string) => {
    try {
      const next = await fn();
      setC(next);
      api.history(id).then((h) => setEvents(h.events));
      toast(ok);
      bump();
      onChanged?.(next);
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  const setStatus = (s: ConceptStatus) => {
    const verb = s === "approved" ? "freigeben" : s === "retired" ? "stilllegen" : "zurück in den Entwurf setzen";
    const reason = window.prompt(`Begründung (wird im Ledger gebucht), um das Konzept zu ${verb}:`, s === "approved" ? "Fachlich geprüft" : "");
    if (reason === null) return;
    mutate(() => api.setStatus(id, s, reason), s === "approved" ? `${id} ist freigegeben.` : `Status von ${id} geändert.`);
  };

  if (error)
    return (
      <div className={"alert " + (validAt ? "alert-info" : "alert-error")}>
        {error}.{" "}
        {validAt && (
          <button className="link-btn" onClick={() => setValidAt("")}>
            Zeitreise beenden
          </button>
        )}
      </div>
    );
  if (!c) return <Skeleton lines={8} />;

  const title = pickTerm(c, lang)?.text ?? anyPreferred(c)?.text ?? c.id;
  const langs = Object.keys(c.terms).sort((a, b) => (a.startsWith(lang) ? -1 : b.startsWith(lang) ? 1 : a.localeCompare(b)));

  return (
    <article className={"passport" + (compact ? " passport-compact" : "")}>
      <header className="passport-head">
        <div className="passport-id">
          <span className="mono">KONZEPT {c.id}</span>
          {c.subject_field && <span>· {c.subject_field}</span>}
        </div>
        <h1 className="h1" dir="auto">
          {title}
        </h1>
        <div className="passport-badges">
          <StatusBadge status={c.status} />
          <RiskBadge risk={c.risk_class} />
          <span className="caption muted">
            {events.length ? `${events.length} Ereignisse · ` : ""}geändert {fmtDateTime(c.updated_at)}
          </span>
        </div>
        {!compact && (
          <div className="passport-actions">
            {!readOnly && c.status === "draft" && (
              <Button variant="primary" icon="check" size="sm" onClick={() => setStatus("approved")}>
                Freigeben
              </Button>
            )}
            {!readOnly && c.status === "approved" && (
              <Button size="sm" onClick={() => setStatus("draft")}>
                Zur Überarbeitung
              </Button>
            )}
            {!readOnly && c.status !== "retired" && (
              <Button variant="quiet" size="sm" icon="retire" onClick={() => setStatus("retired")}>
                Stilllegen
              </Button>
            )}
            <label className={"timetravel" + (validAt ? " on" : "")} title="Zeitreise: Stand des Konzepts an einem Tag">
              <Icon name="clock" size={16} />
              <span>Stand am</span>
              <input type="date" value={validAt} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setValidAt(e.target.value)} />
              {validAt && (
                <button className="icon-btn" aria-label="Zeitreise beenden" onClick={() => setValidAt("")}>
                  <Icon name="close" size={14} />
                </button>
              )}
            </label>
          </div>
        )}
        {readOnly && <div className="alert alert-info">Zeitreise: So galt das Konzept am {fmtDate(validAt)}. Bearbeiten ist ausgeschaltet.</div>}
      </header>

      <div className="passport-body">
        <div className="passport-main">
          <section className="sm-concept passport-terms">
            <div className="section-title">
              <span className="label-text">Benennungen</span>
              <span className="caption muted">
                {langs.length} {langs.length === 1 ? "Sprache" : "Sprachen"}
              </span>
            </div>
            {langs.map((l) =>
              [...c.terms[l]]
                .sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status))
                .map((t) => (
                  <div key={t.id} className={`sm-concept-row term-${t.status}` + (t.status === "forbidden" ? " sm-concept-forbidden" : "")}>
                    <LangChip lang={l} />
                    <span className="sm-concept-term" dir="auto" lang={l}>
                      {t.text}
                    </span>
                    {readOnly || compact ? (
                      <span className={`sm-concept-state term-state-${t.status}`}>{TERM_STATUS[t.status]}</span>
                    ) : (
                      <select
                        className={`state-select term-state-${t.status}`}
                        value={t.status}
                        aria-label={`Status von ${t.text}`}
                        onChange={(e) => mutate(() => api.patchTerm(id, t.id, { status: e.target.value as TermStatus }), `„${t.text}“ ist jetzt ${TERM_STATUS[e.target.value as TermStatus]}.`)}
                      >
                        {STATUS_ORDER.map((s) => (
                          <option key={s} value={s}>
                            {TERM_STATUS[s]}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )),
            )}
            {!readOnly && !compact && <AddTerm onAdd={(t) => mutate(() => api.addTerm(id, t), `„${t.text}“ hinzugefügt.`)} />}
          </section>

          <section className="block">
            <div className="section-title">
              <span className="label-text">Definitionen</span>
            </div>
            {Object.keys(c.definitions).length === 0 && <p className="muted caption">Noch keine Definition.</p>}
            {Object.entries(c.definitions).map(([l, d]) => (
              <Definition key={l} lang={l} text={d.text} source={d.source} readOnly={readOnly || compact} onSave={(text, source) => mutate(() => api.putDefinition(id, l, { text, source }), "Definition gespeichert.")} />
            ))}
            {!readOnly && !compact && <AddDefinition existing={Object.keys(c.definitions)} onSave={(l, text, source) => mutate(() => api.putDefinition(id, l, { text, source }), "Definition gespeichert.")} />}
          </section>

          {(c.relations.length > 0 || !compact) && (
            <section className="block">
              <div className="section-title">
                <span className="label-text">Relationen</span>
              </div>
              {c.relations.length === 0 && <p className="muted caption">Keine Relationen.</p>}
              <ul className="relations">
                {c.relations.map((r) => (
                  <li key={r.type + r.target_id}>
                    <span className="caption muted">{RELATION_LABEL[r.type] ?? r.type}</span>
                    <a href={href({ view: "concepts", id: r.target_id })}>{relLabels[r.target_id] ?? r.target_id}</a>
                    <span className="mono muted">{r.target_id}</span>
                  </li>
                ))}
              </ul>
              {!readOnly && !compact && <AddRelation selfId={id} onAdd={(type, target) => mutate(() => api.addRelation(id, type, target), "Relation gebucht.")} />}
            </section>
          )}
        </div>

        {!compact && (
          <aside className="passport-history">
            <div className="section-title">
              <span className="label-text">Verlauf im Ledger</span>
              <span className="caption muted">{events.length} Ereignisse</span>
            </div>
            <ol className="timeline">
              {[...events].reverse().map((e) => (
                <li key={e.seq}>
                  <span className="tl-dot" aria-hidden="true" />
                  <div className="tl-body">
                    <strong>{EVENT_LABEL[e.event_type] ?? e.event_type}</strong>
                    <EventDetail e={e} />
                    <span className="caption muted">
                      {actorLabel(e.actor)} · {fmtDateTime(e.recorded_at)}
                    </span>
                    {e.reason && <span className="caption tl-reason">„{e.reason}“</span>}
                    <span className="mono hash" title={e.hash}>
                      #{e.seq} · {e.hash.slice(0, 10)}
                    </span>
                  </div>
                </li>
              ))}
            </ol>
          </aside>
        )}
      </div>
    </article>
  );
}

function EventDetail({ e }: { e: LedgerEvent }) {
  const p = e.payload as Record<string, unknown>;
  if (e.event_type === "TermAdded" || e.event_type === "TermUpdated") {
    const text = (p.text as string) ?? "";
    const st = p.status as TermStatus | undefined;
    return (
      <span className="caption">
        {p.lang ? <LangChip lang={p.lang as string} /> : null} {text} {st ? `· ${TERM_STATUS[st]}` : ""}
      </span>
    );
  }
  if (e.event_type === "ConceptStatusChanged") {
    const labels: Record<string, string> = { draft: "Entwurf", approved: "freigegeben", retired: "stillgelegt" };
    return <span className="caption">→ {labels[p.status as string] ?? String(p.status)}</span>;
  }
  if (e.event_type === "DefinitionSet") return <span className="caption">{p.lang ? <LangChip lang={p.lang as string} /> : null}</span>;
  return null;
}

function AddTerm({ onAdd }: { onAdd: (t: { lang: string; text: string; status: TermStatus }) => void }) {
  const [open, setOpen] = useState(false);
  const [lang, setLang] = useState("en");
  const [text, setText] = useState("");
  const [status, setStatus] = useState<TermStatus>("admitted");
  if (!open)
    return (
      <Button variant="quiet" icon="plus" size="sm" onClick={() => setOpen(true)} className="add-btn">
        Benennung hinzufügen
      </Button>
    );
  return (
    <form
      className="term-edit"
      onSubmit={(e) => {
        e.preventDefault();
        if (!text.trim()) return;
        onAdd({ lang, text: text.trim(), status });
        setText("");
        setOpen(false);
      }}
    >
      <input className="lang-input" value={lang} onChange={(e) => setLang(e.target.value)} list="langs-p" aria-label="Sprache" />
      <datalist id="langs-p">
        {COMMON_LANGS.map((l) => (
          <option key={l} value={l}>
            {langName(l)}
          </option>
        ))}
      </datalist>
      <input autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="Benennung" dir="auto" aria-label="Benennung" />
      <select value={status} onChange={(e) => setStatus(e.target.value as TermStatus)} aria-label="Status">
        {STATUS_ORDER.map((s) => (
          <option key={s} value={s}>
            {TERM_STATUS[s]}
          </option>
        ))}
      </select>
      <Button variant="primary" size="sm">
        Hinzufügen
      </Button>
      <button type="button" className="icon-btn" aria-label="Abbrechen" onClick={() => setOpen(false)}>
        <Icon name="close" size={16} />
      </button>
    </form>
  );
}

function Definition({ lang, text, source, readOnly, onSave }: { lang: string; text: string; source?: string | null; readOnly: boolean; onSave: (t: string, s: string | null) => void }) {
  const [edit, setEdit] = useState(false);
  const [t, setT] = useState(text);
  const [s, setS] = useState(source ?? "");
  useEffect(() => {
    setT(text);
    setS(source ?? "");
  }, [text, source]);
  if (edit)
    return (
      <div className="def def-edit">
        <LangChip lang={lang} />
        <textarea rows={3} value={t} onChange={(e) => setT(e.target.value)} dir="auto" autoFocus />
        <input value={s} onChange={(e) => setS(e.target.value)} placeholder="Quelle" />
        <div className="row-end">
          <Button variant="quiet" size="sm" onClick={() => setEdit(false)}>
            Abbrechen
          </Button>
          <Button variant="primary" size="sm" onClick={() => (onSave(t.trim(), s.trim() || null), setEdit(false))}>
            Speichern
          </Button>
        </div>
      </div>
    );
  return (
    <div className="def">
      <LangChip lang={lang} />
      <div className="def-text">
        <p dir="auto" lang={lang}>
          {text}
        </p>
        {source && (
          <span className="caption muted">
            <Icon name="file" size={13} /> {source}
          </span>
        )}
      </div>
      {!readOnly && (
        <button className="icon-btn" aria-label="Definition bearbeiten" onClick={() => setEdit(true)}>
          <Icon name="edit" size={16} />
        </button>
      )}
    </div>
  );
}

function AddDefinition({ existing, onSave }: { existing: string[]; onSave: (l: string, t: string, s: string | null) => void }) {
  const [open, setOpen] = useState(false);
  const [lang, setLang] = useState(() => COMMON_LANGS.find((l) => !existing.includes(l)) ?? "en");
  const [t, setT] = useState("");
  const [s, setS] = useState("");
  if (!open)
    return (
      <Button variant="quiet" icon="plus" size="sm" onClick={() => setOpen(true)} className="add-btn">
        Definition hinzufügen
      </Button>
    );
  return (
    <div className="def def-edit">
      <select value={lang} onChange={(e) => setLang(e.target.value)} aria-label="Sprache">
        {COMMON_LANGS.map((l) => (
          <option key={l} value={l}>
            {l.toUpperCase()} · {langName(l)}
          </option>
        ))}
      </select>
      <textarea rows={3} value={t} onChange={(e) => setT(e.target.value)} placeholder="Definition" dir="auto" autoFocus />
      <input value={s} onChange={(e) => setS(e.target.value)} placeholder="Quelle, z. B. Norm oder Dokument mit Seite" />
      <div className="row-end">
        <Button variant="quiet" size="sm" onClick={() => setOpen(false)}>
          Abbrechen
        </Button>
        <Button variant="primary" size="sm" disabled={!t.trim()} onClick={() => (onSave(lang, t.trim(), s.trim() || null), setOpen(false), setT(""), setS(""))}>
          Speichern
        </Button>
      </div>
    </div>
  );
}

function AddRelation({ selfId, onAdd }: { selfId: string; onAdd: (type: string, target: string) => void }) {
  const [open, setOpen] = useState(false);
  const [type, setType] = useState("related");
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<{ id: string; label: string | null }[]>([]);
  useEffect(() => {
    if (!q.trim()) return setHits([]);
    const t = setTimeout(() => api.list({ q, limit: 6, lang: localStorage.getItem("semion.lang") || "de" }).then((r) => setHits(r.items.filter((i) => i.id !== selfId))), 150);
    return () => clearTimeout(t);
  }, [q, selfId]);
  if (!open)
    return (
      <Button variant="quiet" icon="plus" size="sm" onClick={() => setOpen(true)} className="add-btn">
        Relation hinzufügen
      </Button>
    );
  return (
    <div className="rel-add">
      <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Art der Relation">
        {Object.entries(RELATION_LABEL).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
      <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Zielkonzept suchen" />
      <button className="icon-btn" aria-label="Abbrechen" onClick={() => setOpen(false)}>
        <Icon name="close" size={16} />
      </button>
      {hits.length > 0 && (
        <ul className="rel-hits">
          {hits.map((h) => (
            <li key={h.id}>
              <button
                onClick={() => {
                  onAdd(type, h.id);
                  setOpen(false);
                  setQ("");
                }}
              >
                {h.label ?? h.id} <span className="mono muted">{h.id}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
