# Poet — an Obsidian sidebar for writing poetry

A right-sidebar toolkit for poets. The centerpiece is **metric analysis**
(scansion): live syllable counts, stress marks, and meter detection for the
stanza you're writing. Rhyme cheat sheet and word/phrase lookup panels are
planned next.

## Meter panel

Put the cursor anywhere in a stanza (or select lines) and the panel shows:

- **Syllable count** per line in the left gutter.
- **Stress marks** (`˘` unstressed, `/` stressed) above each syllable, with
  foot boundaries as thin dividers. Faint marks mean the syllable is flexible
  (monosyllables, secondary stress, unknown words) and is shown as the meter
  reads it; bold marks are dictionary stress. Orange marks fight the detected
  meter.
- **Detected meter** per stanza ("iambic pentameter") with deviating lines
  highlighted and named substitutions ("foot 1: trochee") — shown as
  information about variation, not as errors.
- Words with multiple pronunciations (fi-re/fire, -ed endings) are dotted;
  **click to cycle** the pronunciation. Choices persist per vault.
- Words missing from the dictionary are italicized; their syllable count is
  guessed heuristically and they scan flexibly.

## How it works

Stress patterns come from a bundled, compacted [CMU Pronouncing
Dictionary](https://github.com/cmusphinx/cmudict) (126k words — offline, no
network). Scansion is a best-fit alignment: monosyllabic function words are
treated as flexible with a mild unstressed preference, content monosyllables
lean stressed, and polysyllabic dictionary stress is firm evidence. A dynamic
program aligns each line (including pronunciation-variant choices) against
iambic/trochaic/anapestic/dactylic templates of 1–10 feet, plus feminine
endings, catalexis, and headless variants, and picks the lowest-violation
parse.

## Development

```sh
npm install
npm run dict path/to/cmudict.dict   # regenerate src/data/stressdict.txt
npm run dev                          # watch build
npm run build                        # typecheck + production build
```

Install by copying (or symlinking) `main.js`, `manifest.json`, and
`styles.css` into `<vault>/.obsidian/plugins/obsidian-poet/`, then enable
"Poet" in Settings → Community plugins. Open the sidebar from the feather
ribbon icon or the "Open Poet sidebar" command.

## Rhymes, Word, and Phrase panels

The other three tabs follow the word at the cursor (type in the search box to
pin a query instead; ✕ resumes following the cursor). They use the
[Datamuse API](https://www.datamuse.com/api/) — the engine behind RhymeZone —
free and keyless; responses are cached for a week so repeat lookups work
offline. Click any result to insert it at the cursor.

- **Rhymes**: perfect and near rhymes, grouped by syllable count (so the
  rhyme fits the meter), with stress-pattern badges (`˘ / \`) from the local
  dictionary on polysyllabic results.
- **Word**: definitions with part of speech, stress pattern, synonyms, and
  similar-meaning words (works as a reverse dictionary — type "fear of
  heights").
- **Phrase**: words that commonly follow or precede the word (collocations,
  stopwords filtered out), plus related-meaning results. Multi-word input
  works for the related-meaning section.

## Roadmap

- Local slant rhymes from phoneme endings (offline, tunable), beyond
  Datamuse's near rhymes.
- Target-meter setting so deviations are measured against intent rather than
  the auto-detected meter.
- Inline syllable-count annotations in the editor (CM6 decorations).
