import type { App as ObsidianApp, TFile } from "obsidian";
import { showInk } from "./live-ink.ts";

/**
 * The private `app.embedRegistry`: maps a file extension to the constructor of
 * the embedded view that renders it.
 */
interface EmbedRegistry {
  embedByExtension?: { md?: EmbedConstructor } | undefined;
}

/**
 * Render context handed to the embedded view constructor when discovering the
 * editor class; there is no real file behind it.
 */
interface EmbedContext {
  app: ObsidianApp;
  containerEl: HTMLElement;
  state: Record<string, unknown>;
}

/**
 * The throwaway embedded Markdown view; only the surface used to reach the
 * editor class is described.
 */
interface EmbedWidget {
  editable: boolean;
  showEditor: () => void;
  editMode: object;
  unload: () => void;
}

/**
 * Constructor for the embedded Markdown view. Obsidian types it loosely, so
 * the expected signature is described locally.
 */
type EmbedConstructor = (context: EmbedContext, file: TFile | null, path: string) => EmbedWidget;

/**
 * Owner config the live editor base class expects, as wired by the embedded
 * view's owner: the app, a scroll callback and a mode getter.
 */
interface LiveOwnerConfig {
  app: ObsidianApp;
  onMarkdownScroll: () => void;
  /** Called by the editor whenever it scrolls. */
  syncScroll: () => void;
  getMode: () => string;
}

/** CodeMirror view update, narrowed to the flag the editor watches. */
interface CmViewUpdate {
  selectionSet?: boolean;
}

/**
 * The private live-preview editor base class, lifted from the embedded view's
 * prototype chain (two levels up from its `editMode`). Obsidian does not
 * export it. Constructed as `new Base(app, container, config)`; the instance
 * exposes the owner the workspace tracks, the CodeMirror-backed editor and
 * `onUpdate`.
 */
type LiveEditorBase = {
  new (app: ObsidianApp, containerEl: HTMLElement, config: LiveOwnerConfig): LiveEditorInstance;
  prototype: {
    onUpdate?: (update: CmViewUpdate | null, changed: boolean) => void;
  };
};

/**
 * Obsidian's Editor wrapper: the public surface plus the private CodeMirror
 * view in its `cm` field.
 */
type ObsidianEditor = import("obsidian").Editor & {
  cm?: CmView;
};

/** The live editor instance itself. */
type LiveEditorInstance = {
  owner: import("obsidian").MarkdownFileInfo & {
    editMode?: unknown;
    file: TFile | null;
  };
  editor: ObsidianEditor;
  set(data: string, clear: boolean): void;
  unload(): void;
  destroy(): void;
  onUpdate(update: CmViewUpdate | null, changed: boolean): void;
};

/**
 * The slice of CodeMirror's editor view the handle relies on. Mirrors
 * `@codemirror/view`.EditorView; described locally because the plugin sources
 * do not import the CodeMirror packages.
 */
interface CmView {
  state: CmState;
  dispatch: (spec: CmTransaction) => void;
  contentDOM: HTMLElement;
  scrollDOM: HTMLElement;
  focus: () => void;
  coordsAtPos: (pos: number, side?: number) => { left: number, right: number, top: number, bottom: number } | null;
}

interface CmState {
  doc: { length: number, toString(): string };
  selection: { main: { from: number, to: number } };
}

interface CmTransaction {
  changes?: { from: number, to: number, insert: string };
  selection?: { anchor: number, head?: number };
  scrollIntoView?: boolean;
}

/**
 * The textarea-like handle the board edits through: `value` and selection
 * getters, `setRangeText`, focus and event wiring (keydown listeners run in
 * the capture phase, ahead of the editor's own keymap), plus the live
 * editor's own `caretRect`, `dom`, `contentDOM` and `destroy`.
 */
interface LiveTextHandle {
  dom: HTMLElement;
  contentDOM: HTMLElement;
  ownerDocument: Document;
  live: boolean;
  value: string;
  selectionStart: number;
  selectionEnd: number;
  isConnected: boolean;
  setSelectionRange: (start: number, end?: number) => void;
  setRangeText: (text: string, start?: number, end?: number, mode?: string) => void;
  focus: () => void;
  setAttribute: (name: string, next: string) => void;
  getBoundingClientRect: () => DOMRect;
  caretRect: (offset: number) => { left: number, top: number, bottom: number };
  addEventListener: (type: string, listener: EventListener, options?: boolean | AddEventListenerOptions) => void;
  destroy: () => void;
}

const editorClasses: WeakMap<object, LiveEditorBase | null> = new WeakMap();

/**
 * Finds the live editor base class for this app, via a throwaway embedded
 * Markdown view. Caches the result (including failure) per app.
 */
function resolveEditorClass(app: ObsidianApp & { embedRegistry?: EmbedRegistry }): LiveEditorBase | null {
  if (!app || typeof app !== "object") return null;
  if (editorClasses.has(app)) return (editorClasses.get(app) as LiveEditorBase | null);
  let found: LiveEditorBase | null = null;
  try {
    const embed = app.embedRegistry?.embedByExtension?.md;
    if (typeof embed === "function") {
      const widget = embed({ app, containerEl: createDiv(), state: {} }, null, "");
      widget.editable = true;
      widget.showEditor();
      const base = (
        (Object.getPrototypeOf as (o: unknown) => object | null)(
          Object.getPrototypeOf(widget.editMode)
        )?.constructor as LiveEditorBase | null | undefined
      );
      widget.unload();
      if (typeof base === "function" && typeof base.prototype.onUpdate === "function") found = base;
    }
  } catch {
    found = null;
  }
  editorClasses.set(app, found);
  return found;
}

/**
 * Mounts a live editor in `parent` and returns a textarea-like handle: `value`, `selectionStart`
 * and `selectionEnd`, `setSelectionRange`, `setRangeText`, `focus`, `addEventListener` (keydown
 * listeners run in the capture phase, ahead of the editor's own keymap), plus `caretRect(offset)`,
 * `dom`, `contentDOM` and `destroy()`.
 */
function createLiveEditor(app: ObsidianApp & { embedRegistry?: EmbedRegistry }, parent: HTMLElement, { value = "", file = null, className = "" }: { value?: string, file?: TFile | null, className?: string } = {}): LiveTextHandle | null {
  const Base = resolveEditorClass(app);
  if (!Base) return null;
  const doc = parent.ownerDocument;
  const dom = parent.createDiv({ cls: ("folio-live-editor " + className).trim() });
  const listeners: Record<string, Set<EventListener>> = { input: new Set(), select: new Set() };
  const emit: (type: "input" | "select") => void = (type) => {
    for (const listener of listeners[type]) listener(new Event(type));
  };
  let editor: LiveEditorInstance | undefined;
  try {
    class LiveEditor extends Base {
      constructor() {
        super(app, dom, { app, onMarkdownScroll() {}, syncScroll() {}, getMode: () => "source" });
        this.owner.editMode = this;
        this.owner.editor = this.editor;
        if (file) this.owner.file = file;
      }
      onUpdate(update: CmViewUpdate | null, changed: boolean) {
        super.onUpdate(update, changed);
        if (changed) emit("input");
        else if (update?.selectionSet) emit("select");
      }
    }
    editor = new LiveEditor();
    editor.set(String(value), false);
  } catch {
    dom.remove();
    return null;
  }
  const cm = editor.editor?.cm;
  if (!cm?.state || !cm.contentDOM) {
    try { editor.unload?.(); } catch { /* already unloaded */ }
    dom.remove();
    return null;
  }
  try {
    showInk(cm);
  } catch {
    // Without it the colour tags show as text, as before.
  }
  // Link suggestions and editor commands follow the workspace's active editor.
  const activate = () => {
    if (app.workspace) app.workspace.activeEditor = editor.owner;
  };
  cm.contentDOM.addEventListener("focusin", activate);
  const length: () => number = () => cm.state.doc.length;
  const clampOffset: (offset: number) => number = (offset) => Math.max(0, Math.min(Number(offset) || 0, length()));
  let destroyed = false;
  const handle: LiveTextHandle = {
    dom,
    contentDOM: cm.contentDOM,
    ownerDocument: doc,
    live: true,
    get value() {
      return cm.state.doc.toString();
    },
    set value(next) {
      // Replace only the changed span, so undo, folds and scroll stay with the rest of the text.
      const before = cm.state.doc.toString();
      const after = String(next);
      if (before === after) return;
      let from = 0;
      while (from < before.length && from < after.length && before[from] === after[from]) from++;
      let tail = 0;
      while (tail < before.length - from && tail < after.length - from
        && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
      cm.dispatch({ changes: { from, to: before.length - tail, insert: after.slice(from, after.length - tail) } });
    },
    get selectionStart() {
      return cm.state.selection.main.from;
    },
    get selectionEnd() {
      return cm.state.selection.main.to;
    },
    get isConnected() {
      return !destroyed && dom.isConnected;
    },
    setSelectionRange(start, end = start) {
      cm.dispatch({ selection: { anchor: clampOffset(start), head: clampOffset(end) }, scrollIntoView: true });
    },
    setRangeText(text, start = handle.selectionStart, end = handle.selectionEnd, mode = "preserve") {
      const from = clampOffset(start);
      const to = clampOffset(end);
      const insert = String(text);
      const selection = mode === "select" ? { anchor: from, head: from + insert.length }
        : mode === "end" ? { anchor: from + insert.length }
        : mode === "start" ? { anchor: from } : undefined;
      cm.dispatch({ changes: { from, to, insert }, ...(selection ? { selection } : {}), scrollIntoView: true });
    },
    focus() {
      cm.focus();
      activate();
    },
    setAttribute(name, next) {
      cm.contentDOM.setAttribute(name, next);
    },
    getBoundingClientRect() {
      return dom.getBoundingClientRect();
    },
    /** The caret's screen rectangle (already scaled by the board's zoom). */
    caretRect(offset) {
      const rect = cm.coordsAtPos(clampOffset(offset)) || cm.contentDOM.getBoundingClientRect();
      return { left: rect.left, top: rect.top, bottom: rect.bottom };
    },
    addEventListener(type, listener, options) {
      if (listeners[type]) listeners[type].add(listener);
      else if (type === "keydown") dom.addEventListener(type, listener, { ...(typeof options === "object" ? options : {}), capture: true });
      else if (type === "scroll") cm.scrollDOM.addEventListener(type, listener, options);
      else cm.contentDOM.addEventListener(type, listener, options);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      cm.contentDOM.removeEventListener("focusin", activate);
      if (app.workspace?.activeEditor === editor.owner) app.workspace.activeEditor = null;
      try {
        editor.unload?.();
        editor.destroy?.();
      } catch {
        // The editor is gone with its DOM either way.
      }
      dom.remove();
    },
  };
  return handle;
}

/** A table: a row with cells, then the line of dashes that also has a bar. */
const TABLE = /^.*\|.*\r?\n[ \t]{0,3}(?=.*\|)\|?[ \t]*:?-+:?[ \t]*(\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/m;

/** Whether Markdown source uses syntax a plain-text card would show literally. */
function hasMarkdownSyntax(source: string): boolean {
  return /(^|\n)[ \t]{0,3}(#{1,6}[ \t]|[-*+][ \t]|\d+[.)][ \t]|>|```|~~~|(?:-[ \t]*){3,}$)|\*\*\S[\s\S]*?\*\*|(^|[^*\w])\*\S[^*\n]*\*|`[^`\n]+`|\[\[[^\]]+\]\]|\[[^\]\n]+\]\([^)\n]+\)|~~\S[^~\n]*~~|==\S[^=\n]*==/m.test(String(source)) || TABLE.test(String(source));
}

export { createLiveEditor, hasMarkdownSyntax };
