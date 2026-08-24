// Heuristic syllable counting for words missing from the dictionary.
// Vowel-group counting with silent-e, -le, and common suffix corrections.
// ~95% accurate on ordinary English; OOV words are marked "uncertain" anyway.

export function countSyllables(rawWord: string): number {
  let w = rawWord.toLowerCase().replace(/[^a-z]/g, "");
  if (!w) return 0;
  if (w.length <= 2) return 1;

  // suffix adjustments before vowel-group counting
  let adjust = 0;
  if (/(?:[^aeiouy]le|[^aeiouy]les)$/.test(w)) adjust += 1; // table, candles
  if (/(?:[^cst]|ss)ed$/.test(w) && !/[aeiouy]{2}ed$/.test(w)) {
    // walked, jumped: -ed usually silent unless after t/d
    if (!/[td]ed$/.test(w)) adjust -= 1;
  }
  w = w.replace(/e$/, ""); // silent final e (table handled above)

  const groups = w.match(/[aeiouy]+/g);
  let count = (groups ? groups.length : 0) + adjust;

  // internal "ia", "eo", "io" etc. often two syllables (quiet, poet, riot)
  if (/[aeiou]{2}/.test(w)) {
    for (const m of w.match(/[aeiouy]{2,}/g) || []) {
      if (/^(ia|io|eo|ua|uo|eou|iou|uou)/.test(m)) count += 1;
    }
  }
  return Math.max(1, count);
}

/**
 * Approximate split of a word's letters into n syllable chunks, for display.
 * Splits at vowel-group boundaries; merges or pads to hit the target count.
 */
export function splitSyllables(word: string, n: number): string[] {
  if (n <= 1) return [word];
  const lower = word.toLowerCase();
  // boundary after each vowel group's trailing consonant(s), roughly halved
  const chunks: string[] = [];
  let current = "";
  let seenVowel = false;
  for (let i = 0; i < word.length; i++) {
    const isVowel = /[aeiouy]/.test(lower[i]);
    if (seenVowel && isVowel && current && !/[aeiouy]/.test(lower[i - 1])) {
      // consonant(s) between vowel groups: split before this vowel, keeping
      // one leading consonant with the new syllable when there are several
      const tail = current.match(/[^aeiouy']+$/)?.[0] ?? "";
      if (tail.length > 1) {
        const keep = current.slice(0, current.length - 1);
        chunks.push(keep);
        current = current.slice(keep.length);
      } else {
        chunks.push(current);
        current = "";
      }
    }
    current += word[i];
    if (isVowel) seenVowel = true;
  }
  if (current) chunks.push(current);

  // coerce to exactly n chunks
  while (chunks.length > n) {
    // merge the shortest adjacent pair
    let best = 0;
    for (let i = 0; i + 1 < chunks.length; i++) {
      if (chunks[i].length + chunks[i + 1].length < chunks[best].length + chunks[best + 1].length) best = i;
    }
    chunks.splice(best, 2, chunks[best] + chunks[best + 1]);
  }
  while (chunks.length < n) {
    // split the longest chunk in half
    let best = 0;
    for (let i = 0; i < chunks.length; i++) if (chunks[i].length > chunks[best].length) best = i;
    const c = chunks[best];
    if (c.length < 2) break;
    const mid = Math.ceil(c.length / 2);
    chunks.splice(best, 1, c.slice(0, mid), c.slice(mid));
  }
  return chunks;
}
