import { t } from "../i18n/index.ts";
import type { CanvasNode, MindmapData } from "../types/canvas.ts";
import type { CardFields } from "../board/common.ts";
import type { DefaultKind } from "./defaults.ts";
import { MAP_LAYOUTS, MAP_THEMES, newMindmapFields } from "./mindmap/model.ts";
import { gridToMarkdown, tableFromGrid } from "./table/model.ts";
import { newKanbanText } from "./kanban/model.ts";
import { newCalendarFields } from "./calendar/model.ts";
import { mediaKind } from "../media/attachments.ts";

export const structural = ["table", "mindmap", "kanban", "calendar"] as const;
export type Structure = typeof structural[number];
export const attachments = ["pdf","base","video","audio","other"] as const;
export type Attachment = typeof attachments[number];
export const limits = { rows: 100, columns: 32, lanes: 16, branches: 12 };
export type Initial = Pick<MindmapData,"theme"|"layout"|"size"|"align"> & {
  branches?: number;
  rows?: number;
  columns?: number;
  columnWidth?: number;
  alignment?: "left"|"center"|"right";
  header?: string;
  body?: string;
  lanes?: string[];
  mode?: "week"|"month";
  locked?: boolean;
  collectTasks?: boolean;
  showDone?: boolean;
  width?: number;
  height?: number;
  showName?: boolean;
  lockRatio?: boolean;
  captionArea?: boolean;
  noteView?: "title"|"body"|"both";
  newTab?: boolean;
  autoHeight?: boolean;
  attachmentViews?: Partial<Record<Attachment,boolean>>;
  showDomain?: boolean;
  showTitle?: boolean;
  address?: "full"|"path"|"none";
};

const range = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;

export function readInitial(kind: DefaultKind, raw: unknown): Initial | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
  const v = raw as Record<string,unknown>;
  const result: Initial = {};
  if (kind === "mindmap") {
    const layout = MAP_LAYOUTS().find(([id]) => v.layout === id);
    if (layout) result.layout = layout[0];
    if (typeof v.theme === "string" && MAP_THEMES.includes(v.theme)) result.theme = v.theme;
    if (v.size === "compact" || v.size === "normal" || v.size === "large") result.size = v.size;
    if (typeof v.align === "boolean") result.align = v.align;
    if (range(v.branches,0,limits.branches)) result.branches = v.branches;
  }
  if (kind === "table") {
    if (range(v.rows,2,limits.rows)) result.rows = v.rows;
    if (range(v.columns,1,limits.columns)) result.columns = v.columns;
    if (v.alignment === "left" || v.alignment === "center" || v.alignment === "right") result.alignment = v.alignment;
    for (const key of ["header","body"] as const) {
      const color = v[key];
      if (typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color)) result[key] = color;
    }
  }
  if (kind === "kanban" && Array.isArray(v.lanes) && v.lanes.length && v.lanes.length <= limits.lanes &&
      v.lanes.every(s => typeof s === "string" && s.trim() && s.length <= 80 && !/[\r\n]/.test(s))) {
    result.lanes = (v.lanes as string[]).map(name => name.trim());
  }
  if (kind === "calendar") {
    if (v.mode === "week" || v.mode === "month") result.mode = v.mode;
    if (typeof v.locked === "boolean") result.locked = v.locked;
    if (typeof v.collectTasks === "boolean") result.collectTasks = v.collectTasks;
    if (typeof v.showDone === "boolean") result.showDone = v.showDone;
  }
  if (kind === "image") {
    if (typeof v.showName === "boolean") result.showName = v.showName;
    if (typeof v.lockRatio === "boolean") result.lockRatio = v.lockRatio;
    if (typeof v.captionArea === "boolean") result.captionArea = v.captionArea;
  }
  if (kind === "file") {
    if (v.noteView === "title" || v.noteView === "body" || v.noteView === "both") result.noteView = v.noteView;
    if (typeof v.autoHeight === "boolean") result.autoHeight = v.autoHeight;
    if (typeof v.newTab === "boolean") result.newTab = v.newTab;
  }
  if (kind === "attachment" && v.attachmentViews && typeof v.attachmentViews === "object") {
    const views = v.attachmentViews as Record<string,unknown>;
    for (const key of attachments) if (typeof views[key] === "boolean") (result.attachmentViews ??= {})[key] = views[key];
  }
  if (kind === "link") {
    if (typeof v.showTitle === "boolean") result.showTitle = v.showTitle;
    if (typeof v.showDomain === "boolean") result.showDomain = v.showDomain;
    if (v.address === "path" || v.address === "full" || v.address === "none") result.address = v.address;
    if (result.showTitle === false && result.showDomain === false) result.address = "full";
  }
  if ((kind === "table" || kind === "kanban") && range(v.columnWidth, kind === "table" ? 56 : 140,640)) result.columnWidth = v.columnWidth;
  if (["file","image","link","attachment"].includes(kind) && range(v.width,100,2400)) result.width = v.width;
  if (["file","image","link","attachment","kanban"].includes(kind) && range(v.height,60,1800)) result.height = v.height;
  return Object.keys(result).length ? result : undefined;
}

export const defaultLanes = () => [t("widget.toDo"), t("widget.inProgress"), t("widget.done")];

// Only empty creation requests pass through here. Imported grids retain their own data.
export function structureFields(kind: Structure, options: Initial = {}): CardFields {
  if (kind === "mindmap") return newMindmapFields(options);
  if (kind === "calendar") {
    const fields = newCalendarFields();
    if (options.mode === "week") fields.folio.mode = "week";
    if (options.locked) fields.folio.locked = true;
    if (options.collectTasks === false) fields.folio.collectTasks = false;
    if (options.showDone === false) fields.folio.showDone = false;
    return { ...fields, width: 640, height: options.mode === "week" ? 270 : 520 };
  }
  if (kind === "kanban") {
    const lanes = options.lanes ?? defaultLanes();
    const width = (12 + (options.columnWidth ?? 232)) * lanes.length + 178;
    return { type: "text", text: newKanbanText(lanes), width: Math.min(width, 2400), height: options.height ?? 380,
      folio: { kind, ...(options.columnWidth && { laneWidth: options.columnWidth }) } };
  }
  const cols = options.columns ?? 2;
  const grid = Array.from({length: options.rows ?? 2}, (_, row) => Array.from({length: cols}, (_, col) =>
    row ? "" : [t("board.firstColumn"),t("board.secondColumn")][col] ?? t("defaults.column") + " " + (col+1)));
  const fields = tableFromGrid(grid);
  if (options.columnWidth) fields.folio.tableColumnWidth = options.columnWidth;
  if (options.alignment) fields.text = gridToMarkdown(grid, grid[0].map(() => options.alignment ?? null));
  if (options.header || options.body) fields.folio.cellBg = grid.map((r,i) => r.map(() => (i ? options.body : options.header) ?? null));
  return { width: options.columnWidth ? cols * options.columnWidth + 12 : 250, height: 140, ...fields };
}

export function attachmentKind(path: string): Attachment {
  if (/\.pdf$/i.test(path)) return "pdf";
  if (/\.base$/i.test(path)) return "base";
  const kind = mediaKind(path);
  return kind === "audio" || kind === "video" ? kind : "other";
}

export function initializeReference(node: Partial<CanvasNode>, kind: DefaultKind, start: Initial) {
  if (node.type !== "file" && node.type !== "link") return;
  const data = { ...node.folio };
  if (kind === "image") {
    if (start.showName !== undefined) data.showName = start.showName;
    if (start.lockRatio !== undefined) data.lockRatio = start.lockRatio;
    if (start.captionArea) data.captionArea = true;
    if (node.width && node.height) {
      const ratio = Math.min(1,(start.width ?? Infinity)/node.width,(start.height ?? Infinity)/node.height);
      node.width = Math.max(40,Math.round(node.width * ratio));
      node.height = Math.max(30,Math.round(node.height * ratio));
    }
  } else {
    if (start.width) node.width = start.width;
    if (start.height) node.height = start.height;
    if (kind === "file") {
      if (start.noteView && start.noteView !== "both") data.noteView = start.noteView;
      if (start.newTab) data.newTab = true;
    } else if (kind === "attachment") {
      if (start.attachmentViews?.[attachmentKind(node.file ?? "")] === false) data.fileOnly = true;
    } else if (kind === "link") {
      if (start.showTitle === false) data.showTitle = false;
      if (start.showDomain === false) data.showDomain = false;
      if (start.address && start.address !== "path") data.address = start.address;
    }
  }
  if (Object.keys(data).length) node.folio = data;
}
