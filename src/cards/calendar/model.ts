import { language, locale, t } from "../../i18n/index.ts";
import type { CalendarDayStyle, CalendarNote, CanvasEdge, CanvasNode, FolioNodeData } from "../../types/canvas.ts";
import type { CalendarItem, FolioTask, TaskDateFormat } from "../../types/card.ts";
import type { HistoryUpdate } from "../../core/document.ts";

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
    const span = isISO(note.endDate) && (note.endDate as string) > note.date ? `${note.date}~${note.endDate}` : note.date;
    text += "\n- " + span + " " + body;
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

/** Navigation persists across content undo without copying notes, dates or titles between steps. */
export function calendarViewUpdate(id: string, { anchor, mode, locked }: FolioNodeData): HistoryUpdate {
  const view = { anchor, mode, locked };
  return {
    key: "calendar:" + id,
    apply(draft) {
      const folio = draft.nodes?.find(n => n.id === id)?.folio;
      if (folio?.kind !== "calendar") return;
      for (const key of ["anchor", "mode", "locked"] as const) {
        if (view[key] === undefined) delete folio[key];
        else Object.assign(folio, { [key]: view[key] });
      }
    },
  };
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

// ── to-dos with a due date or range, in any text card ──────────

/** A list item with a checkbox (including ordered lists and blockquotes). */
const CHECKBOX = /^\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[(.)\](?:\s+|$)/u;
/** Optional style travels with the date and survives task reordering and date moves. */
const TASK_STYLE = String.raw`(\{(?:color=[1-6](?:,priority=(?:low|medium|high))?|priority=(?:low|medium|high))\})?`;
const FOLIO_DATE = new RegExp(String.raw`(?:^|(?<=\s))@(\d{4}-\d{2}-\d{2})(?:~(\d{4}-\d{2}-\d{2}))?` + TASK_STYLE + String.raw`(?=$|[\s.,;!?)\]\}])`, "u");
const TASKS_DATE = new RegExp(String.raw`📅\s*(\d{4}-\d{2}-\d{2})` + TASK_STYLE, "u");

function taskDatePattern(format: TaskDateFormat | undefined) {
  return format === "tasks" ? TASKS_DATE : FOLIO_DATE;
}

type TaskStyle = Pick<FolioTask, "color" | "importance">;

function readTaskStyle(suffix?: string): TaskStyle {
  if (!suffix) return {};
  return {
    color: /color=([1-6])/u.exec(suffix)?.[1],
    importance: /priority=(low|medium|high)/u.exec(suffix)?.[1] as TaskStyle["importance"],
  };
}

function taskStyleSuffix({ color, importance }: TaskStyle) {
  const fields = [];
  if (color && /^[1-6]$/u.test(color)) fields.push(`color=${color}`);
  if (importance && IMPORTANCE.includes(importance)) fields.push(`priority=${importance}`);
  return fields.length ? `{${fields.join(",")}}` : "";
}

const isCalendarISO = (value: unknown): value is string => isISO(value) && dateOfIndex(dayIndex(value as string)) === value;

interface DateTokenMatch {
  index: number;
  length: number;
  start: string;
  end: string;
  format: TaskDateFormat;
  suffix?: string;
}

/** Finds the first match of `re` in `text` that does not sit inside an inline code span. */
function execOutsideCode(text: string, re: RegExp): RegExpExecArray | null {
  const global = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
  const codeSpans: Array<[number, number]> = [];
  for (let i = 0; i < text.length; ) {
    if (text[i] !== "`") { i++; continue; }
    let ticks = 1;
    while (text[i + ticks] === "`") ticks++;
    const close = text.indexOf("`".repeat(ticks), i + ticks);
    if (close === -1) break;
    codeSpans.push([i, close + ticks]);
    i = close + ticks;
  }
  let m: RegExpExecArray | null;
  while ((m = global.exec(text)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (!codeSpans.some(([a, b]) => start < b && end > a)) return m;
  }
  return null;
}

function findDateToken(body: string): DateTokenMatch | null {
  const folio = execOutsideCode(body, FOLIO_DATE);
  if (folio && isCalendarISO(folio[1]) && (!folio[2] || isCalendarISO(folio[2]))) {
    const rawStart = folio[1];
    const rawEnd = folio[2] || rawStart;
    const [start, end] = rawStart <= rawEnd ? [rawStart, rawEnd] : [rawEnd, rawStart];
    return { index: folio.index, length: folio[0].length, start, end, format: "folio", suffix: folio[3] };
  }
  const legacy = execOutsideCode(body, TASKS_DATE);
  if (legacy && isCalendarISO(legacy[1])) {
    return { index: legacy.index, length: legacy[0].length, start: legacy[1], end: legacy[1], format: "tasks", suffix: legacy[2] };
  }
  return null;
}

/** Parses one task list line into a structured task (with or without a date). */
function parseTaskLine(line: string, nodeId = "", lineIndex = 0): FolioTask | null {
  const box = CHECKBOX.exec(line);
  if (!box) return null;
  const body = line.slice(box[0].length);
  const token = findDateToken(body);
  const rawText = token
    ? (body.slice(0, token.index).trimEnd() + body.slice(token.index + token.length))
    : body;
  const text = rawText.replace(/[*_`~=]|\[\[|\]\]/g, "").trim() || t("widget.untitled");
  return {
    id: `${nodeId}:${lineIndex}`,
    nodeId,
    line: lineIndex,
    text,
    done: box[1] !== " ",
    mark: box[1],
    ...(token && { start: token.start, end: token.end, format: token.format, ...readTaskStyle(token.suffix) }),
  };
}

/** Calls `visit` for every checkbox line in `text`, skipping fenced code blocks. */
function eachTaskLine(text: string | undefined, visit: (line: string, index: number) => void) {
  let fence: string | null = null;
  String(text ?? "").split("\n").forEach((line, index) => {
    const marker = /^\s*(`{3,}|~{3,})/.exec(line);
    if (marker) {
      if (!fence) fence = marker[1][0];
      else if (marker[1][0] === fence) fence = null;
      return;
    }
    if (!fence && CHECKBOX.test(line)) visit(line, index);
  });
}

/** All to-do tasks in a text node, in rendered order, skipping fenced code. */
function tasksOf(node: Pick<CanvasNode, "id" | "type" | "text">): FolioTask[] {
  if (node?.type !== "text" || typeof node.text !== "string") return [];
  const out: FolioTask[] = [];
  eachTaskLine(node.text, (line, index) => {
    const task = parseTaskLine(line, node.id, index);
    if (task) out.push(task);
  });
  return out;
}

function datedTasks(node: CanvasNode): CalendarItem[] {
  if (node?.type !== "text" || typeof node.text !== "string") return [];
  if (!node.text.includes("@") && !node.text.includes("📅")) return [];
  const out: CalendarItem[] = [];
  for (const task of tasksOf(node)) {
    if (!task.start) continue;
    out.push({
      key: task.id,
      date: task.start,
      ...(task.end && task.end !== task.start && { endDate: task.end }),
      label: task.text,
      done: task.done,
      color: task.color ?? node.color,
      importance: task.importance,
      task: { nodeId: node.id, line: task.line, ...(task.color && { color: task.color }) },
    });
  }
  return out;
}

/** Sets, updates or clears the date (or range) of a single task line, preserving legacy `📅` on single-day edits. */
function setTaskDate(text: string | undefined, line: number, start: string | null, end?: string | null, style?: TaskStyle) {
  const lines = String(text ?? "").split("\n");
  const current = lines[line];
  if (current === undefined) return lines.join("\n");
  const box = CHECKBOX.exec(current);
  if (!box) return lines.join("\n");
  const prefix = current.slice(0, box[0].length);
  const body = current.slice(box[0].length);
  const existing = findDateToken(body);

  if (!start) {
    if (!existing) return lines.join("\n");
    const before = body.slice(0, existing.index);
    const after = body.slice(existing.index + existing.length);
    const cleaned = after.trim()
      ? before.replace(/\s+$/, "") + (before.trim() ? " " : "") + after.replace(/^\s+/, "")
      : before.replace(/\s+$/, "");
    lines[line] = prefix + cleaned;
    return lines.join("\n");
  }

  if (!isCalendarISO(start)) return lines.join("\n");
  let s = start;
  let e = end && isCalendarISO(end) ? end : start;
  if (e < s) [s, e] = [e, s];
  const isRange = e !== s;
  const unchanged = existing && existing.start === s && existing.end === e;
  const date = unchanged ? body.slice(existing.index, existing.index + existing.length - (existing.suffix?.length ?? 0))
    : isRange ? `@${s}~${e}` : existing?.format === "tasks" ? `📅 ${s}` : `@${s}`;
  const replacement = date + (style ? taskStyleSuffix(style) : existing?.suffix ?? "");

  if (existing) {
    lines[line] = prefix + body.slice(0, existing.index) + replacement + body.slice(existing.index + existing.length);
  } else {
    const trimmed = body.replace(/\s+$/, "");
    lines[line] = prefix + (trimmed ? `${trimmed} ${replacement}` : replacement);
  }
  return lines.join("\n");
}

/** Moves a task's date to `date`; for a range task, shifts the whole span by `date - fromDate` (defaulting to start). */
function moveTaskDate(text: string | undefined, line: number, date: string, fromDate?: string) {
  if (!isCalendarISO(date)) return String(text ?? "");
  const lines = String(text ?? "").split("\n");
  const current = lines[line];
  const parsed = current !== undefined ? parseTaskLine(current, "", line) : null;
  if (!parsed?.start) return lines.join("\n");
  if (!parsed.end || parsed.end === parsed.start) {
    return setTaskDate(text, line, date);
  }
  const base = fromDate && isCalendarISO(fromDate) ? fromDate : parsed.start;
  const delta = dayIndex(date) - dayIndex(base);
  if (!delta) return lines.join("\n");
  return setTaskDate(text, line, addDays(parsed.start, delta), addDays(parsed.end, delta));
}

function toggleTaskLine(text: string|undefined, line: number) {
  const lines = String(text).split("\n");
  const current = lines[line];
  if (current && CHECKBOX.test(current))
    lines[line] = current.replace(/\[(.)\]/, (_, mark) => (mark === " " ? "[x]" : "[ ]"));
  return lines.join("\n");
}

/** The source line of each to-do box in rendered order, skipping fenced code. */
function taskLines(text: string|undefined) {
  const out: number[] = [];
  eachTaskLine(text, (_, index) => out.push(index));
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
    key: note.id, date: note.date,
    ...(isISO(note.endDate) && (note.endDate as string) > note.date && { endDate: note.endDate }),
    label: note.text || t("widget.untitled"), color: note.color,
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

export interface CalendarDayEntry {
  item: CalendarItem;
  dayDate: string;
  span?: "start" | "mid" | "end";
  showLabel: boolean;
}

/** Projects single-day and multi-day calendar items onto each visible day cell. */
function projectCalendarDays(items: CalendarItem[], days: string[]): Map<string, CalendarDayEntry[]> {
  const byDay = new Map<string, CalendarDayEntry[]>();
  if (!days.length) return byDay;
  const first = days[0];
  const last = days[days.length - 1];
  const visible = new Set(days);
  const push = (dayDate: string, entry: CalendarDayEntry) => {
    const list = byDay.get(dayDate) || [];
    list.push(entry);
    byDay.set(dayDate, list);
  };
  for (const item of items) {
    const end = item.endDate && item.endDate > item.date ? item.endDate : item.date;
    if (end === item.date) {
      if (visible.has(item.date)) push(item.date, { item, dayDate: item.date, showLabel: true });
      continue;
    }
    if (end < first || item.date > last) continue;
    const from = item.date < first ? first : item.date;
    const to = end > last ? last : end;
    for (let idx = dayIndex(from), endIdx = dayIndex(to); idx <= endIdx; idx++) {
      const dayDate = dateOfIndex(idx);
      const span: "start" | "mid" | "end" = dayDate === item.date ? "start" : dayDate === end ? "end" : "mid";
      const showLabel = dayDate === item.date || weekday(dayDate) === 0;
      push(dayDate, { item, dayDate, span, showLabel });
    }
  }
  return byDay;
}

export interface CalendarWeekSpan {
  item: CalendarItem;
  startCol: number; // 1..7
  endCol: number;   // 1..7
  lane: number;     // 1..N
  continuesLeft: boolean;
  continuesRight: boolean;
}

export interface CalendarWeekRow {
  days: string[];
  spans: CalendarWeekSpan[];
  laneCount: number;
  singles: Map<string, CalendarItem[]>;
}

/** Splits visible days into 7-day week rows with Notion-style continuous multi-day span lanes. */
function projectCalendarWeeks(items: CalendarItem[], days: string[]): CalendarWeekRow[] {
  const rows: CalendarWeekRow[] = [];
  const multi = items.filter((item) => Boolean(item.endDate && item.endDate > item.date));
  const single = items.filter((item) => !item.endDate || item.endDate <= item.date);

  for (let offset = 0; offset < days.length; offset += 7) {
    const weekDays = days.slice(offset, offset + 7);
    if (!weekDays.length) continue;
    const weekFirst = weekDays[0];
    const weekLast = weekDays[weekDays.length - 1];
    const indexByDate = new Map(weekDays.map((d, i) => [d, i + 1]));

    const singles = new Map<string, CalendarItem[]>();
    for (const item of single) {
      if (!indexByDate.has(item.date)) continue;
      const list = singles.get(item.date) || [];
      list.push(item);
      singles.set(item.date, list);
    }

    const candidates: Array<Omit<CalendarWeekSpan, "lane">> = [];
    for (const item of multi) {
      const end = item.endDate as string;
      if (end < weekFirst || item.date > weekLast) continue;
      const from = item.date < weekFirst ? weekFirst : item.date;
      const to = end > weekLast ? weekLast : end;
      candidates.push({
        item,
        startCol: indexByDate.get(from) || 1,
        endCol: indexByDate.get(to) || weekDays.length,
        continuesLeft: item.date < weekFirst,
        continuesRight: end > weekLast,
      });
    }
    candidates.sort((a, b) => a.startCol - b.startCol || (b.endCol - b.startCol) - (a.endCol - a.startCol) || a.item.label.localeCompare(b.item.label));

    const laneEnds: number[] = [];
    const spans: CalendarWeekSpan[] = [];
    for (const c of candidates) {
      let laneIdx = laneEnds.findIndex((endCol) => endCol < c.startCol);
      if (laneIdx === -1) {
        laneIdx = laneEnds.length;
        laneEnds.push(c.endCol);
      } else {
        laneEnds[laneIdx] = c.endCol;
      }
      spans.push({ ...c, lane: laneIdx + 1 });
    }
    rows.push({ days: weekDays, spans, laneCount: laneEnds.length, singles });
  }
  return rows;
}

export {
  addDays, calendarItems, calendarLinks, calendarPatch, calendarTasks, calendarText, cleanDay, datedTasks, DAY_FIELDS, dayIndex, IMPORTANCE,
  calendarFormat, weekdayLabels, isISO, monthLabel, monthStart, moveTaskDate, newCalendarFields, noteId, notesOf, parseTaskLine, plain,
  projectCalendarDays, projectCalendarWeeks, readCalendar, setOrRemove, setTaskDate, stepAnchor, taskDatePattern, taskLines, tasksOf, todayISO, toggleTaskLine,
  visibleDays, weekday, weekLabel, weekStart, withDone, withField,
};
