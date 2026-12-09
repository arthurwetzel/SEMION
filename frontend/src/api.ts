export type TermStatus = "preferred" | "admitted" | "deprecated" | "forbidden";

export interface Term {
  id: string;
  lang: string;
  text: string;
  status: TermStatus;
  part_of_speech?: string | null;
  context?: string | null;
  source?: string | null;
}

export interface Concept {
  id: string;
  status: "draft" | "approved" | "retired";
  subject_field: string | null;
  note: string | null;
  risk_class: string;
  owner: string | null;
  external_id: string | null;
  created_at: string | null;
  updated_at: string | null;
  ledger_seq: number;
  terms: Record<string, Term[]>;
  definitions: Record<string, { text: string; source?: string | null }>;
  relations: { type: string; target_id: string }[];
  as_of?: { valid_at: string | null; known_at: string | null };
}

export interface ConceptListItem {
  id: string;
  status: string;
  subject_field: string | null;
  risk_class: string;
  updated_at: string;
  label: string | null;
}

export interface LedgerEvent {
  seq: number;
  event_type: string;
  payload: Record<string, unknown>;
  valid_from: string;
  recorded_at: string;
  actor: string;
  reason: string | null;
  hash: string;
}

const BASE = "/api";

function headers(extra: Record<string, string> = {}): Record<string, string> {
  const user = localStorage.getItem("semion.user") || "kurator";
  return { "X-Semion-User": user, ...extra };
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(BASE + path, {
    ...init,
    headers: { ...headers(), ...(init.headers as Record<string, string> | undefined) },
  });
  if (!res.ok) {
    let detail = res.statusText;
    try {
      const body = await res.json();
      detail = body.detail ?? JSON.stringify(body);
    } catch {
      /* Antwort ohne JSON */
    }
    throw new Error(typeof detail === "string" ? detail : JSON.stringify(detail));
  }
  return res.json() as Promise<T>;
}

const json = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export const api = {
  list: (q: string, lang: string, status: string) => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (lang) p.set("lang", lang);
    if (status) p.set("status", status);
    p.set("limit", "200");
    return request<{ total: number; items: ConceptListItem[] }>(`/concepts?${p}`);
  },
  get: (id: string, validAt?: string) =>
    request<Concept>(
      `/concepts/${encodeURIComponent(id)}` + (validAt ? `?valid_at=${encodeURIComponent(validAt)}` : ""),
    ),
  history: (id: string) =>
    request<{ events: LedgerEvent[] }>(`/concepts/${encodeURIComponent(id)}/history`),
  addTerm: (id: string, term: { lang: string; text: string; status: TermStatus }) =>
    request<Concept>(`/concepts/${encodeURIComponent(id)}/terms`, json(term)),
  patchTerm: (id: string, termId: string, changes: Partial<Term> & { reason?: string }) =>
    request<Concept>(`/concepts/${encodeURIComponent(id)}/terms/${termId}`, {
      ...json(changes),
      method: "PATCH",
    }),
  setStatus: (id: string, status: string, reason: string) =>
    request<Concept>(`/concepts/${encodeURIComponent(id)}/status`, json({ status, reason })),
  create: (body: unknown) => request<Concept>(`/concepts`, json(body)),
  importFile: (file: File, status: string) => {
    const fd = new FormData();
    fd.append("file", file);
    return request<{ created: number; skipped: number; warnings: string[]; errors: string[] }>(
      `/import?status=${status}`,
      { method: "POST", body: fd },
    );
  },
  verify: () => request<{ ok: boolean; events: number; head?: string }>(`/ledger/verify`),
};
