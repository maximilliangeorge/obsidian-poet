import { requestUrl } from "obsidian";

// Datamuse (the engine behind RhymeZone): free, keyless, CORS-friendly —
// but we go through requestUrl anyway and cache aggressively.
export interface DMWord {
  word: string;
  score?: number;
  numSyllables?: number;
  defs?: string[]; // "pos\tdefinition"
  tags?: string[];
}

const mem = new Map<string, DMWord[]>();
const LS_PREFIX = "poet-dm:";
const TTL_MS = 7 * 24 * 3600 * 1000;

export async function datamuse(params: Record<string, string>): Promise<DMWord[]> {
  const qs = new URLSearchParams(params).toString();
  const hit = mem.get(qs);
  if (hit) return hit;

  try {
    const raw = localStorage.getItem(LS_PREFIX + qs);
    if (raw) {
      const { t, d } = JSON.parse(raw);
      if (Date.now() - t < TTL_MS && Array.isArray(d)) {
        mem.set(qs, d);
        return d;
      }
    }
  } catch { /* storage unavailable; fall through to network */ }

  const res = await requestUrl({ url: "https://api.datamuse.com/words?" + qs });
  const data = (res.json ?? []) as DMWord[];
  mem.set(qs, data);
  try {
    localStorage.setItem(LS_PREFIX + qs, JSON.stringify({ t: Date.now(), d: data }));
  } catch {
    // quota: drop our whole cache rather than fail
    try {
      for (const k of Object.keys(localStorage)) {
        if (k.startsWith(LS_PREFIX)) localStorage.removeItem(k);
      }
    } catch { /* ignore */ }
  }
  return data;
}
