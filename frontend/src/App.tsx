import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api, currentUser } from "./api";
import { CommandPalette } from "./components/CommandPalette";
import { Icon, Kbd, ToastProvider, Wordmark } from "./components/ui";
import { href, useRoute, type Route } from "./lib/router";
import { AskView } from "./views/Ask";
import { CheckView } from "./views/Check";
import { ConceptsView } from "./views/Concepts";
import { ImportView } from "./views/Import";
import { InboxView } from "./views/Inbox";

/** Zähler, den Ansichten nach Änderungen erhöhen, damit Listen und Zähler neu laden. */
const DataCtx = createContext<{ version: number; bump: () => void }>({ version: 0, bump: () => {} });
export const useData = () => useContext(DataCtx);

const NAV: { route: Route; label: string; icon: string; key: string }[] = [
  { route: { view: "ask" }, label: "Fragen", icon: "ask", key: "1" },
  { route: { view: "concepts" }, label: "Konzepte", icon: "concepts", key: "2" },
  { route: { view: "inbox" }, label: "Kurator-Inbox", icon: "inbox", key: "3" },
  { route: { view: "check" }, label: "Text prüfen", icon: "checkdoc", key: "4" },
  { route: { view: "import" }, label: "Import", icon: "import", key: "5" },
];

function useTheme() {
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    const saved = localStorage.getItem("semion.theme");
    if (saved === "light" || saved === "dark") return saved;
    return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("semion.theme", theme);
  }, [theme]);
  return [theme, () => setTheme((t) => (t === "light" ? "dark" : "light"))] as const;
}

export default function App() {
  const route = useRoute();
  const [theme, toggleTheme] = useTheme();
  const [version, setVersion] = useState(0);
  const bump = useCallback(() => setVersion((v) => v + 1), []);
  const [drafts, setDrafts] = useState<number | null>(null);
  const [ledger, setLedger] = useState<{ ok: boolean; events: number } | null | "offline">(null);
  const [palette, setPalette] = useState(false);
  const [user, setUser] = useState(currentUser);

  useEffect(() => {
    api
      .list({ status: "draft", limit: 1 })
      .then((r) => setDrafts(r.total))
      .catch(() => setDrafts(null));
    api
      .verify()
      .then((r) => setLedger(r))
      .catch(() => setLedger("offline"));
  }, [version]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((p) => !p);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const changeUser = () => {
    const next = window.prompt("Angemeldet als (wird bis zur Anmeldung per OIDC im Ledger als Akteur gebucht):", user);
    if (next && next.trim()) {
      localStorage.setItem("semion.user", next.trim());
      setUser(next.trim());
    }
  };

  return (
    <ToastProvider>
      <DataCtx.Provider value={{ version, bump }}>
        <div className="shell">
          <aside className="side">
            <a className="side-brand" href={href({ view: "ask" })} aria-label="SEMION Startseite">
              <Wordmark reversed height={20} />
            </a>
            <button className="side-search" onClick={() => setPalette(true)}>
              <Icon name="search" size={16} />
              <span>Suchen und springen</span>
              <Kbd>⌘K</Kbd>
            </button>
            <nav className="side-nav" aria-label="Hauptnavigation">
              {NAV.map((n) => {
                const active = route.view === n.route.view;
                return (
                  <a key={n.label} href={href(n.route)} className={"side-link" + (active ? " active" : "")} aria-current={active ? "page" : undefined}>
                    <Icon name={n.icon} />
                    <span>{n.label}</span>
                    {n.route.view === "inbox" && drafts ? <span className="count">{drafts}</span> : null}
                  </a>
                );
              })}
            </nav>
            <div className="side-foot">
              <div className="ledger-state" title="Hash-Kette des Bedeutungs-Ledgers">
                <Icon name="shield" size={16} />
                {ledger === null && <span>Ledger wird geprüft</span>}
                {ledger === "offline" && <span>Server nicht erreichbar</span>}
                {ledger && ledger !== "offline" && (
                  <span>
                    {ledger.ok ? "Ledger intakt" : "Ledger fehlerhaft"} · {ledger.events.toLocaleString("de-DE")} Ereignisse
                  </span>
                )}
              </div>
              <div className="side-row">
                <button className="side-user" onClick={changeUser} title="Akteur wechseln">
                  <span className="avatar">{user.slice(0, 2).toUpperCase()}</span>
                  <span>{user}</span>
                </button>
                <button className="icon-btn on-deep" onClick={toggleTheme} aria-label={theme === "light" ? "Dunkles Thema" : "Helles Thema"}>
                  <Icon name={theme === "light" ? "moon" : "sun"} />
                </button>
              </div>
            </div>
          </aside>
          <main className="main">
            {route.view === "ask" && <AskView initial={route.q} />}
            {route.view === "concepts" && <ConceptsView id={route.id} />}
            {route.view === "inbox" && <InboxView />}
            {route.view === "check" && <CheckView />}
            {route.view === "import" && <ImportView />}
          </main>
          {palette && <CommandPalette onClose={() => setPalette(false)} />}
        </div>
      </DataCtx.Provider>
    </ToastProvider>
  );
}
