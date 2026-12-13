"use strict";

/**
 * Live-preview Markdown editing with Obsidian's own editor: the CodeMirror live preview that
 * native Canvas cards use. Obsidian does not export its class, so it is taken from a throwaway
 * embedded Markdown view (`app.embedRegistry`), a private interface. Wherever that is missing or
 * fails, `createLiveEditor` returns null and the card keeps its plain Markdown textarea.
 *
 * The editor edits the Markdown source itself, so the saved text is exactly what was typed.
 */

const editorClasses = new WeakMap();

function resolveEditorClass(app) {
  if (!app || typeof app !== "object") return null;
  if (editorClasses.has(app)) return editorClasses.get(app);
  let found = null;
  try {
    const embed = app.embedRegistry?.embedByExtension?.md;
    if (typeof embed === "function") {
      const widget = embed({ app, containerEl: createDiv(), state: {} }, null, "");
      widget.editable = true;
      widget.showEditor();
      const base = Object.getPrototypeOf(Object.getPrototypeOf(widget.editMode))?.constructor;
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
function createLiveEditor(app, parent, { value = "", file = null, className = "" } = {}) {
  const Base = resolveEditorClass(app);
  if (!Base) return null;
  const doc = parent.ownerDocument;
  const dom = doc.createElement("div");
  dom.className = ("folio-live-editor " + className).trim();
  parent.append(dom);
  const listeners = { input: new Set(), select: new Set() };
  const emit = (type) => {
    for (const listener of listeners[type]) listener(new Event(type));
  };
  let editor;
  try {
    class LiveEditor extends Base {
      constructor() {
        super(app, dom, { app, onMarkdownScroll() {}, getMode: () => "source" });
        this.owner.editMode = this;
        this.owner.editor = this.editor;
        if (file) this.owner.file = file;
      }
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
  const length = () => cm.state.doc.length;
  const clampOffset = (offset) => Math.max(0, Math.min(Number(offset) || 0, length()));
  let destroyed = false;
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

/** Whether Markdown source uses syntax a plain-text card would show literally. */
function hasMarkdownSyntax(source) {
  return /(^|\n)[ \t]{0,3}(#{1,6}[ \t]|[-*+][ \t]|\d+[.)][ \t]|>|```|~~~|(?:-[ \t]*){3,}$)|\*\*\S[\s\S]*?\*\*|(^|[^*\w])\*\S[^*\n]*\*|`[^`\n]+`|\[\[[^\]]+\]\]|\[[^\]\n]+\]\([^)\n]+\)|~~\S[^~\n]*~~|==\S[^=\n]*==/m.test(String(source));
}

module.exports = { createLiveEditor, hasMarkdownSyntax };
