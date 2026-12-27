import { renameGuard } from "./plugin/rename-guard.ts";
import { addIcon, getLanguage, normalizePath, Notice, Plugin, TFile, TFolder } from "obsidian";
import { FOLIO_ICON, FOLIO_ICON_SVG } from "./plugin/icon.ts";
import { resolveLanguage, setLanguage, t } from "./i18n/index.ts";
import { readPreferences, SETTINGS_VERSION } from "./plugin/preferences.ts";
import { emptyCanvas } from "./core/schema.ts";
import { CanvasDocument } from "./core/document.ts";
import { readReferences, relink, renameTest, NO_REFERENCES } from "./core/references.ts";
import { installCanvasRouting } from "./plugin/canvas-routing.ts";
import { CanvasView, TYPE, isClosing } from "./plugin/canvas-view.ts";
import { FolioSettingTab } from "./plugin/settings.ts";
import { priorNames, type PriorNames } from "./plugin/prior-names.ts";
import { pasteSheet } from "./plugin/sheet-paste.ts";
import { RenameIndex } from "./plugin/rename-index.ts";
import type { Preferences } from "./types/preferences.ts";

/** How long reference maintenance may run before giving the host a turn to paint and take input. */
const SLICE_MS = 10;

/**
 * Resolves in a later task, so the host can paint and handle input in between. A message task,
 * unlike a timer, is not throttled while the window is hidden or covered.
 */
function nextTask(): Promise<void> {
  const { port1, port2 } = new MessageChannel();
  return new Promise(resolve => {
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });
}

/** One rename to carry into canvases, with the short names as they stood before it. */
interface Rename {
  oldPath: string;
  path: string;
  options: { folder?: boolean; resolve?: PriorNames | ((name: string) => string | null | undefined) };
}

/** A native canvas tab already showing `path`, if any. */
function nativeLeaf(workspace: import("obsidian").Workspace, path: string) {
  return workspace.getLeavesOfType("canvas").find(leaf => leaf.getViewState().state?.file === path);
}

export default class FolioCanvas extends Plugin {
  declare settings: Preferences;
  private settingsWritable = false;

  private readonly opening = new Map<TFile, Promise<void>>();
  private stopped = false;
  private stopRouting?: () => void;
  private settingTab?: FolioSettingTab;
  private ribbon?: HTMLElement;
  private commandsAdded = false;
  /** When the current task turn began running reference maintenance; 0 once the host had a turn. */
  private turnStart = 0;
  private renameIndex?: RenameIndex;
  /** Renames waiting for the next pass over the canvases, in the order they happened. */
  private readonly pendingRenames: Rename[] = [];

  /** Creates an empty canvas ("Untitled canvas" in the interface language, numbered if taken) in `folder` or the new-file folder, and opens it. */
  async newBoard(folder: TFolder|null = null) {
    const parent = folder || this.app.fileManager.getNewFileParent(
      this.app.workspace.getActiveFile()?.path ?? "",
    );
    const dir = !parent || parent.isRoot() ? "" : parent.path + "/";
    let i = 0,
      p;
    do {
      p = normalizePath(dir + t("file.newBoardName") + (i ? " " + i : "") + ".canvas");
      i++;
    } while (this.app.vault.getAbstractFileByPath(p));
    const file = await this.app.vault.create(p, emptyCanvas());
    await this.openBoard(file);
    return file;
  }
  async onload() {
    const { settings, writable } = readPreferences(await this.loadData());
    this.settings = settings;
    this.settingsWritable = writable;
    setLanguage(resolveLanguage(settings.language, getLanguage()));
    if (!writable) new Notice(t("notice.settingsUnreadable"));
    addIcon(FOLIO_ICON, FOLIO_ICON_SVG);
    this.registerView(TYPE, (leaf) => new CanvasView(leaf, this));
    this.register(() => {
      this.stopped = true;
      this.stopRouting?.();
      this.stopRouting = undefined;
    });
    this.syncRouting();
    this.settingTab = new FolioSettingTab(this.app, this);
    this.addSettingTab(this.settingTab);
    this.addCommands();
    // Ribbon: open the active canvas in Folio, or start a new one.
    this.ribbon = this.addRibbonIcon(FOLIO_ICON, t("ribbon.openOrCreate"), () => {
      const f = this.app.workspace.getActiveFile();
      if (f?.extension === "canvas") void this.openBoard(f);
      else void this.newBoard();
    });
    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        if (file instanceof TFile && file.extension === "canvas")
          menu.addItem((i) =>
            i
              .setTitle(t("fileMenu.openWithFolio"))
              .setIcon(FOLIO_ICON)
              .onClick(() => this.openBoard(file)),
          );
        if (file instanceof TFolder)
          menu.addItem((i) =>
            i
              .setTitle(t("fileMenu.newBoard"))
              .setIcon(FOLIO_ICON)
              .onClick(() => this.newBoard(file)),
          );
      }),
    );
    this.registerEvent(
      this.app.workspace.on("editor-paste", (event, editor) => {
        if (this.settings.sheetPaste) pasteSheet(event, editor);
      }),
    );
    const index = this.index();
    this.registerEvent(
      this.app.vault.on("modify", (file) => {
        index.modified(file);
        for (const view of this.views())
          void view.external(file).catch((e) => console.error(e));
      }),
    );
    this.registerEvent(this.app.vault.on("create", (file) => index.created(file)));
    this.registerEvent(this.app.vault.on("delete", (file) => index.deleted(file)));
    const guard = renameGuard(this.app.vault);
    this.register(guard.clear);
    // Obsidian emits the directory first, then its descendants. Only the
    // parent may rebase links relative to the old canvas location.
    const parents = new Map<string, string>();
    let renames: Promise<void> = Promise.resolve();
    let draining = false;
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        const path = file.path;
        const folder = file instanceof TFolder;
        guard.track(oldPath, path, folder);
        for (const [from, to] of parents) {
          if (oldPath.startsWith(from + "/") && path === to + oldPath.slice(from.length)) {
            index.renamed(file, oldPath);
            return;
          }
        }
        if (folder) {
          parents.set(oldPath, path);
          queueMicrotask(() => parents.delete(oldPath));
        }
        index.renamed(file, oldPath);
        // No canvas to update. A queued pass lists the canvases only when it runs, so keep
        // queueing while one is pending.
        if (!draining && !this.pendingRenames.length && !index.hasCanvas()) return;
        // Reconstruct the previous short names from this rename event. If a
        // basename resolved to multiple files, leave the original text alone.
        const resolve = file instanceof TFile
          ? index.priorNames(file, oldPath, path)
          : priorNames(this.app.vault.getFiles(), oldPath, path, folder);
        this.pendingRenames.push({ oldPath, path, options: { folder, resolve } });
        if (draining) return;
        draining = true;
        // Renames that arrive while a pass runs wait for the next one, in order.
        renames = renames.then(async () => {
          try {
            while (this.pendingRenames.length) {
              await this.relinkAll(this.pendingRenames.splice(0))
                .catch((e: Error) => new Notice(t("notice.relinkFailed", { message: e.message })));
            }
          } finally {
            draining = false;
          }
        });
      }),
    );
  }
  /** The rename index of this vault, created on first use. */
  private index() {
    return this.renameIndex ??= new RenameIndex(this.app.vault);
  }
  /** The palette commands, named in the interface language. Called again to rename them. */
  private addCommands() {
    if (this.commandsAdded) for (const id of ["open-board", "new-board"]) this.removeCommand(id);
    this.commandsAdded = true;
    this.addCommand({
      id: "open-board",
      name: t("command.openBoard"),
      checkCallback: (checking) => {
        const f = this.app.workspace.getActiveFile();
        if (!f || f.extension !== "canvas") return false;
        if (!checking) void this.openBoard(f);
        return true;
      },
    });
    this.addCommand({
      id: "new-board",
      name: t("command.newBoard"),
      callback: () => this.newBoard(),
    });
  }
  /**
   * Puts the language the preference resolves to into effect at once: commands, the ribbon tooltip
   * and the settings tab are renamed; open boards redraw once editing ends. File menus are
   * built when they open, so they follow by themselves.
   */
  private applyLanguage() {
    setLanguage(resolveLanguage(this.settings.language, getLanguage()));
    this.addCommands();
    this.ribbon?.setAttribute("aria-label", t("ribbon.openOrCreate"));
    this.settingTab?.update();
    for (const view of this.views()) view.redrawLanguage();
  }
  /** Saves the shared preferences and applies them to every open board but `except`. */
  savePreferences(except?: CanvasView) {
    if (this.settingsWritable) void this.saveData({ ...this.settings, settingsVersion: SETTINGS_VERSION });
    for (const view of this.views()) {
      view.bindShortcuts();
      if (view !== except) view.board?.applyPreferences();
    }
  }
  setPreference<K extends keyof Preferences>(key: K, value: Preferences[K]) {
    this.settings[key] = value;
    if (key === "folders") this.syncRouting();
    if (key === "language") this.applyLanguage();
    this.savePreferences();
  }
  views() {
    return this.app.workspace
      .getLeavesOfType(TYPE)
      .map((l) => l.view)
      .filter((v) => v instanceof CanvasView);
  }
  private syncRouting() {
    if (!this.settings.folders.length) {
      this.stopRouting?.();
      this.stopRouting = undefined;
    } else if (!this.stopRouting) {
      try {
        this.stopRouting = installCanvasRouting(this.app, TYPE, () => this.settings.folders);
      } catch {
        new Notice(t("notice.folderRoutingFailed"));
      }
    }
  }
  openBoard(file: TFile): Promise<void> {
    const pending = this.opening.get(file);
    if (pending) return pending;
    const opening = this.openInTab(file).finally(() => this.opening.delete(file));
    this.opening.set(file, opening);
    return opening;
  }

  private async openInTab(file: TFile) {
    const { workspace, vault } = this.app;
    // After closing the last tab, Obsidian briefly has no tab group. A
    // replacement tab may also appear before the old view finishes saving.
    const deadline = Date.now() + 500;
    for (let attempt = 0; !this.stopped; attempt++) {
      if (attempt && vault.getAbstractFileByPath(file.path) !== file) return;
      if (!isClosing(file)) {
        const found = workspace.getLeavesOfType(TYPE)
          .find(l => l.getViewState().state?.file === file.path);
        if (found) return workspace.revealLeaf(found);
        // The same canvas open in the native view: take over that tab instead of adding one.
        const native = nativeLeaf(workspace, file.path);
        if (native) {
          await workspace.revealLeaf(native);
          return native.setViewState({ type: TYPE, state: { file: file.path }, active: true });
        }

        let ready = false;
        workspace.iterateRootLeaves(() => { ready = true; return true; });
        if (ready) {
          let leaf;
          try {
            leaf = workspace.getLeaf("tab");
          } catch (error) {
            if (!(error instanceof Error && /^No tab group found\.?$/.test(error.message))) throw error;
          }
          // Never retry a view load: the host may already have opened the file.
          if (leaf) return leaf.setViewState({ type: TYPE, state: { file: file.path }, active: true });
        }
      }
      if (attempt >= 30 || Date.now() >= deadline) {
        new Notice(t("notice.openFailed"));
        return;
      }
      await new Promise<void>(resolve => window.setTimeout(resolve, 16));
    }
  }
  /**
   * Whether reference maintenance has held the current task turn for longer than SLICE_MS.
   * Cached reads resolve without a turn, so queued renames could otherwise run as one long task.
   */
  private longTurn() {
    const now = performance.now();
    if (this.turnStart) return now - this.turnStart > SLICE_MS;
    this.turnStart = now;
    void nextTask().then(() => { this.turnStart = 0; });
    return false;
  }
  /** Carries one rename into every canvas. */
  updateReferences(oldPath: string, path: string, options: Rename["options"]) {
    return this.relinkAll([{ oldPath, path, options }]);
  }
  /**
   * Carries `renames`, in order, into every canvas: open boards through their editor, closed
   * canvases on disk with one read and at most one write each. A canvas whose references are
   * known and untouched by every rename is not read at all.
   */
  async relinkAll(renames: Rename[]) {
    const tests = renames.map(r => renameTest(r.oldPath, r.path, r.options));
    let failure: Error | undefined;
    for (const file of this.app.vault
      .getFiles()
      .filter((f) => f.extension === "canvas")) {
      if (this.longTurn()) {
        await nextTask();
        this.turnStart = 0;
        // Deleted or replaced while this pass waited: nothing left to update.
        if (this.app.vault.getAbstractFileByPath(file.path) !== file) continue;
      }
      // A canvas that fails keeps its bytes; the others still take every rename.
      try {
        await this.relinkCanvas(file, renames, tests);
      } catch (e) {
        failure ??= e as Error;
      }
    }
    if (failure) throw failure;
  }
  /** Carries `renames` into the board open on `file`, if there is one. */
  private relinkView(file: TFile, renames: Rename[]) {
    const view = this.views().find((v) => v.session?.file === file);
    if (!view) return false;
    if (!view.board) return true;
    for (const { oldPath, path, options } of renames) {
      const context = { ...options, sourcePath: file.path };
      // Refresh disposes a changed card's editor. Commit its draft first,
      // without blurring an unrelated editor or applying a stale snapshot.
      for (const { node, ctrl } of view.board.items.values()) {
        if (ctrl?.isEditing?.() && relink({ nodes: [structuredClone(node)] }, oldPath, path, context))
          ctrl.finish?.();
      }
      view.board.commit((d) => relink(d, oldPath, path, context));
    }
    return true;
  }
  private async relinkCanvas(file: TFile, renames: Rename[], tests: ReturnType<typeof renameTest>[]) {
    if (this.relinkView(file, renames)) return;
    const index = this.index();
    const known = index.references(file);
    if (known && tests.every(test => !test(known, file.path))) return;
    const generation = index.generation(file), stamp = index.stamp(file);
    const text = await this.app.vault.cachedRead(file);
    // Opened while the read waited: its board now holds the canvas.
    if (this.relinkView(file, renames)) return;
    // Each rename in turn, as separate passes would leave it. Most canvases never mention a
    // renamed path; their references rule that out without indexing, validating or cloning.
    const apply = (raw: string) => {
      let current = raw, references = readReferences(raw);
      if (raw === text) index.remember(file, generation, stamp, references ?? NO_REFERENCES);
      for (const [i, { oldPath, path, options }] of renames.entries()) {
        if (!references || !tests[i](references, file.path)) continue;
        const d = new CanvasDocument(current);
        if (!d.issue) d.edit((v) => relink(v, oldPath, path, { ...options, sourcePath: file.path }));
        if (d.source === current) continue;
        current = d.source;
        references = readReferences(current);
      }
      return current;
    };
    const patched = apply(text);
    if (patched === text) return;
    // A newer or read-only file may have replaced the cached copy. Abort process
    // instead of writing the same bytes and changing its modification time.
    const unchanged = Error("unchanged");
    try {
      await this.app.vault.process(file, raw => {
        const next = raw === text ? patched : apply(raw);
        if (next === raw) throw unchanged;
        return next;
      });
    } catch (error) {
      if (error !== unchanged) throw error;
    }
  }
}
