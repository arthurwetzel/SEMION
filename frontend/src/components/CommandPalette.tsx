import { useEffect, useState } from "react";
import { api, type ConceptListItem } from "../api";
import { go, type Route } from "../lib/router";
import { Icon, LangChip, StatusBadge } from "./ui";

interface Item {
  key: string;
  label: string;
  hint?: string;
  icon: string;
  route: Route;
  concept?: ConceptListItem;
}

const ACTIONS: Item[] = [
  { key: "a", label: "Frage stellen", icon: "ask", route: { view: "ask" } },
  { key: "c", label: "Alle Konzepte", icon: "concepts", route: { view: "concepts" } },
  { key: "i", label: "Kurator-Inbox öffnen", icon: "inbox", route: { view: "inbox" } },
  { key: "p", label: "Text prüfen", icon: "checkdoc", route: { view: "check" } },
  { key: "t", label: "Termbank importieren", icon: "import", route: { view: "import" } },
];

export function CommandPalette({ onClose }: { onClose: () => void }) {
  const [q, setQ] = useState("");
  const [concepts, setConcepts] = useState<ConceptListItem[]>([]);
  const [idx, setIdx] = useState(0);
  const lang = localStorage.getItem("semion.lang") || "de";

  useEffect(() => {
    if (!q.trim()) {
      setConcepts([]);
      return;
    }
    const t = setTimeout(() => {
      api
        .list({ q: q.trim(), lang, limit: 8 })
        .then((r) => setConcepts(r.items))
        .catch(() => setConcepts([]));
    }, 120);
    return () => clearTimeout(t);
  }, [q, lang]);

  const ql = q.trim().toLowerCase();
  const items: Item[] = [
    ...concepts.map((c) => ({
      key: c.id,
      label: c.label ?? c.id,
      hint: c.id,
      icon: "concepts",
      route: { view: "concepts", id: c.id } as Route,
      concept: c,
    })),
    ...(ql ? [{ key: "ask-q", label: `„${q.trim()}“ fragen`, icon: "ask", route: { view: "ask", q: q.trim() } as Route }] : []),
    ...ACTIONS.filter((a) => !ql || a.label.toLowerCase().includes(ql)),
  ];

  useEffect(() => setIdx(0), [q, concepts.length]);

  const choose = (it: Item) => {
    go(it.route);
    onClose();
  };

  return (
    <div className="overlay overlay-top" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Suchen und springen">
        <div className="palette-input">
          <Icon name="search" />
          <input
            autoFocus
            value={q}
            placeholder="Konzept in beliebiger Sprache suchen oder Aktion wählen"
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setIdx((i) => Math.min(i + 1, items.length - 1));
              }
              if (e.key === "ArrowUp") {
                e.preventDefault();
                setIdx((i) => Math.max(i - 1, 0));
              }
              if (e.key === "Enter" && items[idx]) choose(items[idx]);
            }}
          />
        </div>
        <ul className="palette-list" role="listbox">
          {items.map((it, i) => (
            <li key={it.key} role="option" aria-selected={i === idx}>
              <button className={i === idx ? "active" : ""} onMouseEnter={() => setIdx(i)} onClick={() => choose(it)}>
                <Icon name={it.icon} size={16} />
                <span className="palette-label">{it.label}</span>
                {it.concept && <StatusBadge status={it.concept.status} />}
                {it.hint && <span className="mono muted">{it.hint}</span>}
              </button>
            </li>
          ))}
          {items.length === 0 && <li className="palette-empty">Kein Treffer.</li>}
        </ul>
        <footer className="palette-foot">
          <span>
            <LangChip lang={lang} /> Anzeigesprache
          </span>
          <span>↑↓ wählen · Enter öffnen · Esc schließen</span>
        </footer>
      </div>
    </div>
  );
}
