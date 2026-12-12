import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { ConceptStatus, TermStatus } from "../api";
import { CONCEPT_STATUS, RISK, TERM_STATUS, langName } from "../lib/labels";

/* ---------- Logo ---------- */

export function Wordmark({ reversed = false, height = 22 }: { reversed?: boolean; height?: number }) {
  const ink = reversed ? "var(--on-deep)" : "var(--deep)";
  return (
    <svg viewBox="-6 0 296 72" height={height} role="img" aria-label="SEMIOM" className="wordmark">
      <g fill="none" stroke={ink} strokeWidth="7" strokeLinecap="round" strokeLinejoin="round">
        <path d="M32 22 A14 14 0 1 0 18 36 A14 14 0 1 1 4 50" />
        <path d="M78 8 H54 V64 H78 M54 36 H74" />
        <path d="M100 64 V8 L119 40 L138 8 V64" />
        <path d="M160 8 V64" />
        <ellipse cx="204" cy="36" rx="22" ry="28" />
        <path d="M246 64 V8 L265 40 L284 8 V64" />
      </g>
      <circle cx="32" cy="22" r="5" fill="#F2A33A" />
      <circle cx="4" cy="50" r="5" fill="#F2A33A" />
    </svg>
  );
}

export function Mark({ size = 28, reversed = false }: { size?: number; reversed?: boolean }) {
  return (
    <svg viewBox="0 0 64 72" width={size} height={(size * 72) / 64} role="img" aria-label="SEMIOM">
      <g transform="translate(14 0)">
        <path
          d="M32 22 A14 14 0 1 0 18 36 A14 14 0 1 1 4 50"
          fill="none"
          stroke={reversed ? "var(--on-deep)" : "var(--deep)"}
          strokeWidth="7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="32" cy="22" r="5" fill="#F2A33A" />
        <circle cx="4" cy="50" r="5" fill="#F2A33A" />
      </g>
    </svg>
  );
}

/* ---------- Icons (Strich, 1.75px) ---------- */

const ICONS: Record<string, string> = {
  ask: "M4 5h16v10H9l-5 4z",
  concepts: "M12 9.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM5 3.5a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM19 3.5a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM5 16.5a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM19 16.5a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM6.5 6.8l3.6 3.4M17.5 6.8l-3.6 3.4M6.5 17.2l3.6-3.4M17.5 17.2l-3.6-3.4",
  inbox: "M3 13l3-8h12l3 8v6H3zM3 13h5l1 3h6l1-3h5",
  check: "M4 12.5l5 5L20 6.5",
  checkdoc: "M6 3h9l4 4v14H6zM15 3v4h4M9 14l2 2 4-4",
  import: "M12 3v12M7 10l5 5 5-5M4 19h16",
  search: "M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14zM20 20l-4-4",
  plus: "M12 5v14M5 12h14",
  close: "M6 6l12 12M18 6L6 18",
  arrow: "M5 12h14M13 6l6 6-6 6",
  back: "M19 12H5M11 6l-6 6 6 6",
  sun: "M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
  moon: "M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z",
  shield: "M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z",
  clock: "M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM12 7v5l3 2",
  flag: "M12 4v10M12 18v.5",
  edit: "M4 20h4L19 9l-4-4L4 16zM14 6l4 4",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  sparkle: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z",
  file: "M6 3h9l4 4v14H6zM15 3v4h4",
  retire: "M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13",
  keyboard: "M3 6h18v12H3zM7 10h.01M11 10h.01M15 10h.01M7 14h10",
  chevron: "M9 6l6 6-6 6",
  user: "M12 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM4 21a8 8 0 0 1 16 0",
};

export function Icon({ name, size = 18, className }: { name: keyof typeof ICONS | string; size?: number; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      aria-hidden="true"
      className={"icon " + (className ?? "")}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={ICONS[name] ?? ""} />
    </svg>
  );
}

/* ---------- Sprache, Status, Siegel ---------- */

export function LangChip({ lang, from, title }: { lang: string; from?: string; title?: string }) {
  const label = from ? `${from.toUpperCase()} → ${lang.toUpperCase()}` : lang.toUpperCase();
  return (
    <span className="sm-chip" title={title ?? (from ? `${langName(from)} → ${langName(lang)}` : langName(lang))}>
      {from && <span className="sm-chip-dot" />}
      {label}
    </span>
  );
}

export function TermState({ status }: { status: TermStatus }) {
  return <span className={`term-state term-state-${status}`}>{TERM_STATUS[status]}</span>;
}

export function StatusBadge({ status }: { status: ConceptStatus }) {
  return (
    <span className={`badge badge-${status}`}>
      <span className="badge-dot" aria-hidden="true" />
      {CONCEPT_STATUS[status]}
    </span>
  );
}

export function RiskBadge({ risk }: { risk: string }) {
  if (risk === "standard") return null;
  return <span className={`risk risk-${risk}`}>Risiko {RISK[risk] ?? risk}</span>;
}

export function Seal({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <span className={"sm-seal" + (ok ? "" : " sm-seal-flag")} role="status">
      <svg viewBox="0 0 16 16" aria-hidden="true">
        {ok ? <path d="M3 8.5l3.2 3.2L13 4.8" /> : <path d="M8 3v6M8 12.2v.1" />}
      </svg>
      {children}
    </span>
  );
}

/* ---------- Grundelemente ---------- */

type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "quiet" | "danger";
  icon?: string;
  size?: "md" | "sm";
};

export function Button({ variant = "secondary", icon, size = "md", className, children, ...rest }: BtnProps) {
  return (
    <button className={`sm-btn sm-btn-${variant} sm-btn-${size} ${className ?? ""}`} {...rest}>
      {icon && <Icon name={icon} size={size === "sm" ? 16 : 18} />}
      {children}
    </button>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <Mark size={36} />
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function Skeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div className="skeleton" aria-busy="true" aria-label="Wird geladen">
      {Array.from({ length: lines }, (_, i) => (
        <span key={i} style={{ width: `${90 - i * 17}%` }} />
      ))}
    </div>
  );
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    ref.current?.querySelector<HTMLElement>("input, textarea, select, button")?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={"modal" + (wide ? " modal-wide" : "")} role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <header className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Schließen">
            <Icon name="close" />
          </button>
        </header>
        {children}
      </div>
    </div>
  );
}

/* ---------- Meldungen ---------- */

interface Toast {
  id: number;
  text: string;
  kind: "ok" | "error";
}
const ToastCtx = createContext<(text: string, kind?: "ok" | "error") => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((text: string, kind: "ok" | "error" = "ok") => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === "error" ? 7000 : 3500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.kind}`}>
            <Icon name={t.kind === "ok" ? "check" : "flag"} size={16} />
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export const useToast = () => useContext(ToastCtx);
