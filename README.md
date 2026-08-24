# obsidian-poet

An Obsidian plugin for writing poetry. Adds a right-sidebar panel with four
tabs: Meter, Rhymes, Word, and Phrase.

![The Meter tab analyzing Shakespeare's Sonnet 18](screenshot.png)

The Meter tab shows scansion for the stanza around the cursor: syllable counts,
stress marks, detected meter (e.g. "iambic pentameter"), and named
substitutions. It works offline using a bundled, compacted CMU Pronouncing
Dictionary; unknown words get a heuristic syllable guess. Click a dotted word
to cycle between pronunciations.

The Rhymes, Word, and Phrase tabs look up the word at the cursor (or a typed
query) via the Datamuse API: perfect and near rhymes grouped by syllable
count, definitions and synonyms, and common collocations. Results are cached
locally; click a result to insert it at the cursor.

## Install

Copy (or symlink) `main.js`, `manifest.json`, and `styles.css` into
`<vault>/.obsidian/plugins/obsidian-poet/` and enable Poet in Settings →
Community plugins. Open the sidebar from the feather ribbon icon or the
"Open Poet sidebar" command.

## Development

```sh
npm install
npm run build   # typecheck + production build
npm run dev     # watch build
npm run dict path/to/cmudict.dict   # regenerate src/data/stressdict.txt
```
