import { useEffect, useRef, useState } from "react";
import { Empty, Icon, LangChip, Seal, Skeleton, StatusBadge } from "../components/ui";
import { answerQuestion, pickTerm, type Answer } from "../lib/answer";
import { COMMON_LANGS, isRtl, langName } from "../lib/labels";
import { go, href } from "../lib/router";

const EXAMPLES = [
  { q: "Qual è il termine di preavviso del contratto quadro?", lang: "it" },
  { q: "Wann muss ein Überdruckventil geprüft werden?", lang: "de" },
  { q: "What is the deductible for property insurance?", lang: "en" },
  { q: "Que contient la notice d'utilisation ?", lang: "fr" },
];

const RECENT_KEY = "semiom.recent";

export function AskView({ initial }: { initial?: string }) {
  const [q, setQ] = useState(initial ?? "");
  const [lang, setLang] = useState("");
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recent, setRecent] = useState<string[]>(() => JSON.parse(localStorage.getItem(RECENT_KEY) || "[]"));
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const ask = async (question: string) => {
    const text = question.trim();
    if (!text) return;
    setBusy(true);
    setError(null);
    try {
      const a = await answerQuestion(text, lang || null);
      setAnswer(a);
      const next = [text, ...recent.filter((r) => r !== text)].slice(0, 5);
      setRecent(next);
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      if (window.location.hash !== href({ view: "ask", q: text })) history.replaceState(null, "", href({ view: "ask", q: text }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (initial) {
      setQ(initial);
      ask(initial);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial]);

  const hasResult = Boolean(answer || busy || error);

  return (
    <div className={"ask" + (hasResult ? " ask-has-result" : "")}>
      <section className="ask-hero">
        {!hasResult && (
          <>
            <p className="eyebrow">Bedeutungsschicht</p>
            <h1 className="display">
              Daten in jeder Sprache,
              <br />
              <span className="accent">mit einer Bedeutung.</span>
            </h1>
            <p className="lead">Fragen Sie in Ihrer Sprache. SEMIOM antwortet mit freigegebenen Benennungen, nennt die Quelle und prüft die Terminologie.</p>
          </>
        )}
        <form
          className="ask-box"
          onSubmit={(e) => {
            e.preventDefault();
            ask(q);
          }}
        >
          <textarea
            ref={inputRef}
            rows={hasResult ? 1 : 2}
            value={q}
            dir="auto"
            placeholder="Ihre Frage, in jeder Sprache"
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                ask(q);
              }
            }}
            aria-label="Frage"
          />
          <div className="ask-tools">
            <label className="select-inline">
              <span>Antwortsprache</span>
              <select value={lang} onChange={(e) => setLang(e.target.value)}>
                <option value="">wie die Frage</option>
                {COMMON_LANGS.map((l) => (
                  <option key={l} value={l}>
                    {langName(l)}
                  </option>
                ))}
              </select>
            </label>
            <button className="sm-btn sm-btn-primary" disabled={busy || !q.trim()}>
              {busy ? "Sucht …" : "Fragen"}
              <Icon name="arrow" size={18} />
            </button>
          </div>
        </form>
        {!hasResult && (
          <div className="examples">
            <span className="label-text">Beispiele</span>
            {EXAMPLES.map((ex) => (
              <button
                key={ex.q}
                className="example"
                onClick={() => {
                  setQ(ex.q);
                  ask(ex.q);
                }}
              >
                <LangChip lang={ex.lang} />
                <span dir="auto">{ex.q}</span>
              </button>
            ))}
            {recent.length > 0 && (
              <>
                <span className="label-text">Zuletzt gefragt</span>
                {recent.map((r) => (
                  <button key={r} className="example example-quiet" onClick={() => (setQ(r), ask(r))}>
                    <Icon name="clock" size={16} />
                    <span dir="auto">{r}</span>
                  </button>
                ))}
              </>
            )}
          </div>
        )}
      </section>

      {busy && (
        <div className="answer-card">
          <Skeleton lines={4} />
        </div>
      )}
      {error && !busy && <div className="alert alert-error">{error}</div>}
      {answer && !busy && <AnswerCard a={answer} onNew={() => (setAnswer(null), setQ(""), history.replaceState(null, "", href({ view: "ask" })), inputRef.current?.focus())} />}
    </div>
  );
}

function AnswerCard({ a, onNew }: { a: Answer; onNew: () => void }) {
  const rtl = isRtl(a.lang);
  if (a.mode === "concept-core" && a.concepts.length === 0) {
    return (
      <Empty title="Zu dieser Frage kennt SEMIOM noch kein Konzept." action={<a className="sm-btn sm-btn-secondary" href={href({ view: "concepts" })}>Konzepte ansehen</a>}>
        Die Frage enthält keine Benennung aus der freigegebenen Terminologie. Legen Sie ein Konzept an oder importieren Sie eine Termbank.
      </Empty>
    );
  }
  return (
    <article className="answer-card" lang={a.lang} dir={rtl ? "rtl" : "ltr"}>
      <header className="answer-head">
        <p className="answer-q" dir="auto">
          {a.question}
        </p>
        <div className="answer-meta">
          <span className="muted">Antwort auf {langName(a.lang)}</span>
          <LangChip lang={a.lang} />
        </div>
      </header>

      {a.text && (
        <p className="answer-text" dir="auto">
          {a.text}
        </p>
      )}

      {a.concepts.map((c) => (
        <section key={c.concept.id} className="answer-concept">
          <div className="answer-concept-head">
            <h2 dir="auto">{c.label}</h2>
            <a className="mono link-quiet" href={href({ view: "concepts", id: c.concept.id })}>
              {c.concept.id}
            </a>
            <StatusBadge status={c.concept.status} />
          </div>
          {c.definition ? (
            <p className="answer-text" dir="auto">
              {c.definition.text}
              {c.definitionCrossLang && (
                <span className="cross-note">
                  {" "}
                  <LangChip lang={c.definition.lang} /> Definition liegt auf {langName(c.definition.lang)} vor.
                </span>
              )}
            </p>
          ) : (
            <p className="muted">Für dieses Konzept ist noch keine Definition hinterlegt.</p>
          )}
          <div className="answer-langs" dir="ltr">
            {Object.keys(c.concept.terms)
              .sort()
              .map((l) => {
                const t = pickTerm(c.concept, l);
                return t ? (
                  <span key={l} className="term-pill" title={langName(l)}>
                    <span className="mono">{l.toUpperCase()}</span>
                    <span dir="auto">{t.text}</span>
                  </span>
                ) : null;
              })}
          </div>
        </section>
      ))}

      {a.sources.length > 0 && (
        <div className="sm-sources">
          <span className="label-text">Quellen</span>
          {a.sources.map((s, i) => (
            <div className="sm-source" key={i}>
              {s.conceptId ? (
                <a className="link-quiet" href={href({ view: "concepts", id: s.conceptId })}>
                  <Icon name="link" size={14} /> {s.title}
                </a>
              ) : (
                <span>
                  <Icon name="file" size={14} /> {s.title}
                </span>
              )}
              {s.lang && <LangChip lang={s.lang} />}
            </div>
          ))}
        </div>
      )}

      <footer className="answer-foot">
        {a.flags.length === 0 ? (
          <Seal ok>Geprüft: Terminologie eingehalten</Seal>
        ) : (
          <div className="flag-list">
            <Seal ok={false}>
              {a.flags.length === 1 ? "Eine Benennung ist nicht freigegeben" : `${a.flags.length} Benennungen sind nicht freigegeben`}
            </Seal>
            {a.flags.map((f, i) => (
              <span key={i} className="flag-detail">
                „{f.text}“ ist {f.result.match.status === "forbidden" ? "verboten" : "veraltet"}
                {f.result.concept_id && (
                  <>
                    {" – "}bevorzugt:{" "}
                    <button className="link-btn" onClick={() => go({ view: "concepts", id: f.result.concept_id })}>
                      {a.concepts.find((c) => c.concept.id === f.result.concept_id)?.label ?? f.result.concept_id}
                    </button>
                  </>
                )}
              </span>
            ))}
          </div>
        )}
        <button className="sm-btn sm-btn-quiet sm-btn-sm" onClick={onNew}>
          Neue Frage
        </button>
      </footer>
      {a.mode === "concept-core" && (
        <p className="source-note" dir="ltr">
          Antwort aus dem Konzeptkern. Antworten aus Dokumenten des Contentpools folgen mit der Antwortschicht.
        </p>
      )}
    </article>
  );
}
