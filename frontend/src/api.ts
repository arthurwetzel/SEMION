export type TermStatus = "preferred" | "admitted" | "deprecated" | "forbidden";
export type ConceptStatus = "draft" | "approved" | "retired";

export interface Term {
  id: string;
  lang: string;
  text: string;
  status: TermStatus;
  part_of_speech?: string | null;
  context?: string | null;
  source?: string | null;
}

export interface Definition {
  text: string;
  source?: string | null;
}

export interface Concept {
  id: string;
  status: ConceptStatus;
  subject_field: string | null;
  note: string | null;
  risk_class: string;
  owner: string | null;
  external_id: string | null;
  created_at: string | null;
  updated_at: string | null;
  ledger_seq: number;
  terms: Record<string, Term[]>;
  definitions: Record<string, Definition>;
  relations: { type: string; target_id: string }[];
  as_of?: { valid_at: string | null; known_at: string | null };
}

export interface ConceptListItem {
  id: string;
  status: ConceptStatus;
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

export interface LookupResult {
  concept_id: string;
  concept_status: ConceptStatus;
  match: { text: string; lang: string; status: TermStatus; exact: boolean; score: number };
  warning: string | null;
  preferred?: { text: string; lang: string } | null;
}

export interface ImportResult {
  created: number;
  skipped: number;
  warnings: string[];
  errors: string[];
}

/** Antwort der künftigen Antwortschicht (POST /ask). Bis dahin baut die Oberfläche
 *  die Antwortkarte aus dem Konzeptkern, siehe lib/answer.ts. */
export interface AskResponse {
  answer: string;
  lang: string;
  sources: { title: string; locator?: string | null; lang: string; source_lang?: string | null }[];
  check: { ok: boolean; findings: string[] };
}

const BASE = "/api";

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

export function currentUser(): string {
  return localStorage.getItem("semion.user") || "kurator";
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      ...init,
      headers: { "X-Semion-User": currentUser(), ...(init.headers as Record<string, string> | undefined) },
    });
  } catch {
    throw new ApiError("Der Server ist nicht erreichbar.", 0);
  }
  if (!res.ok) {
    let detail: unknown = res.statusText;
    try {
      const body = await res.json();
      detail = body.detail ?? body;
    } catch {
      /* Antwort ohne JSON */
    }
    if (Array.isArray(detail)) detail = detail.map((d) => d?.msg ?? JSON.stringify(d)).join("; ");
    throw new ApiError(typeof detail === "string" ? detail : JSON.stringify(detail), res.status);
  }
  return res.json() as Promise<T>;
}

const send = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

const enc = encodeURIComponent;

export const api = {
  health: () => request<{ status: string }>(`/health`),
  list: (opts: { q?: string; lang?: string; status?: string; limit?: number }) => {
    const p = new URLSearchParams();
    if (opts.q) p.set("q", opts.q);
    if (opts.lang) p.set("lang", opts.lang);
    if (opts.status) p.set("status", opts.status);
    p.set("limit", String(opts.limit ?? 200));
    return request<{ total: number; items: ConceptListItem[] }>(`/concepts?${p}`);
  },
  get: (id: string, validAt?: string) =>
    request<Concept>(`/concepts/${enc(id)}` + (validAt ? `?valid_at=${enc(validAt)}` : "")),
  history: (id: string) => request<{ events: LedgerEvent[] }>(`/concepts/${enc(id)}/history`),
  create: (body: {
    subject_field?: string | null;
    risk_class?: string;
    terms: { lang: string; text: string; status: TermStatus }[];
    definitions?: { lang: string; text: string; source?: string | null }[];
    reason?: string;
  }) => request<Concept>(`/concepts`, send("POST", body)),
  addTerm: (id: string, term: { lang: string; text: string; status: TermStatus }) =>
    request<Concept>(`/concepts/${enc(id)}/terms`, send("POST", term)),
  patchTerm: (id: string, termId: string, changes: Partial<Term> & { reason?: string }) =>
    request<Concept>(`/concepts/${enc(id)}/terms/${enc(termId)}`, send("PATCH", changes)),
  removeTerm: (id: string, termId: string) =>
    request<Concept>(`/concepts/${enc(id)}/terms/${enc(termId)}`, { method: "DELETE" }),
  putDefinition: (id: string, lang: string, body: { text: string; source?: string | null; reason?: string }) =>
    request<Concept>(`/concepts/${enc(id)}/definitions/${enc(lang)}`, send("PUT", body)),
  setStatus: (id: string, status: ConceptStatus, reason?: string) =>
    request<Concept>(`/concepts/${enc(id)}/status`, send("POST", { status, reason: reason || null })),
  addRelation: (id: string, type: string, target_id: string) =>
    request<Concept>(`/concepts/${enc(id)}/relations`, send("POST", { type, target_id })),
  lookup: (text: string, targetLang?: string) => {
    const p = new URLSearchParams({ text });
    if (targetLang) p.set("target_lang", targetLang);
    return request<{ query: string; target_lang: string | null; results: LookupResult[] }>(`/lookup?${p}`);
  },
  importFile: (file: File, status: "draft" | "approved") => {
    const fd = new FormData();
    fd.append("file", file);
    return request<ImportResult>(`/import?status=${status}`, { method: "POST", body: fd });
  },
  verify: () => request<{ ok: boolean; events: number; head?: string }>(`/ledger/verify`),
  /** Antwortschicht. Liefert null, solange der Server /ask noch nicht anbietet. */
  ask: async (question: string, lang?: string): Promise<AskResponse | null> => {
    try {
      return await request<AskResponse>(`/ask`, send("POST", { question, lang }));
    } catch (e) {
      if (e instanceof ApiError && (e.status === 404 || e.status === 405)) return null;
      throw e;
    }
  },
};
