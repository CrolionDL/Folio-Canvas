import { renameGuard } from "./plugin/rename-guard.ts";
import { getLanguage, normalizePath, Notice, Plugin, TFile, TFolder } from "obsidian";
import { resolveLanguage, setLanguage, t } from "./i18n/index.ts";
import { readPreferences, SETTINGS_VERSION } from "./plugin/preferences.ts";
import { emptyCanvas } from "./core/schema.ts";
import { CanvasDocument } from "./core/document.ts";
import { relink } from "./core/references.ts";
import { installCanvasRouting } from "./plugin/canvas-routing.ts";
import { CanvasView, TYPE, isClosing } from "./plugin/canvas-view.ts";
import { FolioSettingTab } from "./plugin/settings.ts";
import type { Preferences } from "./types/preferences.ts";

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
    this.ribbon = this.addRibbonIcon("layout-dashboard", t("ribbon.openOrCreate"), () => {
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
              .setIcon("layout-dashboard")
              .onClick(() => this.openBoard(file)),
          );
        if (file instanceof TFolder)
          menu.addItem((i) =>
            i
              .setTitle(t("fileMenu.newBoard"))
              .setIcon("layout-dashboard")
              .onClick(() => this.newBoard(file)),
          );
      }),
    );
    this.registerEvent(
      this.app.vault.on("modify", (file) => {
        for (const view of this.views())
          void view.external(file).catch((e) => console.error(e));
      }),
    );
    const guard = renameGuard(this.app.vault);
    this.register(guard.clear);
    // Obsidian emits the directory first, then its descendants. Only the
    // parent may rebase links relative to the old canvas location.
    const parents = new Map<string, string>();
    let renames: Promise<void | Notice> = Promise.resolve();
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        const path = file.path;
        const folder = file instanceof TFolder;
        guard.track(oldPath, path, folder);
        for (const [from, to] of parents) {
          if (oldPath.startsWith(from + "/") && path === to + oldPath.slice(from.length)) return;
        }
        if (folder) {
          parents.set(oldPath, path);
          queueMicrotask(() => parents.delete(oldPath));
        }
        // Reconstruct the previous directory index from this rename event. If a
        // basename resolved to multiple files, leave the original text alone.
        const names: Map<string,string|null> = new Map();
        for (const entry of this.app.vault.getFiles()) {
          const prior =
            entry.path === path || (folder && entry.path.startsWith(path + "/"))
              ? oldPath + entry.path.slice(path.length)
              : entry.path;
          const name = (prior.split("/").at(-1) as string);
          for (const key of new Set([name, name.replace(/\.md$/i, "")])) {
            names.set(key, names.has(key) ? null : prior);
          }
        }
        const resolve = (name: string) => names.get(name);
        renames = renames
          .then(() => this.updateReferences(oldPath, path, { folder, resolve }))
          .catch((e: Error) => new Notice(t("notice.relinkFailed", { message: e.message })));
      }),
    );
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
  async updateReferences(oldPath: string, path: string, options: Parameters<typeof relink>[3]) {
    for (const file of this.app.vault
      .getFiles()
      .filter((f) => f.extension === "canvas")) {
      const context = { ...options, sourcePath: file.path };
      const view = this.views().find((v) => v.session?.file === file);
      if (view) {
        if (view.board) {
          // Refresh disposes a changed card's editor. Commit its draft first,
          // without blurring an unrelated editor or applying a stale snapshot.
          for (const { node, ctrl } of view.board.items.values()) {
            if (ctrl?.isEditing?.() && relink({ nodes: [structuredClone(node)] }, oldPath, path, context))
              ctrl.finish?.();
          }
          view.board.commit((d) => relink(d, oldPath, path, context));
        }
        continue;
      }
      const text = await this.app.vault.cachedRead(file);
      const patch = (raw: string) => {
        const d = new CanvasDocument(raw);
        if (!d.issue) d.edit((v) => relink(v, oldPath, path, context));
        return d.source;
      };
      if (patch(text) === text) continue;
      // A newer or read-only file may have replaced the cached copy. Abort process
      // instead of writing the same bytes and changing its modification time.
      const unchanged = Error("unchanged");
      try {
        await this.app.vault.process(file, raw => {
          const next = patch(raw);
          if (next === raw) throw unchanged;
          return next;
        });
      } catch (error) {
        if (error !== unchanged) throw error;
      }
    }
  }
}
