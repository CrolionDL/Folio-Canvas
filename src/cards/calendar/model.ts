import { language, locale, t } from "../../i18n/index.ts";
import type { CalendarDayStyle, CalendarNote, CanvasEdge, CanvasNode, FolioNodeData } from "../../types/canvas.ts";
import type { CalendarItem } from "../../types/card.ts";

/**
 * Calendar cards (`folio.kind: "calendar"`). The calendar's own data
 * lives in `folio`: `notes` ({id, date, text, color?, importance?, done?}), `days` (per-date colour,
 * importance, picture), `title`, `anchor` (the month or week shown), `mode` ("month" or "week";
 * weeks start on Monday) and `locked`. The card text mirrors the notes as a dated list, so core
 * Canvas shows something readable.
 *
 * To-dos in other text cards that carry a due date in the Tasks plugin form
 * (`- [ ] text 📅 2026-10-21`) appear on their day too: on every calendar, or, for a card connected
 * to calendars by lines, only on those.
 */

const pad2 = (n: number) => String(n).padStart(2, "0");
const isISO = (value: unknown) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
const DAY_MS = 86400000;
/** Days since 1970-01-01 for a YYYY-MM-DD date (out-of-range parts roll over, as in Date.UTC). */
const dayIndex = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / DAY_MS;
const dateOfIndex = (index: number) => new Date(index * DAY_MS).toISOString().slice(0, 10);
const addDays = (iso: string, n: number) => dateOfIndex(dayIndex(iso) + n);
const todayISO = (now = new Date()) => `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
/** 0 = Monday … 6 = Sunday. */
const weekday = (iso: string) => (new Date(dayIndex(iso) * DAY_MS).getUTCDay() + 6) % 7;
const weekStart = (iso: string) => addDays(iso, -weekday(iso));
const monthStart = (iso: string) => `${iso.slice(0, 7)}-01`;

const IMPORTANCE = ["low", "medium", "high"];
const plain = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);

function readCalendar(folio: FolioNodeData = {}, text?: string) {
  // Earlier calendars kept their default title only in the Markdown mirror.
  const mirrored = /^### 📅 ([^\r\n]+)/.exec(text ?? "")?.[1];
  const notes = Array.isArray(folio.notes) ? folio.notes.filter((note) => plain(note) && isISO(note.date)) : [];
  return {
    notes,
    days: plain(folio.days) ? folio.days : {},
    title: typeof folio.title === "string" && folio.title ? folio.title : mirrored || t("widget.calendar"),
    anchor: isISO(folio.anchor) ? folio.anchor : null,
    mode: folio.mode === "week" ? "week" : "month",
    locked: folio.locked === true,
  };
}

/** The dates a calendar shows: six weeks around its month, or its one week. */
function visibleDays(anchor: string, mode: string) {
  const start = mode === "week" ? weekStart(anchor) : weekStart(monthStart(anchor));
  return Array.from({ length: mode === "week" ? 7 : 42 }, (_, i) => addDays(start, i));
}

/** The anchor one page back or on. */
function stepAnchor(anchor: string, mode: string, step: number) {
  if (mode === "week") return addDays(anchor, 7 * step);
  return monthStart(addDays(monthStart(anchor), step < 0 ? -1 : 32));
}

// ISO dates are civil days. Never shift a label to the previous day in a western time zone.
function calendarFormat(options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat(locale(), { ...options, timeZone: "UTC" });
}

function monthLabel(iso: string) {
  return calendarFormat({ year: "numeric", month: "long" }).format(new Date(iso));
}

function weekLabel(iso: string) {
  const start = weekStart(iso);
  const end = addDays(start, 6);
  const format = calendarFormat({ month: "short", day: "numeric" });
  // Chinese formatRange uses numeric slashes. Keep the written month and omit a repeated month.
  if (language() === "zh") {
    const last = start.slice(0, 7) === end.slice(0, 7) ? calendarFormat({ day: "numeric" }) : format;
    return format.format(new Date(start)) + " – " + last.format(new Date(end));
  }
  return format.formatRange(new Date(start), new Date(end));
}

function weekdayLabels() {
  const format = calendarFormat({ weekday: language() === "zh" ? "narrow" : "short" });
  return Array.from({ length: 7 }, (_, i) => format.format(Date.UTC(2024, 0, 1 + i)));
}

/** What core Canvas shows: the notes by date (struck through when done). */
function calendarText(title: string, notes: CalendarNote[]) {
  let text = "### 📅 " + title;
  for (const note of [...notes].sort(byDate)) {
    const body = note.done ? "~~" + note.text + "~~" : note.text;
    text += "\n- " + note.date + " " + body;
  }
  return text;
}

/** Orders ISO dates oldest first; equal dates keep their order. */
function byDate(a: {date:string}, b: {date:string}) {
  return a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
}

function newCalendarFields(): import("../../types/canvas.ts").TextCardFields<"calendar"> {
  const title = t("widget.calendar");
  return { type: "text", text: calendarText(title, []), folio: { kind: "calendar", title } };
}

/**
 * Applies `change` to a copy of the calendar's `folio` and returns the node fields to write: the new
 * `folio`, and the text when the notes or title changed. View state (anchor, mode, lock) leaves the
 * text alone.
 */
function calendarPatch(node: CanvasNode, change: (data:FolioNodeData)=>void) {
  const folio = { ...(plain(node.folio) ? node.folio : {}) };
  change(folio);
  const before = readCalendar(node.folio, node.text);
  const after = readCalendar(folio, node.folio?.title ? undefined : node.text);
  const textual = JSON.stringify([before.title, before.notes]) !== JSON.stringify([after.title, after.notes]);
  return textual ? { folio, text: calendarText(after.title, after.notes) } : { folio };
}

function noteId() {
  return (typeof crypto === "object" && crypto.randomUUID?.().replaceAll("-", "").slice(0, 12))
    || `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/** The fields of a day style the calendar manages. */
const DAY_FIELDS = ["color", "importance", "image"];

/** Stores `value` under `key`, or removes the key when `value` has no fields. */
function setOrRemove<T extends object>(target: T, key: keyof T, value: T[keyof T] & object) {
  if (Object.keys(value).length === 0) delete target[key];
  else target[key] = value;
}

/** Day style with empty fields dropped; null when nothing is left. */
function cleanDay(style: CalendarDayStyle) {
  const out: CalendarDayStyle = {};
  if (style.color) out.color = style.color;
  if (style.importance && IMPORTANCE.includes(style.importance)) out.importance = style.importance;
  if (style.image) out.image = style.image;
  return Object.keys(out).length ? out : null;
}

// ── to-dos with a due date, in any text card ────────────────────

/** A list item with a checkbox: the bullet, the box's mark and the spaces after it. */
const CHECKBOX = /^\s*[-*+]\s+\[(.)\]\s+/u;
/** A due date in the Tasks plugin's form, the calendar emoji then YYYY-MM-DD. */
const DUE_DATE = /📅\s*(\d{4}-\d{2}-\d{2})/u;

/** The checkbox mark, the text around the due date, and the date of one line; null if it has none. */
function dueTask(line: string) {
  const box = CHECKBOX.exec(line);
  if (!box) return null;
  const body = line.slice(box[0].length);
  const due = DUE_DATE.exec(body);
  if (!due) return null;
  const before = body.slice(0, due.index).trimEnd();
  const after = body.slice(due.index + due[0].length);
  return { mark: box[1], text: before + after, date: due[1] };
}

function datedTasks(node: CanvasNode): CalendarItem[] {
  if (node?.type !== "text" || typeof node.text !== "string" || !node.text.includes("📅")) return [];
  const out = [];
  const lines = node.text.split("\n");
  for (let index = 0; index < lines.length; index++) {
    const task = dueTask(lines[index]);
    if (!task || !isISO(task.date)) continue;
    const label = task.text.replace(/[*_`~=]|\[\[|\]\]/g, "").trim() || t("widget.untitled");
    out.push({ key: node.id + ":" + index, date: task.date, label, done: task.mark !== " ", color: node.color, task: { nodeId: node.id, line: index } });
  }
  return out;
}

function moveTaskDate(text: string|undefined, line: number, date: string) {
  const lines = String(text).split("\n");
  const current = lines[line];
  const due = current ? DUE_DATE.exec(current) : null;
  if (due) lines[line] = current.slice(0, due.index) + "📅 " + date + current.slice(due.index + due[0].length);
  return lines.join("\n");
}

function toggleTaskLine(text: string|undefined, line: number) {
  const lines = String(text).split("\n");
  const current = lines[line];
  if (current && /^\s*(?:[-*+]|\d+[.)])\s+\[(.)\]/.test(current))
    lines[line] = current.replace(/\[(.)\]/, (_, mark) => (mark === " " ? "[x]" : "[ ]"));
  return lines.join("\n");
}

/** The source line of each to-do box in rendered order, skipping fenced code. */
function taskLines(text: string|undefined) {
  const out: number[] = [];
  let fence: string|null = null;
  String(text ?? "").split("\n").forEach((line, index) => {
    const marker = /^\s*(`{3,}|~{3,})/.exec(line);
    if (marker) {
      if (!fence) fence = marker[1][0];
      else if (marker[1][0] === fence) fence = null;
      return;
    }
    if (!fence && /^\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[(.)\]/.test(line)) out.push(index);
  });
  return out;
}

type Link = Pick<CanvasEdge, "fromNode" | "toNode">;

/**
 * The calendars each card is connected to by a line (either way, native or Folio's own). A card
 * with to-dos connected to a calendar belongs to it: its dated to-dos show only on the calendars
 * it connects to.
 */
function calendarLinks(nodes: CanvasNode[], links: Link[] = []) {
  const calendars = new Set(nodes.filter(n => n.folio?.kind === "calendar").map(n => n.id));
  const bound: Map<string, Set<string>> = new Map();
  for (const { fromNode, toNode } of links) {
    if (!fromNode || !toNode || fromNode === toNode) continue;
    for (const [card, calendar] of [[fromNode, toNode], [toNode, fromNode]]) {
      if (!calendars.has(calendar) || calendars.has(card)) continue;
      const set = bound.get(card) ?? new Set();
      set.add(calendar);
      bound.set(card, set);
    }
  }
  return bound;
}

/** The dated to-dos of other cards a calendar shows: those connected to it, and, unless it collects
 *  none (`collectTasks: false`), those of cards connected to no calendar. */
function calendarTasks(node: CanvasNode, nodes: CanvasNode[] = [], links: Link[] = []) {
  const bound = calendarLinks(nodes, links);
  const collect = node.folio?.collectTasks !== false;
  return nodes.filter(other => other.id !== node.id)
    .filter(other => bound.has(other.id) ? (bound.get(other.id) as Set<string>).has(node.id) : collect)
    .flatMap(datedTasks);
}

/** Everything a calendar shows: its notes and the dated to-dos in other cards, by day. */
function calendarItems(node: CanvasNode, nodes: CanvasNode[] = [], links: Link[] = []) {
  const { notes } = readCalendar(node.folio, node.text);
  const items: CalendarItem[] = notes.map((note) => ({
    key: note.id, date: note.date, label: note.text || t("widget.untitled"), color: note.color,
    importance: note.importance, done: note.done === true, note,
  }));
  items.push(...calendarTasks(node, nodes, links));
  const visible = node.folio?.showDone === false ? items.filter(item => !item.done) : items;
  return visible.sort((a, b) => byDate(a, b) || a.label.localeCompare(b.label));
}

function notesOf(folio: FolioNodeData) {
  return Array.isArray(folio.notes) ? folio.notes : [];
}

function withField(note: CalendarNote, field: string, value: string|boolean|undefined) {
  const next = { ...note };
  if (value) next[field] = value;
  else delete next[field];
  return next;
}

function withDone(note: CalendarNote, done: boolean) {
  return withField(note, "done", done ? true : undefined);
}

export {
  addDays, calendarItems, calendarLinks, calendarPatch, calendarTasks, calendarText, cleanDay, datedTasks, DAY_FIELDS, IMPORTANCE,
  calendarFormat, weekdayLabels, isISO, monthLabel, monthStart, moveTaskDate, newCalendarFields, noteId, notesOf, plain, readCalendar,
  setOrRemove, stepAnchor, taskLines, todayISO, toggleTaskLine, visibleDays, weekday, weekLabel,
  weekStart, withDone, withField,
};
