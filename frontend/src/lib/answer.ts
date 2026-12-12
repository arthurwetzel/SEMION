import { api, type Concept, type Term } from "../api";
import { checkText, dominantLang, type Finding } from "./check";

export interface AnswerSource {
  title: string;
  lang: string;
  conceptId?: string;
  crossLang?: boolean;
}

export interface AnswerConcept {
  concept: Concept;
  label: string;
  definition: { lang: string; text: string } | null;
  definitionCrossLang: boolean;
}

export interface Answer {
  question: string;
  lang: string;
  mode: "answer-layer" | "concept-core";
  text: string | null;
  concepts: AnswerConcept[];
  sources: AnswerSource[];
  findings: Finding[];
  flags: Finding[];
}

export function pickTerm(c: Concept, lang: string): Term | null {
  const base = lang.split("-")[0];
  const langs = Object.keys(c.terms);
  const pick = langs.find((l) => l === lang) ?? langs.find((l) => l.split("-")[0] === base);
  const pool = pick ? c.terms[pick] : [];
  return pool.find((t) => t.status === "preferred") ?? pool.find((t) => t.status === "admitted") ?? null;
}

export function anyPreferred(c: Concept): Term | null {
  for (const terms of Object.values(c.terms)) {
    const t = terms.find((x) => x.status === "preferred");
    if (t) return t;
  }
  return Object.values(c.terms)[0]?.[0] ?? null;
}

function pickDefinition(c: Concept, lang: string) {
  const base = lang.split("-")[0];
  const entries = Object.entries(c.definitions);
  const same = entries.find(([l]) => l === lang) ?? entries.find(([l]) => l.split("-")[0] === base);
  if (same) return { lang: same[0], text: same[1].text, source: same[1].source, cross: false };
  // nach Bevorzugung: Englisch, Deutsch, dann beliebig
  const other = entries.find(([l]) => l.startsWith("en")) ?? entries.find(([l]) => l.startsWith("de")) ?? entries[0];
  return other ? { lang: other[0], text: other[1].text, source: other[1].source, cross: true } : null;
}

/**
 * Baut eine Antwortkarte. Bietet der Server die Antwortschicht (/ask) an, wird sie genutzt.
 * Sonst antwortet SEMIOM aus dem Konzeptkern: erkannte Konzepte, Definitionen mit Quelle,
 * Benennungen in der Sprache der Frage und das Prüfergebnis der Frage selbst.
 */
export async function answerQuestion(question: string, preferLang: string | null): Promise<Answer> {
  const findings = await checkText(question);
  const lang = preferLang || dominantLang(findings) || "de";
  const flags = findings.filter((f) => f.kind === "flag");

  const layer = await api.ask(question, lang).catch(() => null);
  if (layer) {
    return {
      question,
      lang: layer.lang,
      mode: "answer-layer",
      text: layer.answer,
      concepts: [],
      sources: layer.sources.map((s) => ({
        title: [s.title, s.locator].filter(Boolean).join(", "),
        lang: s.source_lang ?? s.lang,
        crossLang: Boolean(s.source_lang && s.source_lang !== layer.lang),
      })),
      findings,
      flags,
    };
  }

  const ids = [...new Set(findings.map((f) => f.result.concept_id))].slice(0, 4);
  const concepts = await Promise.all(ids.map((id) => api.get(id)));
  const out: AnswerConcept[] = concepts.map((c) => {
    const def = pickDefinition(c, lang);
    return {
      concept: c,
      label: pickTerm(c, lang)?.text ?? anyPreferred(c)?.text ?? c.id,
      definition: def ? { lang: def.lang, text: def.text } : null,
      definitionCrossLang: Boolean(def?.cross),
    };
  });
  const sources: AnswerSource[] = [];
  for (const c of concepts) {
    const def = pickDefinition(c, lang);
    if (def?.source) sources.push({ title: def.source, lang: def.lang, crossLang: def.cross });
    sources.push({ title: `Konzeptpass ${c.id}`, lang: "", conceptId: c.id });
  }
  return { question, lang, mode: "concept-core", text: null, concepts: out, sources, findings, flags };
}
