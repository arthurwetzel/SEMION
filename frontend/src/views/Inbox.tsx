import { useCallback, useEffect, useMemo, useState } from "react";
import { api, type Concept, type ConceptListItem } from "../api";
import { useData } from "../App";
import { Button, Empty, Icon, Kbd, LangChip, RiskBadge, Skeleton, useToast } from "../components/ui";
import { actorLabel, relTime } from "../lib/labels";
import { go, href } from "../lib/router";
import { Passport } from "./Passport";

interface Item extends ConceptListItem {
  origin?: string;
}

function hints(c: Concept): { ok: boolean; text: string }[] {
  const out: { ok: boolean; text: string }[] = [];
  const langs = Object.keys(c.terms);
  const withPref = langs.filter((l) => c.terms[l].some((t) => t.status === "preferred"));
  out.push({ ok: withPref.length > 0, text: withPref.length ? `Bevorzugte Benennung in ${withPref.length} von ${langs.length} Sprachen` : "Keine bevorzugte Benennung – Freigabe nicht möglich" });
  const missing = langs.filter((l) => !withPref.includes(l));
  if (missing.length && withPref.length) out.push({ ok: false, text: `Ohne bevorzugte Benennung: ${missing.map((m) => m.toUpperCase()).join(", ")}` });
  const defs = Object.keys(c.definitions).length;
  out.push({ ok: defs > 0, text: defs ? `${defs} ${defs === 1 ? "Definition" : "Definitionen"} mit Quelle` : "Noch keine Definition" });
  if (c.risk_class === "kritisch") out.push({ ok: false, text: "Risikoklasse kritisch: Freigabe mit Begründung" });
  return out;
}

export function InboxView() {
  const toast = useToast();
  const { version, bump } = useData();
  const [items, setItems] = useState<Item[] | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [concept, setConcept] = useState<Concept | null>(null);
  const [reason, setReason] = useState("Fachlich geprüft");
  const [done, setDone] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api
      .list({ status: "draft", lang: localStorage.getItem("semion.lang") || "de" })
      .then(async (r) => {
        const withOrigin = await Promise.all(
          r.items.map((it) =>
            api
              .history(it.id)
              .then((h) => ({ ...it, origin: h.events[0]?.actor }))
              .catch(() => it as Item),
          ),
        );
        setItems(withOrigin);
        setSel((s) => (s && withOrigin.some((i) => i.id === s) ? s : (withOrigin[0]?.id ?? null)));
      })
      .catch(() => setItems([]));
  }, [version]);

  useEffect(() => {
    setConcept(null);
    if (sel) api.get(sel).then(setConcept).catch(() => setConcept(null));
  }, [sel, version]);

  const idx = items?.findIndex((i) => i.id === sel) ?? -1;
  const next = useCallback(
    (d = 1) => {
      if (!items?.length) return;
      const k = Math.min(Math.max(idx + d, 0), items.length - 1);
      setSel(items[k].id);
    },
    [items, idx],
  );

  const decide = useCallback(
    async (status: "approved" | "retired") => {
      if (!sel || busy) return;
      setBusy(true);
      try {
        await api.setStatus(sel, status, reason || (status === "approved" ? "Fachlich geprüft" : "Abgelehnt"));
        toast(status === "approved" ? `${sel} freigegeben.` : `${sel} abgelehnt und stillgelegt.`);
        setDone((d) => d + 1);
        const rest = items!.filter((i) => i.id !== sel);
        const nextId = rest[Math.min(idx, rest.length - 1)]?.id ?? null;
        setItems(rest);
        setSel(nextId);
        setReason("Fachlich geprüft");
        bump();
      } catch (e) {
        toast((e as Error).message, "error");
      } finally {
        setBusy(false);
      }
    },
    [sel, busy, reason, items, idx, toast, bump],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (["INPUT", "TEXTAREA", "SELECT"].includes(tag) || e.metaKey || e.ctrlKey) return;
      if (e.key === "j" || e.key === "ArrowDown") (e.preventDefault(), next(1));
      if (e.key === "k" || e.key === "ArrowUp") (e.preventDefault(), next(-1));
      if (e.key === "f") decide("approved");
      if (e.key === "x") decide("retired");
      if (e.key === "e" && sel) go({ view: "concepts", id: sel });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [next, decide, sel]);

  const h = useMemo(() => (concept ? hints(concept) : []), [concept]);
  const total = (items?.length ?? 0) + done;

  return (
    <div className="split split-inbox">
      <section className="list-pane">
        <header className="pane-head">
          <div>
            <p className="eyebrow">Die Maschine schlägt vor, der Mensch gibt frei</p>
            <h1 className="h1">Kurator-Inbox</h1>
          </div>
        </header>
        {items && total > 0 && (
          <div className="progress" aria-label={`${done} von ${total} entschieden`}>
            <div className="progress-bar">
              <span style={{ width: `${(done / total) * 100}%` }} />
            </div>
            <span className="caption muted">
              {items.length} offen{done ? ` · ${done} entschieden` : ""}
            </span>
          </div>
        )}
        {!items && <Skeleton lines={6} />}
        {items && items.length === 0 && (
          <Empty title="Alles entschieden." action={<a className="sm-btn sm-btn-secondary" href={href({ view: "import" })}>Termbank importieren</a>}>
            Neue Vorschläge aus Importen und der Dokumentanalyse erscheinen hier als Entwurf.
          </Empty>
        )}
        {items && items.length > 0 && (
          <ul className="inbox-list">
            {items.map((it) => (
              <li key={it.id}>
                <button className={"inbox-item" + (it.id === sel ? " active" : "")} onClick={() => setSel(it.id)}>
                  <span className={"origin origin-" + (it.origin === "ki-vorschlag" ? "ai" : "import")}>
                    {it.origin === "ki-vorschlag" && <Icon name="sparkle" size={13} />}
                    {actorLabel(it.origin ?? "–")}
                  </span>
                  <span className="inbox-label" dir="auto">
                    {it.label ?? it.id}
                  </span>
                  <span className="concept-row-meta">
                    <span className="mono">{it.id}</span>
                    {it.subject_field && <span>{it.subject_field}</span>}
                    <span>{relTime(it.updated_at)}</span>
                  </span>
                  <RiskBadge risk={it.risk_class} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="shortcuts caption muted">
          <Kbd>J</Kbd>
          <Kbd>K</Kbd> wechseln · <Kbd>F</Kbd> freigeben · <Kbd>X</Kbd> ablehnen · <Kbd>E</Kbd> bearbeiten
        </p>
      </section>

      <section className="detail-pane">
        {sel && (
          <>
            <div className="decision">
              <div className="decision-hints">
                {h.map((x, i) => (
                  <span key={i} className={"hint " + (x.ok ? "hint-ok" : "hint-warn")}>
                    <Icon name={x.ok ? "check" : "flag"} size={14} />
                    {x.text}
                  </span>
                ))}
              </div>
              <div className="decision-row">
                <input className="reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Begründung für das Ledger" aria-label="Begründung" />
                <Button variant="quiet" icon="retire" size="sm" onClick={() => decide("retired")} disabled={busy}>
                  Ablehnen
                </Button>
                <Button size="sm" icon="edit" onClick={() => go({ view: "concepts", id: sel })}>
                  Bearbeiten
                </Button>
                <Button variant="primary" icon="check" size="sm" onClick={() => decide("approved")} disabled={busy}>
                  Freigeben
                </Button>
              </div>
            </div>
            {concept && (
              <div className="inbox-langs">
                {Object.keys(concept.terms).map((l) => (
                  <LangChip key={l} lang={l} />
                ))}
              </div>
            )}
            <Passport id={sel} compact />
          </>
        )}
      </section>
    </div>
  );
}
