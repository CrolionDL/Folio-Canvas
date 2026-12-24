import { t } from "../i18n/index.ts";
import type { HistoryMark } from "../types/card.ts";
import type { ViewWindow } from "../types/host.ts";
import { element } from "../ui/buttons.ts";
import { contentRange, emphasisAround } from "../ui/palette.ts";
import { createLiveEditor } from "./live-editor.ts";

type EditorInput = (HTMLInputElement | HTMLTextAreaElement | LiveEditor) & {
  selectionStart: number;
  selectionEnd: number;
  addEventListener: HTMLElement["addEventListener"];
  caretRect?: LiveEditor["caretRect"];
};
type LiveEditor = NonNullable<ReturnType<typeof createLiveEditor>>;
export type EditOptions = {
  reference?: string;
  toolbar?: boolean;
  singleLine?: boolean;
  onInput?: () => void;
  topicId?: string;
  selectAll?: boolean;
  /** What is being edited was just added: Escape with nothing typed leaves it as it was added. */
  fresh?: boolean;
  onFinish?: () => void;
};
/** `base`: what an undo of the edit returns to, when the card grew while it was typed in. */
export type SaveEdit = (text: string, formatted: boolean, base?: string) => void;
export type ActiveEditor = {
  /** Where the canvas stood before the card first grew with what was typed. */
  mark?: HistoryMark;
  input: EditorInput;
  source: string;
  save: SaveEdit;
  options: EditOptions;
  live: LiveEditor | null;
  target: HTMLElement;
  formatted?: boolean;
  /** The card was as tall as its text when editing began. */
  fitted?: boolean;
  /** The card grew with the text during this edit. */
  grew?: boolean;
  removeUI?: () => void;
  reposition?: () => void;
};

const AUTHORING = () => [
  ['h1', 'H₁', t("widget.heading1"), 'Alt+1', 'heading-1'],
  ['h2', 'H₂', t("widget.heading2"), 'Alt+2', 'heading-2'],
  ['bold', 'B', t("widget.bold"), 'B', 'bold'],
  ['italic', '𝑰', t("widget.italic"), 'I', 'italic'],
  ['inline', '</>', t("widget.inlineCode"), 'E', 'code'],
  ['code', '{ }', t("widget.codeBlock"), 'Shift+E', 'square-code'],
  ['bullet', '≡', t("widget.bulletedList"), 'Shift+L', 'list'],
  ['numbered', '₁≡', t("widget.numberedList"), 'Shift+O', 'list-ordered'],
  ['task', '☑', t("widget.taskList"), 'Shift+T', 'list-checks'],
  ['quote', '❞', t("widget.quote"), 'Shift+U', 'quote'],
];
const AUTHORING_SHORTCUTS = Object.fromEntries(AUTHORING().map(([action, , , key]) => [key, action]));
const SLASH_COMMANDS = () => [
  ['h1', t("widget.heading1"), 'heading-1', 'heading title bt'],
  ['h2', t("widget.heading2"), 'heading-2', 'heading title bt'],
  ['h3', t("widget.heading3"), 'heading-3', 'heading title bt'],
  ['bullet', t("widget.bulletedList"), 'list', 'bullet ul list'],
  ['numbered', t("widget.numberedList"), 'list-ordered', 'number ol list'],
  ['task', t("widget.taskList"), 'list-checks', 'todo task check db'],
  ['quote', t("widget.quote"), 'quote', 'quote blockquote yy'],
  ['code', t("widget.codeBlock"), 'square-code', 'code dm'],
  ['divider', t("widget.divider"), 'minus', 'divider hr fgx'],
];
/** Marks the text of each line the selection covers, as `markdownEdit` marks one line. */
function markLines(source: string, from: number, to: number, action: string) {
  let value = source.slice(0, from);
  let offset = from;
  for (const line of source.slice(from, to).split('\n')) {
    const lineFrom = offset;
    offset += line.length + 1;
    // Later lines keep their own markers too; the first line's were already left out.
    const span = lineFrom === from ? { from: lineFrom, to: lineFrom + line.length }
      : contentRange(source, lineFrom, lineFrom + line.length);
    value += span.to > span.from
      ? markdownEdit(line, span.from - lineFrom, span.to - lineFrom, action).value + '\n'
      : line + '\n';
  }
  value = value.slice(0, -1);
  return { value: value + source.slice(to), start: from, end: value.length };
}

const editorSubmissions: WeakMap<EventTarget | LiveEditor, ()=>void> = new WeakMap();

function submitCardEditor(input: EventTarget) {
  const submit = editorSubmissions.get(input);
  if (!submit) return false;
  submit();
  return true;
}

function markdownEdit(source: string, from: number, to: number, action: string) {
  if (['bold', 'italic', 'inline'].includes(action) && to > from) {
    // Inline marks go around the text itself: never around a list number, quote or heading marker,
    // a line break or spaces at the ends. A selection over several lines marks each line's text.
    ({ from, to } = contentRange(source, from, to));
    if (source.slice(from, to).includes('\n')) return markLines(source, from, to, action);
  }
  const selected = source.slice(from, to);
  const allBackticks = selected.match(/`+/g) || [];
  const maximumTickRun = allBackticks.reduce((max, run) => Math.max(max, run.length), 0);
  const delimiter = { bold: '**', italic: '*', inline: '`'.repeat(maximumTickRun + 1) }[action];
  if (delimiter) {
    const wrapped = selected && source.slice(Math.max(0, from - delimiter.length), from) === delimiter
      && source.slice(to, to + delimiter.length) === delimiter
      && !(action === 'italic' && (source[from - 2] === '*' || source[to + 1] === '*'));
    if (wrapped) {
      return { value: source.slice(0, from - delimiter.length) + selected + source.slice(to + delimiter.length),
        start: from - delimiter.length, end: to - delimiter.length };
    }
    // The selection took the markers in with the text: take them off.
    if (action !== 'inline' && selected.length > 2 * delimiter.length && emphasisAround(selected) === delimiter) {
      const inner = selected.slice(delimiter.length, -delimiter.length);
      return { value: source.slice(0, from) + inner + source.slice(to), start: from, end: from + inner.length };
    }
    const padding = action === 'inline' && /^`|`$/.test(selected) ? ' ' : '';
    const marker = delimiter + padding;
    return { value: source.slice(0, from) + marker + selected + padding + delimiter + source.slice(to),
      start: from + marker.length, end: to + marker.length };
  }
  if (action === 'divider') {
    const before = source.slice(0, from);
    const after = source.slice(to);
    const line = (before && !before.endsWith('\n') ? '\n' : '') + '---\n';
    const caret = from + line.length;
    return { value: before + line + after, start: caret, end: caret };
  }
  if (action === 'code') {
    const fence = '`'.repeat(Math.max(maximumTickRun + 1, 3));
    const prefix = (from > 0 && source[from - 1] !== '\n' ? '\n' : '') + fence + '\n';
    const suffix = (selected.endsWith('\n') ? '' : '\n') + fence + (source[to] === '\n' ? '' : '\n');
    return { value: source.slice(0, from) + prefix + selected + suffix + source.slice(to),
      start: from + prefix.length, end: to + prefix.length };
  }
  const start = from === 0 ? 0 : source.lastIndexOf('\n', from - 1) + 1;
  const endAt = to > from && source[to - 1] === '\n' ? to - 1 : to;
  const newline = source.indexOf('\n', endAt);
  const end = newline === -1 ? source.length : newline;
  const lines = source.slice(start, end).split('\n');
  const prefixes: Record<string,string> = {
    h1: '# ', h2: '## ', h3: '### ', bullet: '- ', numbered: '1. ', task: '- [ ] ', quote: '> ',
  };
  const patterns: Record<string,RegExp> = {
    h1: /^(#{1,6})[ \t]+/, h2: /^(#{1,6})[ \t]+/, h3: /^(#{1,6})[ \t]+/,
    bullet: /^[-+*][ \t]+(?!\[[ xX]\])/, numbered: /^\d+[.)][ \t]+/,
    task: /^[-+*][ \t]+\[[ xX]\][ \t]+/, quote: /^>[ \t]?/,
  };
  const pattern = patterns[action];
  if (!pattern) return { value: source, start: from, end: to };
  let index = 0;
  const changed = lines.map((line) => {
    if (lines.length > 1 && !line.trim()) return line;
    const [, indent, contents] = (line.match(/^([ \t]*)(.*)$/) as RegExpMatchArray);
    const present = contents.match(pattern)?.[0];
    const prefix = action === 'numbered' ? `${++index}. ` : prefixes[action];
    if (present && (!action.startsWith('h') || present.trim() === prefix.trim())) {
      return indent + contents.slice(present.length);
    }
    const plain = present ? contents.slice(present.length)
      : ['task', 'bullet', 'numbered'].includes(action) ? contents.replace(/^(?:[-+*]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?/, '') : contents;
    return indent + prefix + plain;
  }).join('\n');
  const position = from === to ? Math.max(start, Math.min(from + changed.length - (end - start), start + changed.length)) : start;
  return { value: source.slice(0, start) + changed + source.slice(end),
    start: position, end: from === to ? position : start + changed.length };
}

function authoringShortcut(event: KeyboardEvent) {
  if (!(event.metaKey || event.ctrlKey)) return '';
  const key = /^(?:Key[A-Z]|Digit[0-9])$/.test(event.code) ? event.code.slice(-1) : event.key.toUpperCase();
  const shortcut = `${event.altKey ? 'Alt+' : ''}${event.shiftKey ? 'Shift+' : ''}${key}`;
  return AUTHORING_SHORTCUTS[shortcut] || '';
}

function textCaret(input: EditorInput, position: number, zoom: number) {
  if (!('clientWidth' in input)) return input.caretRect(position);
  const win = (input.ownerDocument.defaultView as ViewWindow);
  const css = win.getComputedStyle(input);
  const mirror = element(input.ownerDocument.body, 'div');
  Object.assign(mirror.style, {
    position: 'fixed', left: '-10000px', top: '0', visibility: 'hidden',
    width: input.clientWidth + 'px', boxSizing: 'border-box', whiteSpace: 'pre-wrap',
    overflowWrap: 'break-word', fontFamily: css.fontFamily, fontSize: css.fontSize,
    fontWeight: css.fontWeight, fontStyle: css.fontStyle, lineHeight: css.lineHeight,
    letterSpacing: css.letterSpacing, tabSize: css.tabSize, padding: css.padding, textAlign: css.textAlign,
  });
  mirror.textContent = input.value.slice(0, position);
  const marker = input.ownerDocument.createTextNode(input.value.slice(position) || '\u200b');
  element(mirror, 'span').append(marker);
  const first = input.ownerDocument.createRange();
  first.setStart(marker, 0);
  first.setEnd(marker, 1);
  const caret = first.getBoundingClientRect();
  const origin = mirror.getBoundingClientRect();
  const rect = input.getBoundingClientRect();
  const left = Math.max(rect.left, Math.min(rect.right,
    rect.left + (input.clientLeft + caret.left - origin.left - input.scrollLeft) * zoom));
  const lineHeight = caret.height * zoom;
  const top = Math.max(rect.top, Math.min(rect.bottom - lineHeight,
    rect.top + (input.clientTop + caret.top - origin.top - input.scrollTop) * zoom));
  mirror.remove();
  return { left, top, bottom: top + lineHeight };
}

export {
  AUTHORING, authoringShortcut, editorSubmissions, markdownEdit, SLASH_COMMANDS, submitCardEditor,
  textCaret, type EditorInput, type LiveEditor,
};
