/**
 * Live-preview Markdown editing with Obsidian's own editor: the CodeMirror live preview that
 * native Canvas cards use. Obsidian does not export its class, so it is taken from a throwaway
 * embedded Markdown view (`app.embedRegistry`), a private interface. Wherever that is missing or
 * fails, `createLiveEditor` returns null and the card keeps its plain Markdown textarea.
 *
 * The editor edits the Markdown source itself, so the saved text is exactly what was typed.
 */

/** @typedef {import("obsidian").App} ObsidianApp */
/** @typedef {import("obsidian").TFile} TFile */

/**
 * The private `app.embedRegistry`: maps a file extension to the constructor of
 * the embedded view that renders it.
 * @typedef {object} EmbedRegistry
 * @property {{ md?: EmbedConstructor } | undefined} [embedByExtension]
 */

/**
 * Render context handed to the embedded view constructor when discovering the
 * editor class; there is no real file behind it.
 * @typedef {object} EmbedContext
 * @property {ObsidianApp} app
 * @property {HTMLElement} containerEl
 * @property {Record<string, unknown>} state
 */

/**
 * The throwaway embedded Markdown view; only the surface used to reach the
 * editor class is described.
 * @typedef {object} EmbedWidget
 * @property {boolean} editable
 * @property {() => void} showEditor
 * @property {object} editMode
 * @property {() => void} unload
 */

/**
 * Constructor for the embedded Markdown view. Obsidian types it loosely, so
 * the expected signature is described locally.
 * @typedef {(context: EmbedContext, file: TFile | null, path: string) => EmbedWidget} EmbedConstructor
 */

/**
 * Owner config the live editor base class expects, as wired by the embedded
 * view's owner: the app, a scroll callback and a mode getter.
 * @typedef {object} LiveOwnerConfig
 * @property {ObsidianApp} app
 * @property {() => void} onMarkdownScroll
 * @property {() => string} getMode
 */

/**
 * CodeMirror view update, narrowed to the flag the editor watches.
 * @typedef {object} CmViewUpdate
 * @property {boolean} [selectionSet]
 */

/**
 * The private live-preview editor base class, lifted from the embedded view's
 * prototype chain (two levels up from its `editMode`). Obsidian does not
 * export it. Constructed as `new Base(app, container, config)`; the instance
 * exposes the owner the workspace tracks, the CodeMirror-backed editor and
 * `onUpdate`.
 * @typedef {{
 *   new (app: ObsidianApp, containerEl: HTMLElement, config: LiveOwnerConfig): LiveEditorInstance;
 *   prototype: { onUpdate?: (update: CmViewUpdate | null, changed: boolean) => void };
 * }} LiveEditorBase
 */

/**
 * Obsidian's Editor wrapper: the public surface plus the private CodeMirror
 * view in its `cm` field.
 * @typedef {import("obsidian").Editor & {cm?: CmView}} ObsidianEditor
 */

/**
 * The live editor instance itself.
 * @typedef {{
 *   owner: import("obsidian").MarkdownFileInfo & {editMode?: unknown, file: TFile | null},
 *   editor: ObsidianEditor,
 *   set(data: string, clear: boolean): void,
 *   unload(): void,
 *   destroy(): void,
 *   onUpdate(update: CmViewUpdate | null, changed: boolean): void
 * }} LiveEditorInstance
 */

/**
 * The slice of CodeMirror's editor view the handle relies on. Mirrors
 * `@codemirror/view`.EditorView; described locally because the plugin sources
 * do not import the CodeMirror packages.
 * @typedef {object} CmView
 * @property {CmState} state
 * @property {(spec: CmTransaction) => void} dispatch
 * @property {HTMLElement} contentDOM
 * @property {HTMLElement} scrollDOM
 * @property {() => void} focus
 * @property {(pos: number, side?: number) => { left: number, right: number, top: number, bottom: number } | null} coordsAtPos
 */

/**
 * @typedef {object} CmState
 * @property {{ length: number, toString(): string }} doc
 * @property {{ main: { from: number, to: number } }} selection
 */

/**
 * @typedef {object} CmTransaction
 * @property {{ from: number, to: number, insert: string }} [changes]
 * @property {{ anchor: number, head?: number }} [selection]
 * @property {boolean} [scrollIntoView]
 */

/**
 * The textarea-like handle the board edits through: `value` and selection
 * getters, `setRangeText`, focus and event wiring (keydown listeners run in
 * the capture phase, ahead of the editor's own keymap), plus the live
 * editor's own `caretRect`, `dom`, `contentDOM` and `destroy`.
 * @typedef {object} LiveTextHandle
 * @property {HTMLElement} dom
 * @property {HTMLElement} contentDOM
 * @property {Document} ownerDocument
 * @property {boolean} live
 * @property {string} value
 * @property {number} selectionStart
 * @property {number} selectionEnd
 * @property {boolean} isConnected
 * @property {(start: number, end?: number) => void} setSelectionRange
 * @property {(text: string, start?: number, end?: number, mode?: string) => void} setRangeText
 * @property {() => void} focus
 * @property {(name: string, next: string) => void} setAttribute
 * @property {() => DOMRect} getBoundingClientRect
 * @property {(offset: number) => { left: number, top: number, bottom: number }} caretRect
 * @property {(type: string, listener: EventListener, options?: boolean | AddEventListenerOptions) => void} addEventListener
 * @property {() => void} destroy
 */

/** @type {WeakMap<object, LiveEditorBase | null>} */
const editorClasses = new WeakMap();

/**
 * Finds the live editor base class for this app, via a throwaway embedded
 * Markdown view. Caches the result (including failure) per app.
 * @param {ObsidianApp & { embedRegistry?: EmbedRegistry }} app
 * @returns {LiveEditorBase | null}
 */
function resolveEditorClass(app) {
  if (!app || typeof app !== "object") return null;
  if (editorClasses.has(app)) return /** @type {LiveEditorBase | null} */ (editorClasses.get(app));
  /** @type {LiveEditorBase | null} */
  let found = null;
  try {
    const embed = app.embedRegistry?.embedByExtension?.md;
    if (typeof embed === "function") {
      const widget = embed({ app, containerEl: createDiv(), state: {} }, null, "");
      widget.editable = true;
      widget.showEditor();
      const base = /** @type {LiveEditorBase | null | undefined} */ (
        /** @type {(o: unknown) => object | null} */ (Object.getPrototypeOf)(
          Object.getPrototypeOf(widget.editMode)
        )?.constructor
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
 * @param {ObsidianApp & { embedRegistry?: EmbedRegistry }} app
 * @param {HTMLElement} parent
 * @param {{ value?: string, file?: TFile | null, className?: string }} [options]
 * @returns {LiveTextHandle | null}
 */
function createLiveEditor(app, parent, { value = "", file = null, className = "" } = {}) {
  const Base = resolveEditorClass(app);
  if (!Base) return null;
  const doc = parent.ownerDocument;
  const dom = doc.createElement("div");
  dom.className = ("folio-live-editor " + className).trim();
  parent.append(dom);
  /** @type {Record<string, Set<EventListener>>} */
  const listeners = { input: new Set(), select: new Set() };
  /** @type {(type: "input" | "select") => void} */
  const emit = (type) => {
    for (const listener of listeners[type]) listener(new Event(type));
  };
  /** @type {LiveEditorInstance | undefined} */
  let editor;
  try {
    class LiveEditor extends Base {
      constructor() {
        super(app, dom, { app, onMarkdownScroll() {}, getMode: () => "source" });
        this.owner.editMode = this;
        this.owner.editor = this.editor;
        if (file) this.owner.file = file;
      }
      /**
       * @param {CmViewUpdate | null} update
       * @param {boolean} changed
       */
      onUpdate(update, changed) {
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
  // Link suggestions and editor commands follow the workspace's active editor.
  const activate = () => {
    if (app.workspace) app.workspace.activeEditor = editor.owner;
  };
  cm.contentDOM.addEventListener("focusin", activate);
  /** @type {() => number} */
  const length = () => cm.state.doc.length;
  /** @type {(offset: number) => number} */
  const clampOffset = (offset) => Math.max(0, Math.min(Number(offset) || 0, length()));
  let destroyed = false;
  /** @type {LiveTextHandle} */
  const handle = {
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

/** Whether Markdown source uses syntax a plain-text card would show literally.
 * @param {string} source
 * @returns {boolean}
 */
function hasMarkdownSyntax(source) {
  return /(^|\n)[ \t]{0,3}(#{1,6}[ \t]|[-*+][ \t]|\d+[.)][ \t]|>|```|~~~|(?:-[ \t]*){3,}$)|\*\*\S[\s\S]*?\*\*|(^|[^*\w])\*\S[^*\n]*\*|`[^`\n]+`|\[\[[^\]]+\]\]|\[[^\]\n]+\]\([^)\n]+\)|~~\S[^~\n]*~~|==\S[^=\n]*==/m.test(String(source));
}

export { createLiveEditor, hasMarkdownSyntax };
