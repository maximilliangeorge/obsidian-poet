// Compacts the CMU Pronouncing Dictionary into a stress-pattern dictionary.
// Input:  scratch copy of cmudict.dict ("word F AY1 ER0 ..." one entry per line,
//         variants as "word(2)")
// Output: src/data/stressdict.txt with lines "word 10|1" (stress digit strings
//         per pronunciation variant, deduped, | separated)
//
// Usage: node scripts/build-dict.mjs <path-to-cmudict.dict>

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const src = process.argv[2];
if (!src) {
  console.error("usage: node scripts/build-dict.mjs <cmudict.dict>");
  process.exit(1);
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const entries = new Map(); // word -> Set of stress strings

for (const rawLine of readFileSync(src, "utf8").split("\n")) {
  const line = rawLine.split("#")[0].trim();
  if (!line) continue;
  const sp = line.indexOf(" ");
  if (sp < 0) continue;
  let word = line.slice(0, sp).toLowerCase();
  const phones = line.slice(sp + 1).trim();
  word = word.replace(/\(\d+\)$/, "");
  // keep only plain words and apostrophe forms; drop punctuation entries
  if (!/^[a-z][a-z'.-]*$/.test(word)) continue;
  const stresses = (phones.match(/[012]/g) || []).join("");
  if (!stresses) continue; // no vowels (abbreviation-like), useless for meter
  if (!entries.has(word)) entries.set(word, new Set());
  entries.get(word).add(stresses);
}

const lines = [];
for (const [word, set] of entries) {
  // shortest-first so variant cycling starts with the most compact reading
  const variants = [...set].sort((a, b) => a.length - b.length || a.localeCompare(b));
  lines.push(`${word} ${variants.join("|")}`);
}
lines.sort();

const outDir = join(root, "src", "data");
mkdirSync(outDir, { recursive: true });
const outPath = join(outDir, "stressdict.txt");
writeFileSync(outPath, lines.join("\n"));
console.log(`${lines.length} words -> ${outPath} (${(lines.join("\n").length / 1e6).toFixed(2)} MB)`);
