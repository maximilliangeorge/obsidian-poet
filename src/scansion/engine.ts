import { lookupStress } from "./dict";
import { countSyllables, splitSyllables } from "./syllables";

// Monosyllabic function words scan as stressed or unstressed with only a mild
// preference for unstressed — treating them as fixed is what makes naive
// scansion look wrong.
const FUNCTION_WORDS = new Set([
  "a", "an", "the", "and", "or", "but", "nor", "so", "yet", "for", "of", "to",
  "in", "on", "at", "by", "up", "as", "if", "than", "that", "this", "these",
  "those", "it", "its", "he", "she", "his", "her", "him", "we", "us", "our",
  "you", "your", "they", "them", "their", "i", "me", "my", "who", "whom",
  "is", "am", "are", "was", "were", "be", "been", "do", "does", "did", "has",
  "have", "had", "can", "could", "will", "would", "shall", "should", "may",
  "might", "must", "not", "no", "with", "from", "into", "unto", "upon", "o",
  "oh", "when", "while", "where", "there", "here", "how", "what", "which",
  "some", "each", "all", "both", "nor", "till", "until", "though", "since",
  "thou", "thee", "thy", "thine", "ye", "art", "hath", "o'er", "e'er", "'tis",
  "twas", "whose", "then", "now", "but", "such",
]);

export interface WordToken {
  /** original text, punctuation stripped for lookup but kept for display */
  text: string;
  clean: string;
  /** stress-digit strings, one per pronunciation variant */
  variants: string[];
  /** which variant the scansion chose (or the user pinned) */
  variantIndex: number;
  pinned: boolean;
  uncertain: boolean; // not in dictionary; stress guessed
  functionWord: boolean;
}

export interface SyllableMark {
  text: string; // approximate letters of this syllable, for display
  expected: 0 | 1; // what the detected meter wants here
  stressed: boolean; // what the word naturally gives
  flexible: boolean; // monosyllable / secondary stress / uncertain
  mismatch: boolean; // inflexible syllable fighting the meter
  footEnd: boolean;
}

export interface WordAnalysis {
  token: WordToken;
  stresses: string;
  marks: SyllableMark[];
}

export interface MeterResult {
  name: string;
  family: "iambic" | "trochaic" | "anapestic" | "dactylic";
  feet: number;
  pattern: string;
  perSyllableCost: number;
  substitutions: string[];
}

export interface LineAnalysis {
  text: string;
  words: WordAnalysis[];
  syllableCount: number;
  meter: MeterResult | null;
  uncertainWords: string[];
}

export interface StanzaAnalysis {
  lines: LineAnalysis[];
  summary: string;
  dominantMeter: string | null;
  deviatingLines: number[]; // 0-based indices into lines
}

const FOOT_NAMES: Record<string, string> = {
  "01": "iamb", "10": "trochee", "11": "spondee", "00": "pyrrhic",
  "001": "anapest", "100": "dactyl", "010": "amphibrach", "011": "bacchius",
  "110": "antibacchius", "111": "molossus", "000": "tribrach",
  "0": "unstressed", "1": "stressed",
};

const COUNT_NAMES = ["", "monometer", "dimeter", "trimeter", "tetrameter",
  "pentameter", "hexameter", "heptameter", "octameter"];

export function tokenizeLine(line: string): WordToken[] {
  const tokens: WordToken[] = [];
  for (const m of line.matchAll(/[A-Za-zÀ-ɏ'’‘-]+/g)) {
    const text = m[0];
    const clean = text.replace(/^['’‘-]+|['’‘-]+$/g, "");
    if (!clean) continue;
    const variants = lookupStress(clean);
    const functionWord = FUNCTION_WORDS.has(clean.toLowerCase());
    if (variants) {
      tokens.push({ text, clean, variants, variantIndex: 0, pinned: false, uncertain: false, functionWord });
    } else {
      // OOV: guess the count, leave every syllable flexible ("2" = wildcard)
      const n = countSyllables(clean);
      tokens.push({ text, clean, variants: ["2".repeat(n)], variantIndex: 0, pinned: false, uncertain: true, functionWord });
    }
  }
  return tokens;
}

/** Cost of a word's syllable landing on an expected 0/1 slot. */
function syllableCost(token: WordToken, digit: string, sylCount: number, expected: 0 | 1): number {
  if (token.uncertain || digit === "2") return 0.1; // wildcard, tiny cost either way
  if (sylCount === 1) {
    // dictionary stress on monosyllables is nearly meaningless; only the
    // function/content preference carries (weak) evidence
    const prefers = token.functionWord ? 0 : 1;
    if (prefers === expected) return 0;
    return token.functionWord ? 0.2 : 0.35;
  }
  // polysyllabic dictionary stress is real evidence
  return Number(digit) === expected ? 0 : 1.0;
}

interface Alignment { cost: number; variantChoice: number[] }

/** Best alignment of the line's words (with variant choice) onto a pattern. */
function alignToPattern(tokens: WordToken[], pattern: string): Alignment | null {
  const n = tokens.length;
  const P = pattern.length;
  // dp[i] = Map(patternPos -> {cost, prevPos, variant})
  const INF = Infinity;
  const dp: { cost: number; variant: number }[][] = Array.from({ length: n + 1 }, () =>
    Array.from({ length: P + 1 }, () => ({ cost: INF, variant: -1 })));
  dp[0][0].cost = 0;
  for (let i = 0; i < n; i++) {
    const t = tokens[i];
    const variantList = t.pinned ? [t.variantIndex] : t.variants.map((_, k) => k);
    for (let p = 0; p <= P; p++) {
      if (dp[i][p].cost === INF) continue;
      for (const v of variantList) {
        const s = t.variants[v];
        const L = s.length;
        if (p + L > P) continue;
        let c = 0;
        for (let k = 0; k < L; k++) {
          c += syllableCost(t, s[k], L, pattern[p + k] === "1" ? 1 : 0);
        }
        const total = dp[i][p].cost + c;
        if (total < dp[i + 1][p + L].cost) {
          dp[i + 1][p + L] = { cost: total, variant: v };
        }
      }
    }
  }
  if (dp[n][P].cost === INF) return null;
  // backtrack variant choices
  const variantChoice: number[] = new Array(n);
  let pos = P;
  for (let i = n; i > 0; i--) {
    const v = dp[i][pos].variant;
    variantChoice[i - 1] = v;
    pos -= tokens[i - 1].variants[v].length;
  }
  return { cost: dp[n][P].cost, variantChoice };
}

interface Candidate {
  family: MeterResult["family"];
  foot: string;
  feet: number;
  pattern: string;
  modifier: string; // "", "feminine ending", "catalectic", "headless"
  bias: number;
}

function* candidatePatterns(minSyl: number, maxSyl: number): Generator<Candidate> {
  const families: [MeterResult["family"], string, number][] = [
    ["iambic", "01", 0],
    ["trochaic", "10", 0.01],
    ["anapestic", "001", 0.02],
    ["dactylic", "100", 0.02],
  ];
  for (const [family, foot, famBias] of families) {
    for (let feet = 1; feet <= 10; feet++) {
      const base = foot.repeat(feet);
      const variants: [string, string, number][] = [[base, "", 0]];
      if (family === "iambic" || family === "anapestic") {
        variants.push([base + "0", "feminine ending", 0.03]);
        // biased above trochaic catalectic (0.04): same stress pattern, but
        // the trochaic description is conventional
        variants.push([base.slice(1), "headless", 0.06]);
      } else {
        variants.push([base.slice(0, -1), "catalectic", 0.03]);
        if (family === "dactylic") variants.push([base.slice(0, -2), "catalectic", 0.04]);
      }
      for (const [pattern, modifier, modBias] of variants) {
        if (pattern.length < minSyl || pattern.length > maxSyl || pattern.length === 0) continue;
        yield { family, foot, feet, pattern, modifier, bias: famBias + modBias };
      }
    }
  }
}

export function analyzeLine(line: string, overrides?: Map<string, number>): LineAnalysis | null {
  const tokens = tokenizeLine(line);
  if (tokens.length === 0) return null;
  for (const t of tokens) {
    const ov = overrides?.get(t.clean.toLowerCase());
    if (ov !== undefined && ov < t.variants.length) {
      t.variantIndex = ov;
      t.pinned = true;
    }
  }

  let minSyl = 0, maxSyl = 0;
  for (const t of tokens) {
    const lens = (t.pinned ? [t.variants[t.variantIndex]] : t.variants).map((s) => s.length);
    minSyl += Math.min(...lens);
    maxSyl += Math.max(...lens);
  }

  let best: { cand: Candidate; align: Alignment; score: number } | null = null;
  for (const cand of candidatePatterns(minSyl, maxSyl)) {
    const align = alignToPattern(tokens, cand.pattern);
    if (!align) continue;
    const score = align.cost / cand.pattern.length + cand.bias;
    if (!best || score < best.score) best = { cand, align, score };
  }

  // Fall back: no meter found (shouldn't happen if any pattern length works)
  if (!best) {
    const words = tokens.map((t) => plainWordAnalysis(t));
    const syl = words.reduce((a, w) => a + w.stresses.length, 0);
    return { text: line, words, syllableCount: syl, meter: null, uncertainWords: tokens.filter((t) => t.uncertain).map((t) => t.clean) };
  }

  const { cand, align } = best;
  for (let i = 0; i < tokens.length; i++) tokens[i].variantIndex = align.variantChoice[i];

  // build per-syllable marks against the winning pattern
  const words: WordAnalysis[] = [];
  let pos = 0;
  const footLen = cand.foot.length;
  for (const t of tokens) {
    const s = t.variants[t.variantIndex];
    const chunks = splitSyllables(t.text, s.length);
    const marks: SyllableMark[] = [];
    for (let k = 0; k < s.length; k++) {
      const expected: 0 | 1 = cand.pattern[pos] === "1" ? 1 : 0;
      const digit = s[k];
      const flexible = t.uncertain || digit === "2" || s.length === 1;
      // flexible syllables render as the meter reads them; only real
      // dictionary stress can fight the meter
      const stressed = flexible ? expected === 1 : digit === "1";
      marks.push({
        text: chunks[k] ?? "",
        expected,
        stressed,
        flexible,
        mismatch: !flexible && Number(digit) !== expected,
        footEnd: (pos + 1) % footLen === 0 && pos + 1 < cand.pattern.length,
      });
      pos++;
    }
    words.push({ token: t, stresses: s, marks });
  }

  const substitutions = findSubstitutions(words, cand);
  const countName = COUNT_NAMES[cand.feet] ?? `${cand.feet}-foot`;
  const name = `${cand.family} ${countName}${cand.modifier ? ` (${cand.modifier})` : ""}`;
  return {
    text: line,
    words,
    syllableCount: cand.pattern.length,
    meter: {
      name,
      family: cand.family,
      feet: cand.feet,
      pattern: cand.pattern,
      perSyllableCost: best.align.cost / cand.pattern.length,
      substitutions,
    },
    uncertainWords: tokens.filter((t) => t.uncertain).map((t) => t.clean),
  };
}

function plainWordAnalysis(t: WordToken): WordAnalysis {
  const s = t.variants[t.variantIndex];
  const chunks = splitSyllables(t.text, s.length);
  return {
    token: t,
    stresses: s,
    marks: [...s].map((digit, k) => ({
      text: chunks[k] ?? "",
      expected: digit === "1" ? 1 : 0,
      stressed: digit === "1",
      flexible: t.uncertain || digit === "2" || s.length === 1,
      mismatch: false,
      footEnd: false,
    })),
  };
}

/** Compare each foot's natural stress against the template; name deviations. */
function findSubstitutions(words: WordAnalysis[], cand: Candidate): string[] {
  // natural (meter-independent) reading of each syllable
  // Only polysyllabic dictionary stress counts as evidence; monosyllables
  // defer to the template ("?") so we don't spam spondee/pyrrhic reports.
  const natural: string[] = [];
  for (const w of words) {
    for (const digit of w.stresses) {
      if (digit === "2" || w.token.uncertain || w.stresses.length === 1) natural.push("?");
      else natural.push(digit);
    }
  }
  const subs: string[] = [];
  const footLen = cand.foot.length;
  for (let f = 0; f * footLen < cand.pattern.length; f++) {
    const start = f * footLen;
    const tmpl = cand.pattern.slice(start, start + footLen);
    const real = natural
      .slice(start, start + footLen)
      .map((d, k) => (d === "?" ? tmpl[k] : d))
      .join("");
    if (real.length === tmpl.length && real !== tmpl) {
      const name = FOOT_NAMES[real] ?? real;
      subs.push(`foot ${f + 1}: ${name}`);
    }
  }
  return subs;
}

/** Analyze a block of lines; blank/markdown-empty lines are skipped. */
export function analyzeStanza(text: string, overrides?: Map<string, number>): StanzaAnalysis {
  const lines: LineAnalysis[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.replace(/^[>#\s-]+/, "").trim();
    if (!line) continue;
    const a = analyzeLine(line, overrides);
    if (a) lines.push(a);
  }
  // dominant meter: most common name among reasonably confident lines
  const votes = new Map<string, number>();
  for (const l of lines) {
    if (l.meter) votes.set(l.meter.name, (votes.get(l.meter.name) ?? 0) + 1);
  }
  let dominantMeter: string | null = null;
  let max = 0;
  for (const [name, v] of votes) if (v > max) { max = v; dominantMeter = name; }
  const deviatingLines = lines
    .map((l, i) => (l.meter && l.meter.name !== dominantMeter ? i : -1))
    .filter((i) => i >= 0);
  let summary = "";
  if (dominantMeter && lines.length > 0) {
    summary = max === lines.length
      ? `${dominantMeter}`
      : `mostly ${dominantMeter}; ${deviatingLines.length === 1 ? "line" : "lines"} ${deviatingLines.map((i) => i + 1).join(", ")} deviate${deviatingLines.length === 1 ? "s" : ""}`;
  }
  return { lines, summary, dominantMeter, deviatingLines };
}
