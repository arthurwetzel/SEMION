import { api, type LookupResult } from "../api";

export interface Finding {
  start: number;
  end: number;
  text: string;
  result: LookupResult;
  kind: "ok" | "flag";
}

interface Word {
  start: number;
  end: number;
}

function words(text: string): Word[] {
  const out: Word[] = [];
  const seg = new Intl.Segmenter(undefined, { granularity: "word" });
  for (const s of seg.segment(text)) {
    if (s.isWordLike) out.push({ start: s.index, end: s.index + s.segment.length });
  }
  return out;
}

const MAX_N = 4;
const MAX_CALLS = 160;

async function pool<T, R>(items: T[], size: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (i < items.length) {
        const k = i++;
        out[k] = await fn(items[k]);
      }
    }),
  );
  return out;
}

/**
 * Antwortprüfung im Browser: sucht Benennungen (1 bis 4 Wörter) über /lookup und
 * meldet verbotene und veraltete mit der bevorzugten Benennung in der Zielsprache.
 * Wird durch das Server-Werkzeug check_text ersetzt, sobald es bereitsteht.
 */
export async function checkText(text: string, targetLang?: string): Promise<Finding[]> {
  const ws = words(text);
  const cands = new Map<string, { start: number; end: number }[]>();
  // kurze Wortfolgen zuerst, damit auch lange Texte jede Einzelbenennung prüfen
  for (let n = 1; n <= MAX_N; n++) {
    for (let i = 0; i + n <= ws.length; i++) {
      const start = ws[i].start;
      const end = ws[i + n - 1].end;
      const phrase = text.slice(start, end);
      if (phrase.length < (n === 1 ? 3 : 2)) continue;
      const key = phrase.toLowerCase();
      if (!cands.has(key)) cands.set(key, []);
      cands.get(key)!.push({ start, end });
    }
  }
  const keys = [...cands.keys()].slice(0, MAX_CALLS);
  const results = await pool(keys, 10, (k) =>
    api
      .lookup(text.slice(cands.get(k)![0].start, cands.get(k)![0].end), targetLang)
      .then((r) => r.results.filter((x) => x.match.exact))
      .catch(() => [] as LookupResult[]),
  );

  const raw: Finding[] = [];
  keys.forEach((k, idx) => {
    const hit = results[idx][0];
    if (!hit) return;
    for (const span of cands.get(k)!) {
      const flag = hit.match.status === "forbidden" || hit.match.status === "deprecated";
      raw.push({ ...span, text: text.slice(span.start, span.end), result: hit, kind: flag ? "flag" : "ok" });
    }
  });
  // längere Treffer gewinnen, keine Überlappungen
  raw.sort((a, b) => b.end - b.start - (a.end - a.start));
  const taken: Finding[] = [];
  for (const f of raw) {
    if (taken.some((t) => f.start < t.end && t.start < f.end)) continue;
    taken.push(f);
  }
  return taken.sort((a, b) => a.start - b.start);
}

/** Häufigste Sprache der erkannten Benennungen. */
export function dominantLang(findings: Finding[]): string | null {
  const count = new Map<string, number>();
  for (const f of findings) {
    const l = f.result.match.lang.split("-")[0];
    count.set(l, (count.get(l) ?? 0) + (f.end - f.start));
  }
  let best: string | null = null;
  let max = 0;
  for (const [l, c] of count) if (c > max) [best, max] = [l, c];
  return best;
}
