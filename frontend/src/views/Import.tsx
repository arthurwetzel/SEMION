import { useRef, useState } from "react";
import { api, type ImportResult } from "../api";
import { useData } from "../App";
import { Button, Icon, Seal } from "../components/ui";
import { href } from "../lib/router";

const ACCEPT = ".tbx,.xml,.xlsx,.csv,.tsv,.txt";

export function ImportView() {
  const { bump } = useData();
  const [file, setFile] = useState<File | null>(null);
  const [status, setStatus] = useState<"draft" | "approved">("draft");
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const run = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const r = await api.importFile(file, status);
      setResult(r);
      bump();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page page-narrow">
      <header className="pane-head">
        <div>
          <p className="eyebrow">Wissen verbinden</p>
          <h1 className="h1">Termbank importieren</h1>
          <p className="lead-s">SEMIOM legt je Eintrag ein Konzept mit allen Sprachfassungen an. Jeder Import wird im Ledger gebucht.</p>
        </div>
      </header>

      <div
        className={"dropzone" + (drag ? " drag" : "") + (file ? " has-file" : "")}
        onDragOver={(e) => (e.preventDefault(), setDrag(true))}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          const f = e.dataTransfer.files[0];
          if (f) (setFile(f), setResult(null));
        }}
        onClick={() => input.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && input.current?.click()}
      >
        <input ref={input} type="file" accept={ACCEPT} hidden onChange={(e) => (setFile(e.target.files?.[0] ?? null), setResult(null))} />
        <Icon name={file ? "file" : "import"} size={32} />
        {file ? (
          <>
            <strong>{file.name}</strong>
            <span className="caption muted">{(file.size / 1024).toLocaleString("de-DE", { maximumFractionDigits: 1 })} KB · andere Datei wählen</span>
          </>
        ) : (
          <>
            <strong>Datei hierher ziehen oder auswählen</strong>
            <span className="caption muted">TBX (2008 und 2019), Excel (.xlsx) oder CSV, bis 25 MB</span>
          </>
        )}
      </div>

      <fieldset className="radio-cards">
        <legend className="label-text">Neue Konzepte anlegen als</legend>
        <label className={status === "draft" ? "on" : ""}>
          <input type="radio" name="st" checked={status === "draft"} onChange={() => setStatus("draft")} />
          <strong>Entwurf</strong>
          <span className="caption muted">Empfohlen. Kuratoren geben in der Inbox frei.</span>
        </label>
        <label className={status === "approved" ? "on" : ""}>
          <input type="radio" name="st" checked={status === "approved"} onChange={() => setStatus("approved")} />
          <strong>Freigegeben</strong>
          <span className="caption muted">Nur für bereits geprüfte Termbanken.</span>
        </label>
      </fieldset>

      <div className="row-end">
        <Button variant="primary" icon="import" disabled={!file || busy} onClick={run}>
          {busy ? "Importiert …" : "Importieren"}
        </Button>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {result && (
        <section className="import-result">
          <div className="stats">
            <div className="stat">
              <span className="stat-num">{result.created}</span>
              <span className="caption muted">Konzepte angelegt</span>
            </div>
            <div className="stat">
              <span className="stat-num">{result.skipped}</span>
              <span className="caption muted">übersprungen</span>
            </div>
            <div className="stat">
              <span className="stat-num">{result.warnings.length}</span>
              <span className="caption muted">Hinweise</span>
            </div>
          </div>
          {result.errors.length === 0 ? <Seal ok>Import im Ledger gebucht</Seal> : <Seal ok={false}>{result.errors.length} Fehler</Seal>}
          {[...result.errors, ...result.warnings].length > 0 && (
            <ul className="import-log">
              {result.errors.map((e, i) => (
                <li key={"e" + i} className="log-error">
                  {e}
                </li>
              ))}
              {result.warnings.map((w, i) => (
                <li key={"w" + i}>{w}</li>
              ))}
            </ul>
          )}
          <a className="sm-btn sm-btn-secondary" href={href(status === "draft" ? { view: "inbox" } : { view: "concepts" })}>
            {status === "draft" ? "Zur Kurator-Inbox" : "Zu den Konzepten"}
          </a>
        </section>
      )}
    </div>
  );
}
