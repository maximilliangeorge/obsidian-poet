import { Plugin, WorkspaceLeaf } from "obsidian";
import { PoetView, POET_VIEW_TYPE } from "./view";

interface PoetData {
  /** user-pinned pronunciation variant per word (lowercase) */
  wordOverrides: Record<string, number>;
}

const DEFAULT_DATA: PoetData = { wordOverrides: {} };

export default class PoetPlugin extends Plugin {
  data: PoetData = DEFAULT_DATA;

  async onload() {
    this.data = Object.assign({}, DEFAULT_DATA, await this.loadData());

    this.registerView(POET_VIEW_TYPE, (leaf) => new PoetView(leaf, this));

    this.addRibbonIcon("feather", "Open Poet sidebar", () => this.activateView());
    this.addCommand({
      id: "open-poet-sidebar",
      name: "Open Poet sidebar",
      callback: () => this.activateView(),
    });
  }

  onunload() {}

  get overrides(): Map<string, number> {
    return new Map(Object.entries(this.data.wordOverrides));
  }

  async setOverride(word: string, variantIndex: number | null) {
    const key = word.toLowerCase();
    if (variantIndex === null) delete this.data.wordOverrides[key];
    else this.data.wordOverrides[key] = variantIndex;
    await this.saveData(this.data);
  }

  async activateView() {
    const { workspace } = this.app;
    let leaf: WorkspaceLeaf | null = workspace.getLeavesOfType(POET_VIEW_TYPE)[0] ?? null;
    if (!leaf) {
      leaf = workspace.getRightLeaf(false);
      if (!leaf) return;
      await leaf.setViewState({ type: POET_VIEW_TYPE, active: true });
    }
    workspace.revealLeaf(leaf);
  }
}
