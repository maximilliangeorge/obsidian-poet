import rawDict from "../data/stressdict.txt";

// Lazily parsed CMU-derived stress dictionary.
// Each entry: lowercase word -> stress-digit strings, one per pronunciation
// variant ("0" unstressed, "1" primary, "2" secondary), shortest first.
let dict: Map<string, string[]> | null = null;

export function stressDict(): Map<string, string[]> {
  if (dict) return dict;
  dict = new Map();
  for (const line of rawDict.split("\n")) {
    const sp = line.indexOf(" ");
    if (sp < 0) continue;
    dict.set(line.slice(0, sp), line.slice(sp + 1).split("|"));
  }
  return dict;
}

/** Dictionary variants for a word, trying apostrophe/possessive fallbacks. */
export function lookupStress(word: string): string[] | null {
  const d = stressDict();
  const w = word.toLowerCase();
  const direct = d.get(w);
  if (direct) return direct;
  // curly apostrophes, possessives, simple plural fallback
  const normalized = w.replace(/[‘’]/g, "'");
  if (normalized !== w) {
    const hit = d.get(normalized);
    if (hit) return hit;
  }
  const base = normalized.replace(/'s$/, "").replace(/s$/, "");
  if (base && base !== normalized) {
    const hit = d.get(base);
    if (hit) return hit;
  }
  return null;
}
