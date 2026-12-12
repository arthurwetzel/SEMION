import { useState } from "react";
import { api } from "../api";
import { Button, Icon, LangChip, Seal, Skeleton } from "../components/ui";
import { checkText, dominantLang, type Finding } from "../lib/check";
import { COMMON_LANGS, langName, TERM_STATUS } from "../lib/labels";
import { href } from "../lib/router";

const SAMPLE =
  "Das Überdruckventil ist vor jeder Inbetriebnahme zu prüfen. Der zulässige Betriebsdruck steht in der Bedienungsanleitung. Bei einem Schaden gilt der Eigenanteil gemäß Vertrag.";

interface Checked {
  text: string;
  lang: string;
  findings: (Finding & { preferred?: string | null })[];
}

export function CheckView() {
  const [text, setText] = useState("");
  const [lang, setLang] = useState("");
  const [res, setRes] = useState<Checked | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (input = text) => {
    if (!input.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const found = await checkText(input, lang || undefined);
      const l = lang || dominantLang(found) || "de";
      const enriched = await Promise.all(
        found.map(async (f) => {
          if (f.kind !== "flag") return f;
          let pref = f.result.preferred?.text;
          if (!pref) {
            const r = await api.lookup(f.text, l).catch(() => null);
            pref = r?.results.find((x) => x.concept_id === f.result.concept_id)?.preferred?.text;
          }
          return { ...f, preferred: pref ?? null };
        }),
      );
      setRes({ text: input, lang: l, findings: enriched });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const replace = (f: Finding & { preferred?: string | null }) => {
    if (!res || !f.preferred) return;
    const next = res.text.slice(0, f.start) + f.preferred + res.text.slice(f.end);
    setText(next);
    run(next);
  };

  const replaceAll = () => {
    if (!res) return;
    let out = res.text;
    [...res.findings]
      .filter((f) => f.kind === "flag" && f.preferred)
      .sort((a, b) => b.start - a.start)
      .forEach((f) => (out = out.slice(0, f.start) + f.preferred + out.slice(f.end)));
    setText(out);
    run(out);
  };

  const flags = res?.findings.filter((f) => f.kind === "flag") ?? [];
  const known = res?.findings.filter((f) => f.kind === "ok") ?? [];

  return (
    <div className="page">
      <header className="pane-head">
        <div>
          <p className="eyebrow">Antwortprüfung</p>
          <h1 className="h1">Text prüfen</h1>
          <p className="lead-s">Fügen Sie einen Text in beliebiger Sprache ein. SEMIOM markiert verbotene und veraltete Benennungen und schlägt die freigegebene vor.</p>
        </div>
      </header>
      <div className="check-grid">
        <section className="check-input">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={12}
            dir="auto"
            placeholder="Text, Antwort eines KI-Assistenten oder Entwurf einer Anleitung"
            aria-label="Zu prüfender Text"
            onKeyDown={(e) => (e.metaKey || e.ctrlKey) && e.key === "Enter" && run()}
          />
          <div className="ask-tools">
            <label className="select-inline">
              <span>Textsprache</span>
              <select value={lang} onChange={(e) => setLang(e.target.value)}>
                <option value="">automatisch</option>
                {COMMON_LANGS.map((l) => (
                  <option key={l} value={l}>
                    {langName(l)}
                  </option>
                ))}
              </select>
            </label>
            {!text && (
              <Button variant="quiet" size="sm" onClick={() => (setText(SAMPLE), run(SAMPLE))}>
                Beispiel einsetzen
              </Button>
            )}
            <Button variant="primary" icon="check" onClick={() => run()} disabled={busy || !text.trim()}>
              Prüfen
            </Button>
          </div>
        </section>

        <section className="check-result">
          {busy && <Skeleton lines={5} />}
          {error && <div className="alert alert-error">{error}</div>}
          {!busy && !res && !error && (
            <div className="check-placeholder">
              <Icon name="shield" size={28} />
              <p>Das Ergebnis erscheint hier, mit markierten Stellen und Vorschlägen.</p>
            </div>
          )}
          {!busy && res && (
            <>
              <div className="check-summary">
                {flags.length === 0 ? (
                  <Seal ok>Terminologie eingehalten</Seal>
                ) : (
                  <Seal ok={false}>{flags.length === 1 ? "Eine Benennung ist nicht freigegeben" : `${flags.length} Benennungen sind nicht freigegeben`}</Seal>
                )}
                <span className="caption muted">
                  {known.length} freigegebene {known.length === 1 ? "Benennung" : "Benennungen"} erkannt · <LangChip lang={res.lang} />
                </span>
              </div>
              <p className="marked" dir="auto">
                {renderMarked(res.text, res.findings)}
              </p>
              {flags.length > 0 && (
                <ul className="findings">
                  {flags.map((f, i) => (
                    <li key={i}>
                      <span className="finding-old">{f.text}</span>
                      <span className={`term-state term-state-${f.result.match.status}`}>{TERM_STATUS[f.result.match.status]}</span>
                      <Icon name="arrow" size={16} />
                      <span className="finding-new">{f.preferred ?? <em className="muted">keine bevorzugte Benennung in {langName(res.lang)}</em>}</span>
                      <a className="mono link-quiet" href={href({ view: "concepts", id: f.result.concept_id })}>
                        {f.result.concept_id}
                      </a>
                      {f.preferred && (
                        <Button size="sm" onClick={() => replace(f)}>
                          Ersetzen
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {flags.filter((f) => f.preferred).length > 1 && (
                <Button variant="primary" size="sm" onClick={replaceAll}>
                  Alle ersetzen
                </Button>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}

function renderMarked(text: string, findings: Finding[]) {
  const out: React.ReactNode[] = [];
  let pos = 0;
  findings.forEach((f, i) => {
    if (f.start > pos) out.push(text.slice(pos, f.start));
    out.push(
      <mark key={i} className={f.kind === "flag" ? "mark-flag" : "mark-ok"} title={`${f.result.concept_id} · ${TERM_STATUS[f.result.match.status]}`}>
        {text.slice(f.start, f.end)}
      </mark>,
    );
    pos = f.end;
  });
  out.push(text.slice(pos));
  return out;
}
