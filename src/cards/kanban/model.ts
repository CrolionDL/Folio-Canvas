import { t } from "../../i18n/index.ts";
/**
 * Kanban cards (`folio.kind: "kanban"`): the card's Markdown text is the
 * board. Each `## Column` heading starts a column and the list items under it are its cards
 * (`- [ ] item`, `- [x] done`, or `- item` without a box); an indented line continues the card
 * above. Items before the first heading form an untitled first column.
 *
 * Every edit here rewrites only the lines it touches, so the rest of the Markdown keeps its
 * bytes: other text under a column, blank lines and bullet styles stay as they were.
 */

const HEADING = /^#{1,6}\s+(.*)$/;
const ITEM = /^(\s*[-*+]\s+)(?:\[([ xX])\]\s*)?(.*)$/;
const CONTINUATION = /^\s{2,}\S/;

interface KanbanItem {
  start: number; // First line of the card (inclusive).
  end: number; // Line after the card (exclusive).
  prefix: string; // The bullet and whitespace before the box.
  done: boolean | null; // Checked state; null when the item has no box.
  text: string; // The card's text (continuation lines joined with "\n").
}

interface KanbanColumn {
  title: string; // The heading text; "" for an untitled first column.
  head: number; // Line of the heading; -1 when the column has none.
  start: number; // First line of the column (inclusive).
  end: number; // Line after the column (exclusive).
  items: KanbanItem[];
}

interface KanbanBoard {
  lines: string[]; // The source split into lines.
  columns: KanbanColumn[];
}

function parseKanban(text: string | null | undefined): KanbanBoard {
  const lines = String(text ?? "").split("\n");
  const columns: KanbanColumn[] = [];
  let column: KanbanColumn | null = null;
  let item: KanbanItem | null = null;
  lines.forEach((line, index) => {
    const heading = HEADING.exec(line);
    if (heading) {
      if (column) column.end = index;
      column = { title: heading[1].trim(), head: index, start: index, end: lines.length, items: [] };
      columns.push(column);
      item = null;
      return;
    }
    const entry = ITEM.exec(line);
    if (entry) {
      if (!column) {
        column = { title: "", head: -1, start: 0, end: lines.length, items: [] };
        columns.push(column);
      }
      item = {
        start: index, end: index + 1, prefix: entry[1],
        done: entry[2] === undefined ? null : entry[2] !== " ",
        text: entry[3],
      };
      column.items.push(item);
      return;
    }
    if (item && CONTINUATION.test(line)) {
      item.text += "\n" + line.trim();
      item.end = index + 1;
      return;
    }
    // Any other line (a blank, a paragraph) ends the current card but stays in the column.
    item = null;
  });
  return { lines, columns };
}

const join = (lines: string[]) => lines.join("\n");

/** The lines of a card: its first line keeps the bullet and box, the rest are indented. */
function itemLines(prefix: string, done: boolean | null, text: string): string[] {
  const [first, ...rest] = String(text).split("\n");
  const box = done === null ? "" : done ? "[x] " : "[ ] ";
  return [`${prefix}${box}${first}`, ...rest.map((line) => `  ${line}`)];
}

function locate(text: string | null | undefined, ci: number, ii: number): { board: KanbanBoard, column: KanbanColumn | undefined, item: KanbanItem | undefined } {
  const board = parseKanban(text);
  const column = board.columns[ci];
  const item = column?.items[ii];
  return { board, column, item };
}

function toggleItem(text: string, ci: number, ii: number): string {
  const { board, item } = locate(text, ci, ii);
  if (!item || item.done === null) return text;
  const lines = board.lines.slice();
  lines[item.start] = lines[item.start].replace(/\[([ xX])\]/, item.done ? "[ ]" : "[x]");
  return join(lines);
}

function setItemText(text: string, ci: number, ii: number, value: string): string {
  const { board, item } = locate(text, ci, ii);
  if (!item) return text;
  const lines = board.lines.slice();
  lines.splice(item.start, item.end - item.start, ...itemLines(item.prefix, item.done, value));
  return join(lines);
}

function removeItem(text: string, ci: number, ii: number): string {
  const { board, item } = locate(text, ci, ii);
  if (!item) return text;
  const lines = board.lines.slice();
  lines.splice(item.start, item.end - item.start);
  return join(lines);
}

/** Where a new card goes in a column: after its last card, else under its heading. */
function insertionLine(column: KanbanColumn): number {
  return column.items.length ? (column.items.at(-1) as KanbanItem).end : column.head + 1;
}

/** Inserts `lines` as card `index` of column `ci` (the end of the column by default). */
function insertLines(text: string, ci: number, index: number, entry: string[]): string {
  const board = parseKanban(text);
  const column = board.columns[ci];
  if (!column) return text;
  const at = index < column.items.length ? column.items[index].start : insertionLine(column);
  const lines = board.lines.slice();
  lines.splice(at, 0, ...entry);
  return join(lines);
}

function addItem(text: string, ci: number, value: string, index: number = Infinity): string {
  const column = parseKanban(text).columns[ci];
  if (!column) return text;
  // New cards follow the column's own bullet style and always get a box.
  const prefix = (column.items.at(-1)?.prefix ?? "- ").replace(/^\s+/, "");
  return insertLines(text, ci, index, itemLines(prefix, false, value));
}

/** Moves card `ii` of column `ci` to position `index` of column `to` (positions before the move). */
function moveItem(text: string, ci: number, ii: number, to: number, index: number): string {
  const { board, item } = locate(text, ci, ii);
  if (!item || !board.columns[to]) return text;
  const moved = board.lines.slice(item.start, item.end);
  const lines = board.lines.slice();
  lines.splice(item.start, item.end - item.start);
  const target = to === ci && index > ii ? index - 1 : index;
  if (to === ci && target === ii) return text;
  // An untitled first column exists only through its cards: moving its last one away removes it.
  const source = board.columns[ci];
  const vanished = source.head < 0 && source.items.length === 1 && to !== ci;
  return insertLines(join(lines), vanished && to > ci ? to - 1 : to, target, moved);
}

function renameColumn(text: string, ci: number, title: string): string {
  const board = parseKanban(text);
  const column = board.columns[ci];
  const name = String(title).trim();
  if (!column || !name || name === column.title) return text;
  const lines = board.lines.slice();
  if (column.head < 0) lines.splice(column.start, 0, `## ${name}`, "");
  else lines[column.head] = lines[column.head].replace(/^(#{1,6}\s+).*$/, `$1${name}`);
  return join(lines);
}

function removeColumn(text: string, ci: number): string {
  const board = parseKanban(text);
  const column = board.columns[ci];
  if (!column) return text;
  const lines = board.lines.slice();
  lines.splice(column.start, column.end - column.start);
  while (lines.length > 1 && lines.at(-1) === "" && lines.at(-2) === "") lines.pop();
  return join(lines);
}

/** Swaps column `ci` with its neighbour (`step` -1 or 1); an untitled first column stays put. */
function moveColumn(text: string, ci: number, step: number): string {
  const board = parseKanban(text);
  const a = board.columns[Math.min(ci, ci + step)];
  const b = board.columns[Math.max(ci, ci + step)];
  if (!a || !b || a.head < 0 || b.head < 0) return text;
  const core = (column: KanbanColumn) => {
    let end = column.end;
    while (end > column.start + 1 && board.lines[end - 1].trim() === "") end--;
    return { lines: board.lines.slice(column.start, end), gap: board.lines.slice(end, column.end) };
  };
  const first = core(a);
  const second = core(b);
  const lines = board.lines.slice();
  // The blank lines between the two columns stay between them.
  const gap = first.gap.length ? first.gap : [""];
  lines.splice(a.start, b.end - a.start, ...second.lines, ...gap, ...first.lines, ...second.gap);
  return join(lines);
}

function addColumn(text: string | null | undefined, title: string): string {
  const source = String(text ?? "");
  const body = source.replace(/\s+$/, "");
  const tail = source.slice(body.length);
  return (body ? `${body}\n\n` : "") + `## ${title}` + (tail.endsWith("\n") ? "\n" : "");
}

function clearDone(text: string, ci: number): string {
  const board = parseKanban(text);
  const column = board.columns[ci];
  if (!column) return text;
  const lines = board.lines.slice();
  for (const item of column.items.slice().reverse())
    if (item.done) lines.splice(item.start, item.end - item.start);
  return join(lines);
}

function newKanbanText(titles: string[] = [t("widget.toDo"), t("widget.inProgress"), t("widget.done")]): string {
  return titles.map((title) => `## ${title}`).join("\n\n");
}

/** What the card shows when it is drawn small: column names and card counts. */
function kanbanSummary(text: string | null | undefined): string {
  return parseKanban(text).columns.map((column) => `${column.title || t("widget.untitled")} ${column.items.length}`).join(" · ");
}

export {
  addColumn, addItem, clearDone, kanbanSummary, moveColumn, moveItem, newKanbanText, parseKanban,
  removeColumn, removeItem, renameColumn, setItemText, toggleItem, type KanbanColumn,
};
