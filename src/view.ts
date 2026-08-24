import { Editor, ItemView, MarkdownView, WorkspaceLeaf } from "obsidian";
import { analyzeStanza, StanzaAnalysis, LineAnalysis } from "./scansion/engine";
import { lookupStress } from "./scansion/dict";
import { datamuse, DMWord } from "./lookup/datamuse";
import type PoetPlugin from "./main";

export const POET_VIEW_TYPE = "poet-view";

type Tab = "meter" | "rhymes" | "word" | "phrase";
const TABS: { id: Tab; label: string }[] = [
  { id: "meter", label: "Meter" },
  { id: "rhymes", label: "Rhymes" },
  { id: "word", label: "Word" },
  { id: "phrase", label: "Phrase" },
];

const POS_NAMES: Record<string, string> = { n: "noun", v: "verb", adj: "adjective", adv: "adverb", u: "" };

function stressMarks(word: string): string | null {
  const variants = lookupStress(word);
  if (!variants) return null;
  return [...variants[0]].map((d) => (d === "1" ? "/" : d === "2" ? "\\" : "˘")).join("");
}

export class PoetView extends ItemView {
  private plugin: PoetPlugin;
  private tab: Tab = "meter";
  private bodyEl!: HTMLElement;
  private lastKey = "";
  /** manual search text per lookup tab; empty string = follow the cursor */
  private manualQuery: Record<string, string> = {};
  private inputEls: Partial<Record<Tab, HTMLInputElement>> = {};
  private fetchSeq = 0;
  private debounceTimer: number | null = null;
  private lastEditor: Editor | null = null;

  constructor(leaf: WorkspaceLeaf, plugin: PoetPlugin) {
    super(leaf);
    this.plugin = plugin;
  }

  getViewType() { return POET_VIEW_TYPE; }
  getDisplayText() { return "Poet"; }
  getIcon() { return "feather"; }

  async onOpen() {
    const root = this.contentEl;
    root.empty();
    root.addClass("poet-view");

    const tabBar = root.createDiv({ cls: "poet-tabs" });
    for (const t of TABS) {
      const btn = tabBar.createEl("button", { text: t.label, cls: "poet-tab" });
      btn.onclick = () => {
        this.tab = t.id;
        tabBar.querySelectorAll(".poet-tab").forEach((el, i) =>
          el.toggleClass("is-active", TABS[i].id === this.tab));
        this.lastKey = "";
        this.refresh(true);
      };
      if (t.id === this.tab) btn.addClass("is-active");
    }
    this.bodyEl = root.createDiv({ cls: "poet-body" });

    // Poll cursor position: Obsidian has no cursor-move event, and 400ms is
    // imperceptible next to typing cadence.
    this.registerInterval(window.setInterval(() => this.refresh(false), 400));
    this.refresh(true);
  }

  // ---------- editor targeting ----------

  private activeEditor(): Editor | null {
    const md = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (md) this.lastEditor = md.editor;
    return this.lastEditor;
  }

  /** Text to analyze: the selection if any, else the stanza around the cursor. */
  private currentStanza(): { text: string; label: string } | null {
    const editor = this.activeEditor();
    if (!editor) return null;
    const sel = editor.getSelection();
    if (sel && sel.trim()) return { text: sel, label: "selection" };
    const cur = editor.getCursor().line;
    const last = editor.lastLine();
    if (!editor.getLine(cur).trim()) return { text: "", label: "stanza" };
    let start = cur, end = cur;
    while (start > 0 && editor.getLine(start - 1).trim()) start--;
    while (end < last && editor.getLine(end + 1).trim()) end++;
    const lines: string[] = [];
    for (let i = start; i <= end; i++) lines.push(editor.getLine(i));
    return { text: lines.join("\n"), label: "stanza" };
  }

  /** Word at (or just before) the cursor; falls back to the line's last word. */
  private wordAtCursor(): string {
    const editor = this.activeEditor();
    if (!editor) return "";
    const sel = editor.getSelection().trim();
    if (sel && /^[A-Za-zÀ-ɏ'’-]+$/.test(sel)) return sel;
    const { line, ch } = editor.getCursor();
    const text = editor.getLine(line);
    let best = "";
    for (const m of text.matchAll(/[A-Za-zÀ-ɏ'’-]+/g)) {
      const start = m.index ?? 0;
      const end = start + m[0].length;
      if (ch >= start && ch <= end) return m[0];
      if (end <= ch || !best) best = m[0];
    }
    return best;
  }

  private autoQuery(): string {
    if (this.tab === "phrase") {
      const editor = this.activeEditor();
      const sel = editor?.getSelection().trim() ?? "";
      if (sel && sel.length <= 60 && !sel.includes("\n")) return sel;
    }
    return this.wordAtCursor().replace(/^['’-]+|['’-]+$/g, "");
  }

  private insert(text: string) {
    const editor = this.lastEditor;
    if (!editor) return;
    editor.replaceSelection(text);
  }

  // ---------- refresh loop ----------

  private refresh(force: boolean) {
    if (this.tab === "meter") this.refreshMeter(force);
    else this.refreshLookup(force);
  }

  private refreshMeter(force: boolean) {
    const target = this.currentStanza();
    const key = "meter:" + (target ? `${target.label} ${target.text}` : "none");
    if (!force && key === this.lastKey) return;
    this.lastKey = key;

    this.bodyEl.empty();
    if (!target || !target.text.trim()) {
      this.bodyEl.createDiv({ cls: "poet-empty", text: "Place the cursor in a stanza (or select lines) to see its scansion." });
      return;
    }
    const analysis = analyzeStanza(target.text, this.plugin.overrides);
    this.renderMeter(analysis, target.label);
  }

  private refreshLookup(force: boolean) {
    // don't re-render out from under the user while they type a search
    if (!force && this.inputEls[this.tab] === document.activeElement) return;
    const manual = this.manualQuery[this.tab] ?? "";
    const query = (manual || this.autoQuery()).toLowerCase().trim();
    const key = `${this.tab}:${query}`;
    if (!force && key === this.lastKey) return;
    this.lastKey = key;

    // debounce network work while the cursor is moving through text
    if (this.debounceTimer !== null) window.clearTimeout(this.debounceTimer);
    this.debounceTimer = window.setTimeout(() => this.renderLookup(query), force ? 0 : 350);
  }

  private async renderLookup(query: string) {
    const seq = ++this.fetchSeq;
    this.bodyEl.empty();
    this.renderSearchRow(query);
    const resultsEl = this.bodyEl.createDiv({ cls: "poet-results" });

    if (!query) {
      resultsEl.createDiv({ cls: "poet-empty", text: "Put the cursor on a word, or type one above." });
      return;
    }
    resultsEl.createDiv({ cls: "poet-empty", text: "Looking up…" });

    try {
      if (this.tab === "rhymes") await this.fetchRhymes(query, seq, resultsEl);
      else if (this.tab === "word") await this.fetchWord(query, seq, resultsEl);
      else await this.fetchPhrase(query, seq, resultsEl);
    } catch (e) {
      if (seq !== this.fetchSeq) return;
      resultsEl.empty();
      resultsEl.createDiv({ cls: "poet-empty", text: "Lookup failed — are you offline?" });
    }
  }

  private renderSearchRow(current: string) {
    const row = this.bodyEl.createDiv({ cls: "poet-search" });
    const input = row.createEl("input", { type: "text", cls: "poet-search-input" });
    input.placeholder = this.tab === "phrase" ? "word or phrase…" : "word…";
    input.value = this.manualQuery[this.tab] ?? "";
    if (!input.value && current) input.placeholder = current;
    this.inputEls[this.tab] = input;
    const commit = () => {
      this.manualQuery[this.tab] = input.value.trim();
      this.lastKey = "";
      this.refresh(true);
    };
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") commit(); });
    const clear = row.createEl("button", { text: "✕", cls: "poet-search-clear" });
    clear.setAttr("aria-label", "Follow the cursor again");
    clear.onclick = () => {
      input.value = "";
      commit();
    };
    if (!(this.manualQuery[this.tab] ?? "")) clear.addClass("poet-hidden");
  }

  // ---------- rhymes ----------

  private async fetchRhymes(query: string, seq: number, el: HTMLElement) {
    const [perfect, near] = await Promise.all([
      datamuse({ rel_rhy: query, md: "s", max: "200" }),
      datamuse({ rel_nry: query, md: "s", max: "80" }),
    ]);
    if (seq !== this.fetchSeq) return;
    el.empty();

    const own = stressMarks(query);
    const head = el.createDiv({ cls: "poet-lookup-head" });
    head.createSpan({ cls: "poet-lookup-word", text: query });
    if (own) head.createSpan({ cls: "poet-stress-badge", text: own });

    if (perfect.length === 0 && near.length === 0) {
      el.createDiv({ cls: "poet-empty", text: `No rhymes found for “${query}”.` });
      return;
    }
    this.renderRhymeGroups(el, "Perfect rhymes", perfect);
    this.renderRhymeGroups(el, "Near rhymes", near);
  }

  private renderRhymeGroups(el: HTMLElement, title: string, words: DMWord[]) {
    if (words.length === 0) return;
    el.createDiv({ cls: "poet-section-title", text: title });
    const bySyl = new Map<number, DMWord[]>();
    for (const w of words) {
      const n = w.numSyllables ?? 0;
      if (!bySyl.has(n)) bySyl.set(n, []);
      bySyl.get(n)!.push(w);
    }
    for (const n of [...bySyl.keys()].sort((a, b) => a - b)) {
      const group = el.createDiv({ cls: "poet-syl-group" });
      group.createDiv({ cls: "poet-syl-group-label", text: n === 0 ? "?" : `${n} syllable${n === 1 ? "" : "s"}` });
      const chips = group.createDiv({ cls: "poet-chips" });
      for (const w of bySyl.get(n)!.sort((a, b) => (b.score ?? 0) - (a.score ?? 0))) {
        this.renderChip(chips, w.word, n > 1 ? stressMarks(w.word) : null);
      }
    }
  }

  private renderChip(parent: HTMLElement, word: string, badge: string | null) {
    const chip = parent.createDiv({ cls: "poet-chip" });
    chip.createSpan({ text: word });
    if (badge) chip.createSpan({ cls: "poet-stress-badge", text: badge });
    chip.setAttr("aria-label", "Click to insert at cursor");
    chip.onclick = () => this.insert(word);
  }

  // ---------- word lookup ----------

  private async fetchWord(query: string, seq: number, el: HTMLElement) {
    const [exact, syn, similar] = await Promise.all([
      datamuse({ sp: query, md: "dp", max: "1" }),
      datamuse({ rel_syn: query, max: "40" }),
      datamuse({ ml: query, max: "40" }),
    ]);
    if (seq !== this.fetchSeq) return;
    el.empty();

    const head = el.createDiv({ cls: "poet-lookup-head" });
    head.createSpan({ cls: "poet-lookup-word", text: query });
    const marks = stressMarks(query);
    if (marks) head.createSpan({ cls: "poet-stress-badge", text: marks });

    const entry = exact.find((w) => w.word === query);
    if (entry?.defs?.length) {
      el.createDiv({ cls: "poet-section-title", text: "Definitions" });
      const list = el.createEl("ol", { cls: "poet-defs" });
      for (const d of entry.defs.slice(0, 6)) {
        const [pos, ...rest] = d.split("\t");
        const li = list.createEl("li");
        const posName = POS_NAMES[pos] ?? pos;
        if (posName) li.createSpan({ cls: "poet-pos", text: posName + " " });
        li.createSpan({ text: rest.join("\t") });
      }
    } else {
      el.createDiv({ cls: "poet-empty", text: `No definition found for “${query}”.` });
    }

    if (syn.length > 0) {
      el.createDiv({ cls: "poet-section-title", text: "Synonyms" });
      const chips = el.createDiv({ cls: "poet-chips" });
      for (const w of syn) this.renderChip(chips, w.word, null);
    }
    const synSet = new Set(syn.map((w) => w.word));
    const rest = similar.filter((w) => !synSet.has(w.word) && w.word !== query);
    if (rest.length > 0) {
      el.createDiv({ cls: "poet-section-title", text: "Similar meaning" });
      const chips = el.createDiv({ cls: "poet-chips" });
      for (const w of rest.slice(0, 30)) this.renderChip(chips, w.word, null);
    }
  }

  // ---------- phrase lookup ----------

  private async fetchPhrase(query: string, seq: number, el: HTMLElement) {
    // bigram neighbors come back stopword-heavy; over-fetch and filter
    const STOP = new Set(("the a an and or but of in on at to for was were is are be been " +
      "with from by as it its this that these those he she they them his her their had has " +
      "have not no so than then there when which who whom will would could should").split(" "));
    const interesting = (words: DMWord[]) =>
      words.filter((w) => /^[a-z][a-z'-]*$/i.test(w.word) && !STOP.has(w.word.toLowerCase())).slice(0, 24);
    const [follows, precedes, related] = await Promise.all([
      datamuse({ rel_bga: query, max: "80" }).then(interesting),
      datamuse({ rel_bgb: query, max: "80" }).then(interesting),
      datamuse({ ml: query, max: "30" }),
    ]);
    if (seq !== this.fetchSeq) return;
    el.empty();

    const head = el.createDiv({ cls: "poet-lookup-head" });
    head.createSpan({ cls: "poet-lookup-word", text: query });

    const sections: [string, DMWord[]][] = [
      [`Often follows “${query}”`, follows],
      [`Often precedes “${query}”`, precedes],
      ["Related meaning", related.filter((w) => w.word !== query)],
    ];
    let any = false;
    for (const [title, words] of sections) {
      if (words.length === 0) continue;
      any = true;
      el.createDiv({ cls: "poet-section-title", text: title });
      const chips = el.createDiv({ cls: "poet-chips" });
      for (const w of words) this.renderChip(chips, w.word, null);
    }
    if (!any) el.createDiv({ cls: "poet-empty", text: `Nothing found for “${query}”.` });
  }

  // ---------- meter rendering (unchanged) ----------

  private renderMeter(a: StanzaAnalysis, label: string) {
    if (a.summary) {
      const sum = this.bodyEl.createDiv({ cls: "poet-summary" });
      sum.createSpan({ cls: "poet-summary-label", text: label === "selection" ? "Selection: " : "Stanza: " });
      sum.createSpan({ text: a.summary });
    }
    for (let i = 0; i < a.lines.length; i++) {
      this.renderLine(a.lines[i], i, a);
    }
    const allUncertain = new Set(a.lines.flatMap((l) => l.uncertainWords));
    if (allUncertain.size > 0) {
      this.bodyEl.createDiv({
        cls: "poet-note",
        text: `Not in dictionary (syllables guessed): ${[...allUncertain].join(", ")}`,
      });
    }
    this.bodyEl.createDiv({
      cls: "poet-note poet-note-hint",
      text: "Click a dotted word to cycle its pronunciation.",
    });
  }

  private renderLine(line: LineAnalysis, index: number, stanza: StanzaAnalysis) {
    const row = this.bodyEl.createDiv({ cls: "poet-line" });
    if (stanza.deviatingLines.includes(index)) row.addClass("poet-line-deviating");

    row.createDiv({ cls: "poet-syl-count", text: String(line.syllableCount) });

    const scan = row.createDiv({ cls: "poet-scan" });
    for (const w of line.words) {
      const wordEl = scan.createDiv({ cls: "poet-word" });
      const hasChoices = w.token.variants.length > 1;
      if (hasChoices || w.token.uncertain) wordEl.addClass("poet-word-clickable");
      if (w.token.uncertain) wordEl.addClass("poet-word-uncertain");

      for (const m of w.marks) {
        const syl = wordEl.createDiv({ cls: "poet-syl" });
        const mark = syl.createDiv({
          cls: "poet-mark" + (m.mismatch ? " poet-mark-mismatch" : "") + (m.flexible ? " poet-mark-flexible" : ""),
          text: m.stressed ? "/" : "˘",
        });
        if (m.mismatch) mark.setAttr("aria-label", "fights the meter");
        syl.createDiv({ cls: "poet-syl-text", text: m.text });
        if (m.footEnd) wordEl.createDiv({ cls: "poet-foot-sep" });
      }

      if (hasChoices) {
        wordEl.setAttr("aria-label",
          `${w.token.clean}: ${w.token.variants.length} pronunciations — click to cycle`);
        wordEl.onclick = async () => {
          const next = (w.token.variantIndex + 1) % w.token.variants.length;
          await this.plugin.setOverride(w.token.clean, next);
          this.lastKey = "";
          this.refresh(true);
        };
      }
    }

    if (line.meter && (line.meter.substitutions.length > 0 || stanza.deviatingLines.includes(index))) {
      const detail = row.createDiv({ cls: "poet-line-detail" });
      const bits: string[] = [];
      if (stanza.deviatingLines.includes(index)) bits.push(line.meter.name);
      if (line.meter.substitutions.length > 0) bits.push(line.meter.substitutions.join(" · "));
      detail.setText(bits.join(" — "));
    }
  }

  async onClose() {
    if (this.debounceTimer !== null) window.clearTimeout(this.debounceTimer);
  }
}
