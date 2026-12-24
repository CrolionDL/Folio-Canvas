import { FOLIO_ICON } from "./icon.ts";
import { t } from "../i18n/index.ts";
import { openNativeCanvas } from "./canvas-routing.ts";
import { FileView, MarkdownRenderer, Menu, Modal, Notice, Scope, TFile } from "obsidian";
import { boardShortcuts } from "../board/common.ts";
import { Board } from "../board/board.ts";
import { submitCardEditor } from "../cards/authoring.ts";
import { CanvasDocument } from "../core/document.ts";
import { FileSession } from "../core/session.ts";
import type FolioCanvas from "../main.ts";
import { drawIcon } from "../ui/icons.ts";

type PaneMenuEvent = {
  preventDefault(): void;
  target: HTMLElement;
  currentTarget: HTMLElement;
};
type CanvasState = {
  file?: string;
  folioViewport?: {
    centerX: number;
    centerY: number;
    zoom: number;
    /** The run of Obsidian it was saved in. */
    run?: number;
  };
};
/** This run of Obsidian: a restart changes it, reloading the plugin does not. */
const RUN = performance.timeOrigin;
/** Where each canvas was last looked at in this run, for a tab closed and opened again. */
const lastViews = new WeakMap<TFile, { centerX: number; centerY: number; zoom: number }>();
const TYPE = "folio-canvas-view";

// Track sessions separately: split views can close the same file concurrently.
const closing = new WeakMap<TFile, Set<FileSession>>();
export function isClosing(file: TFile) {
  return closing.has(file);
}

class CanvasView extends FileView {
  declare moreOptionsButtonEl?: HTMLElement;
  declare scope: Scope;
  declare onMoreOptions?: (event: PaneMenuEvent) => void;
  declare plugin: FolioCanvas;
  declare shortcutHandlers?: import("obsidian").KeymapEventHandler[];
  declare session?: FileSession | null;
  declare board?: Board | null;
  declare timer?: number;

  constructor(leaf: import("obsidian").WorkspaceLeaf, plugin: FolioCanvas) {
    super(leaf);
    this.plugin = plugin;
    this.scope = new Scope(this.app.scope);
    this.bindShortcuts();
    this.mountActions();
    this.scope.register(["Mod"], "Enter", (event) => {
      const input = (event.target as Element | null);
      if (event.isComposing || (event as { keyCode?: number }).keyCode === 229 || event.defaultPrevented ||
        input !== this.contentEl.ownerDocument.activeElement || !this.contentEl.contains(input))
        return;
      if (submitCardEditor((input as Element))) return false;
    });
    this.scope.register([], "F2", (event) => {
      const topic = (event.target as Element | null);
      if (event.isComposing || (event as { keyCode?: number }).keyCode === 229 || event.defaultPrevented ||
        topic !== this.contentEl.ownerDocument.activeElement || !this.contentEl.contains(topic))
        return;
      if (this.board?.editFocusedTopic((topic as Element))) return false;
    });
  }
  /** Registers the board's key combinations with this view's Scope, again after the settings change. */
  bindShortcuts() {
    for (const handler of this.shortcutHandlers || []) this.scope.unregister(handler);
    const seen = new Set();
    this.shortcutHandlers = [];
    for (const [modifiers, key] of boardShortcuts(this.plugin.settings)) {
      const id = modifiers.join("+") + "+" + key;
      if (seen.has(id)) continue;
      seen.add(id);
      this.shortcutHandlers.push(this.scope.register(modifiers, key, (e) => {
        const board = this.board;
        if (board?.stage.contains((e.target as Node | null)) && board.keys(e)) return false;
      }));
    }
  }
  /** Board preferences shared by every Folio view. */
  get preferences() {
    return this.plugin?.settings;
  }
  savePreferences() {
    if (!this.plugin) return;
    this.plugin.savePreferences(this);
  }
  getViewType() {
    return TYPE;
  }
  getIcon() {
    return FOLIO_ICON;
  }
  canAcceptExtension(ext: string) {
    return ext === "canvas";
  }
  getState() {
    const state = (super.getState() as CanvasState);
    const view = this.board?.viewState();
    if (view) state.folioViewport = { ...view, run: RUN };
    return state;
  }
  async setState(state: CanvasState, result: import("obsidian").ViewStateResult) {
    await super.setState(state, result);
    const vp = state.folioViewport;
    if (
      this.board &&
      vp &&
      // After a restart a canvas opens on all its cards.
      vp.run === RUN &&
      [vp.centerX, vp.centerY, vp.zoom].every(Number.isFinite) &&
      vp.zoom >= 0.04 &&
      vp.zoom <= 8
    ) {
      this.board.openView({ centerX: vp.centerX, centerY: vp.centerY, zoom: vp.zoom });
    }
  }
  markdown(text: string, element: HTMLElement, path: string = this.file?.path || "") {
    return MarkdownRenderer.render(this.app, text, element, path, this);
  }
  async onLoadFile(file: TFile) {
    await this.closeBoard();
    const vault = this.app.vault,
      source = await vault.read(file);
    this.session = new FileSession(
      vault,
      file,
      source,
      async (local, original) => {
        const stem = original.path.slice(0, -7);
        const copy = await vault.create(
          stem +
            t("board.conflict") +
            Date.now() +
            "-" +
            crypto.randomUUID().slice(0, 4) +
            ").canvas",
          local,
        );
        new Notice(t("board.conflictNotice") + copy.path, 12000);
        return copy;
      },
    );
    this.show();
  }
  private splitAction?: HTMLElement;
  private languageTimer?: number;

  /** Keep the live editor (including its selection and uncommitted draft) until it closes. */
  redrawLanguage() {
    this.splitAction?.setAttribute("aria-label", t("board.splitAndMoreOptions"));
    if (!this.session) return;
    const board = this.board;
    if (!board) return this.show();
    const redraw = () => {
      if (this.board !== board || board.life.signal.aborted) return;
      if (board.hasEditor() || board.cropping || board.gesture ||
          this.contentEl.querySelector("textarea, .folio-swatch-name-input, .fc-link-input, .fc-tool-popover input[type=text], input[type=url]:focus, [contenteditable=true]:focus")) {
        this.languageTimer = window.setTimeout(redraw, 150);
        return;
      }
      const { selected, activeEdge, pickedEdges, camera, pendingViewport, searchInput, searchPanel } = board;
      const selections = [...selected].map(id => [id, board.items.get(id)?.ctrl?.selectionState()] as const);
      const searchRange = [searchInput.selectionStart, searchInput.selectionEnd] as const;
      this.show();
      const next = this.board;
      if (!next) return;
      next.pendingViewport = pendingViewport;
      next.camera = { ...camera };
      next.transform();
      next.select(selected, activeEdge, pickedEdges);
      for (const [id, state] of selections) if (state) next.items.get(id)?.ctrl?.restoreSelection(state);
      if (!searchPanel.hidden) {
        next.searchPanel.hidden = false;
        next.searchInput.value = searchInput.value;
        next.searchInput.setSelectionRange(...searchRange);
        next.searchActive = board.searchActive;
        next.updateSearch();
      }
    };
    window.clearTimeout(this.languageTimer);
    redraw();
  }
  private rememberView() {
    const view = this.board?.viewState();
    if (view && this.session) lastViews.set(this.session.file, view);
  }
  show() {
    this.rememberView();
    this.board?.destroy();
    this.board = null;
    this.contentEl.empty();
    this.contentEl.addClass("fc-view");
    const issue = (this.session as FileSession).doc.issue;
    if (issue) {
      const box = this.contentEl.createDiv({ cls: "fc-readonly" });
      box.createEl("h3", { text: t("board.canvasOpenedInReadOnlyMode") });
      box.createEl("p", { text: t(issue.code, issue.params) });
      box.createEl("pre", { text: (this.session as FileSession).doc.source });
      return;
    }
    const session = this.session as FileSession;
    this.board = new Board(this.contentEl, session, this);
    const view = lastViews.get(session.file);
    if (view) this.board.openView(view);
  }
  scheduleSave() {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(
      () =>
        this.flush().catch(
          (e: Error) => new Notice(t("board.saveError") + e.message, 10000),
        ),
      220,
    );
  }
  async flush() {
    window.clearTimeout(this.timer);
    const session = this.session;
    if (!session) return;
    await session.save();
    if (this.session === session && this.file !== session.file) {
      this.file = session.file;
      this.app.workspace.requestSaveLayout();
    }
  }
  async external(file: import("obsidian").TAbstractFile) {
    const s = this.session;
    if (!s || s.file !== file || s.doc.source !== s.base) return;
    const source = await this.app.vault.read(s.file);
    if (s !== this.session || s.doc.source !== s.base || s.base === source)
      return;
    if (this.board?.hasEditor()) {
      // Pending input has not reached the model yet. The save-time comparison
      // will preserve both edits if the user commits this draft.
      return;
    }
    this.board?.endGesture?.();
    s.base = source;
    s.doc = new CanvasDocument(source);
    this.show();
  }
  /** Keep the host pane menu available through the split action. */
  mountActions() {
    if (!this.addAction) return;
    // One button for the pane: Obsidian's own More options menu (its Split items, close, rename, window…)
    // opens from the split icon, and the separate ⋯ is hidden.
    const split = this.addAction("columns-2", t("board.splitAndMoreOptions"), (event) => this.paneMenu(event, split));
    this.splitAction = split;
    split.classList.add("fc-split-action");
    split.replaceChildren();
    drawIcon(split, "fc-split");
    this.moreOptionsButtonEl?.classList.add("fc-hidden-more");
  }
  override onPaneMenu(menu: Menu, source: string) {
    super.onPaneMenu(menu, source);
    if (source === "more-options") this.addNativeItem(menu);
  }
  private addNativeItem(menu: Menu) {
    menu.addSeparator();
    menu.addItem(item => item.setTitle(t("board.openInBuiltInCanvas")).setIcon("layout-dashboard")
      .onClick(() => this.requestNative()));
  }
  requestNative() {
    const session = this.session;
    if (!this.file || !session) return;
    const { data, issue } = session.doc;
    const extended = issue || data.folio || data.nodes?.some(n => n.folio) || data.edges?.some(e => e.folio);
    const proceed = () => {
      if (this.session === session && this.leaf.view === this)
        void this.openNative().catch(() => new Notice(t("board.switchError")));
    };
    if (!extended) return proceed();
    const modal = new Modal(this.app);
    modal.setTitle(t("board.switchPrompt"));
    modal.contentEl.createEl("p", { text: t("board.switchWarning") });
    const buttons = modal.contentEl.createDiv({ cls: "modal-button-container fc-native-confirm" });
    buttons.createEl("button", { text: t("board.cancel") }).onclick = () => modal.close();
    buttons.createEl("button", { text: t("board.continue"), cls: "mod-warning" }).onclick = () => {
      modal.close();
      proceed();
    };
    modal.open();
  }
  paneMenu(event: MouseEvent, button: HTMLElement) {
    if (typeof this.onMoreOptions !== "function") return this.splitMenu(event, button);
    this.board?.finishEditors();
    this.onMoreOptions({ preventDefault() {}, target: button, currentTarget: button });
  }
  /** Without the host's pane menu: beside, below, or in a window of its own. */
  splitMenu(event: MouseEvent, button: HTMLElement) {
    if (!Menu) return this.openSplit("vertical");
    const menu = new Menu();
    for (const [title, icon, how] of [
      [t("board.splitRight"), "separator-vertical", "vertical"],
      [t("board.splitDown"), "separator-horizontal", "horizontal"],
      [t("board.openInNewWindow"), "app-window", "window"],
    ]) menu.addItem((item) => item.setTitle(title).setIcon(icon).onClick(() => this.openSplit(how)));
    this.addNativeItem(menu);
    const box = button?.getBoundingClientRect?.();
    if (box) menu.showAtPosition({ x: box.left, y: box.bottom + 4 });
    else menu.showAtMouseEvent(event);
  }
  async openSplit(how = "vertical") {
    if (!this.file) return;
    this.board?.finishEditors();
    await this.flush();
    const leaf = how === "window" ? this.app.workspace.getLeaf("window") : this.app.workspace.getLeaf("split", (how as import("obsidian").SplitDirection));
    await leaf.setViewState({ type: TYPE, state: { file: this.file.path }, active: true });
  }
  async openNative() {
    this.board?.finishEditors();
    await this.flush();
    if (this.file) await openNativeCanvas(this.leaf, this.file.path);
  }
  async closeBoard() {
    window.clearTimeout(this.languageTimer);
    const session = this.session;
    if (!session) return;
    const file = session.file;
    const sessions = closing.get(file) ?? new Set<FileSession>();
    closing.set(file, sessions);
    sessions.add(session);
    try {
      this.board?.finishEditors();
      await this.flush();
      if (this.session !== session) return;
      this.rememberView();
      this.board?.destroy();
      this.board = null;
      this.session = null;
    } finally {
      sessions.delete(session);
      if (!sessions.size) closing.delete(file);
    }
  }
  async onUnloadFile() {
    await this.closeBoard();
  }
  async onClose() {
    await this.closeBoard();
  }
}

export { CanvasView, TYPE };
