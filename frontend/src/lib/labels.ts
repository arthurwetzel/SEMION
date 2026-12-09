import type { ConceptStatus, TermStatus } from "../api";

export const TERM_STATUS: Record<TermStatus, string> = {
  preferred: "bevorzugt",
  admitted: "erlaubt",
  deprecated: "veraltet",
  forbidden: "verboten",
};

export const CONCEPT_STATUS: Record<ConceptStatus, string> = {
  draft: "Entwurf",
  approved: "Freigegeben",
  retired: "Stillgelegt",
};

export const RISK: Record<string, string> = {
  kritisch: "kritisch",
  sensibel: "sensibel",
  standard: "Standard",
};

export const EVENT_LABEL: Record<string, string> = {
  ConceptCreated: "Konzept angelegt",
  ConceptUpdated: "Konzept geändert",
  ConceptStatusChanged: "Status geändert",
  TermAdded: "Benennung hinzugefügt",
  TermUpdated: "Benennung geändert",
  TermRemoved: "Benennung entfernt",
  DefinitionSet: "Definition gesetzt",
  DefinitionRemoved: "Definition entfernt",
  RelationAdded: "Relation hinzugefügt",
  RelationRemoved: "Relation entfernt",
};

export const RELATION_LABEL: Record<string, string> = {
  broader: "Oberbegriff",
  narrower: "Unterbegriff",
  related: "verwandt",
  partOf: "Teil von",
  hasPart: "hat Teil",
};

/** Häufige Sprachen für Auswahlfelder. Jede BCP-47-Angabe ist erlaubt. */
export const COMMON_LANGS = ["de", "en", "fr", "it", "es", "pl", "nl", "pt", "cs", "sv", "ja", "zh", "ar"];

const RTL = new Set(["ar", "he", "fa", "ur"]);
export const isRtl = (lang: string) => RTL.has(lang.split("-")[0].toLowerCase());

export function langName(code: string, inLang = "de"): string {
  try {
    const n = new Intl.DisplayNames([inLang], { type: "language" }).of(code);
    return n ?? code;
  } catch {
    return code;
  }
}

export const fmtDateTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" }) : "–";

export const fmtDate = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString("de-DE", { dateStyle: "medium" }) : "–";

export function relTime(iso: string | null | undefined): string {
  if (!iso) return "–";
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  const rtf = new Intl.RelativeTimeFormat("de", { numeric: "auto" });
  if (diff < 60) return "gerade eben";
  if (diff < 3600) return rtf.format(-Math.round(diff / 60), "minute");
  if (diff < 86400) return rtf.format(-Math.round(diff / 3600), "hour");
  if (diff < 86400 * 30) return rtf.format(-Math.round(diff / 86400), "day");
  return fmtDate(iso);
}

export function actorLabel(actor: string): string {
  if (actor === "ki-vorschlag") return "KI-Vorschlag";
  if (actor === "import") return "Import";
  return actor;
}
