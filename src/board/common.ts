import { t } from "../i18n/index.ts";
import { setIcon } from "obsidian";
import { readMindmap } from "../cards/mindmap/model.ts";
import type { Box, CanvasData, CanvasEdge, CanvasNode, EdgeRoute, MindmapTopic, Point, Rect } from "../types/canvas.ts";
import type { PointerLike } from "../types/card.ts";
import type { ViewWindow } from "../types/host.ts";
import type { Preferences } from "../types/preferences.ts";
import type { CanvasTheme } from "./theme-scope.ts";
import { classicColor } from "../ui/color-controls.ts";
import { optionStrip } from "../ui/controls.ts";
import { drawIcon } from "../ui/icons.ts";
import { resolveShortcuts, scopeBindings } from "./shortcuts.ts";

type EditableEdge = CanvasEdge & {
  folio: import("../types/canvas.ts").FolioEdgeData;
};
type Popover = {
  el: HTMLElement;
  anchor: HTMLElement | null;
  x?: number;
  y?: number;
  restore?: () => void;
};
type MenuItem = {
  grid?: BuildMenu;
  label?: string;
  run?: () => void | Promise<void>;
  icon?: string;
  key?: string;
  danger?: boolean;
  checked?: boolean;
  disabled?: boolean;
  more?: boolean;
};
type DragApp = import("obsidian").App & {
  dragManager?: {
    draggable?: {
      type: string;
      files?: import("obsidian").TFile[];
      file?: import("obsidian").TFile;
    };
  };
};
type ExplorerApp = import("obsidian").App & {
  internalPlugins?: {
    getEnabledPluginById?: (name: string) => {
      revealInFolder?: (file: import("obsidian").TFile) => void;
    };
  };
};
type ElectronWindow = Window & {
  require?: (name: "electron") => {
    webUtils?: {
      getPathForFile?: (file: File) => string;
    };
  };
};
type FragmentParser = (text: string, revive: (key: string, value: import("../types/canvas.ts").JsonValue, context?: {
  source?: string;
}) => import("../types/canvas.ts").JsonValue | {
  rawJSON: string;
}) => CanvasData;
type CardSeed = Partial<CanvasNode> & Pick<CanvasNode, "type">;
type CardFields = CardSeed & Pick<Rect, "width" | "height">;
type CanvasWithNodes = CanvasData & {
  nodes: CanvasNode[];
};
type Viewport = {
  centerX: number;
  centerY: number;
  zoom: number;
};
type TrackPointer = (event: PointerEvent) => void;
type BuildMenu = (el: HTMLElement) => void;
type Origin = HTMLElement | (PointerLike & {
  getBoundingClientRect?: never;
});
type CardConnection = {
  id: string;
  topic?: string;
  free?: false;
  point?: never;
  anchor?: Point;
  side?: import("../types/canvas.ts").Side;
  t?: number;
  distance?: number;
};
type PinnedConnection = CardConnection & {
  anchor: Point;
  side: import("../types/canvas.ts").Side;
  t: number;
};
type Connection = CardConnection | {
  free: true;
  point: Point;
  id?: never;
  topic?: never;
  side?: never;
  anchor?: never;
};
const SVG = "http://www.w3.org/2000/svg";
const clipboardType = "application/x-folio-canvas";
/** A pen stroke joins the sketch being drawn when it starts this close to it (board units). */
const JOIN_DISTANCE = 48;
/**
 * Board preferences kept by the plugin for every view (the settings tab edits them): background
 * grid and snapping, what a double-click or pasted text creates, what dragging the blank board
 * does, and which creation tools the toolbar shows.
 */
// Creation tools that start in More rather than on the rail.
const MORE_TOOLS = ["sticky", "callout", "checklist", "swatch", "vault-note", "file", "link"];
/** Tools that ask for something that already exists, instead of making a blank card. */
const PICK_TOOLS = ["vault-note", "file", "link"];
const DEFAULT_PREFERENCES: Preferences = {
  language: "auto",
  colorScheme: "folio",
  menuColors: "violet",
  canvasTheme: "system",
  grid: "dots", snap: false, gridSize: 20, background: "",
  doubleClick: "note", pasteText: "note", blankDrag: "select", hiddenTools: null,
  cardDefaults: {}, fontSize: 16, edgeRoute: "", arrangeGap: 20,
  toolbarSide: "right", toolbarSize: "normal", toolOrder: [], shortcuts: {}, folders: [],
  connectHover: false,
  // A text card emptied while editing stays unless this is on.
  dropEmptyText: false,
  linkPreview: true,
  // Changes pasting in every note, so it is the user's to turn on.
  sheetPaste: false,
};
/**
 * Board grounds: each a tint of the theme's own background, so it holds in light and dark themes.
 * A "#rrggbb" value is a colour of the user's own, used as it is.
 */
const BOARD_BACKGROUNDS = () => [
  ["", t("board.theme"), "var(--canvas-background, var(--background-primary))"],
  ["paper", t("board.paper"), "color-mix(in srgb, #e9cf9b 22%, var(--background-primary))"],
  ["gray", t("board.lightGray"), "color-mix(in srgb, var(--text-normal) 5%, var(--background-primary))"],
  ["blue", t("board.mistBlue"), "color-mix(in srgb, #5b8fd9 10%, var(--background-primary))"],
  ["green", t("board.mint"), "color-mix(in srgb, #4fae8a 10%, var(--background-primary))"],
  ["rose", t("board.palePink"), "color-mix(in srgb, #d97a8f 9%, var(--background-primary))"],
];
/**
 * The canvas theme: light or dark for the canvas alone, or the mode Obsidian shows (which itself may
 * follow the system).
 */
function themeStrip(parent: HTMLElement, value: CanvasTheme, onChange: (theme: CanvasTheme) => void) {
  const looks: [CanvasTheme, string, string][] = [
    ["system", t("board.themeSystem"), "linear-gradient(135deg, #ffffff 50%, #1c1c1c 50%)"],
    ["light", t("board.themeLight"), "#ffffff"],
    ["dark", t("board.themeDark"), "#1c1c1c"],
  ];
  return optionStrip(parent, {
    title: t("board.canvasTheme"), field: "canvasTheme", value: value || "system", tiles: true,
    options: looks.map(([key, text, css]) => ({
      value: key, label: key === "system" ? t("board.themeSystemHelp") : text, text,
      art: (el: HTMLElement) => { el.createDiv({ cls: "fc-ground-swatch fc-theme-swatch" }).style.background = css; },
    })),
    onChange,
  });
}
/** The Background color choice: a swatch for each ground, and a colour of the user's own. */
function backgroundStrip(parent: HTMLElement, value: string, onChange: (color:string)=>void) {
  const custom = /^#[0-9a-f]{6}$/i.test(value) ? value : "";
  const block = optionStrip(parent, {
    title: t("board.backgroundColor"), field: "background", value: custom ? "custom" : value, tiles: true,
    options: [...BOARD_BACKGROUNDS().map(([key, label, css]) => ({
      value: key, label, text: label,
      art: (el: HTMLElement) => { el.createDiv({ cls: "fc-ground-swatch" }).style.background = css; },
    })), {
      value: "custom", label: t("board.customColor"), text: t("board.custom"),
      art: (el) => {
        const swatch = el.createDiv({ cls: "fc-ground-swatch is-custom" });
        if (custom) swatch.style.background = custom;
      },
    }],
    onChange: (next) => {
      if (next !== "custom") return onChange(next);
      picker.click();
      return false;
    },
  });
  // The system colour picker for Custom: each change shows at once.
  const picker = block.createEl("input", { type: "color", cls: "fc-ground-picker" });
  block.classList.add("has-ground-picker");
  picker.value = custom || "#f4f1ea";
  picker.setAttribute("aria-label", t("board.customBackgroundColor"));
  picker.addEventListener("input", () => {
    onChange(picker.value);
    for (const option of block.querySelectorAll(".fc-option")) option.setAttribute("aria-pressed", String((option as HTMLElement).dataset.value === "custom"));
    const swatch = block.querySelector(".fc-ground-swatch.is-custom");
    if (swatch) (swatch as HTMLElement).style.background = picker.value;
  });
  return block;
}
const boardBackground = (value: string) => /^#[0-9a-f]{6}$/i.test(value || "") ? value
  : (BOARD_BACKGROUNDS().find(([key]) => key === value) || BOARD_BACKGROUNDS()[0])[2];
/** Sorting, shuffling, stacking and pushing commands of the Arrange panel. */
const arrangeCommands = () => [
  ["by-name", t("board.byName")], ["by-added", t("board.byOrderAdded")], ["by-path", t("board.byPath")], ["random", t("board.random")], ["stack", t("board.stack")],
  ["push-left", t("board.pushLeft")], ["push-right", t("board.pushRight")], ["push-up", t("board.pushUp")], ["push-down", t("board.pushDown")],
];
/** Card kinds a double-click or pasted text may create. */
// Screen-sized labels that follow every zoom step, even while the rest of the board waits.
const LIVE_ZOOM = ".folio-group-title, .folio-media-zoom, .folio-gif-bar, .fc-column-plus";
const TEXT_CREATE_KINDS = ["note", "text", "sticky", "callout", "checklist"];
const isTextKind = (kind: string): kind is "note"|"text"|"sticky"|"callout"|"checklist" => TEXT_CREATE_KINDS.includes(kind);
const isEdgeRoute = (route: string): route is EdgeRoute => route === "straight" || route === "curve" || route === "elbow";
/** Text cards whose box can be fitted to their text (double-click a resize handle). */
const TEXT_FIT_KINDS = new Set(["text", "note", "sticky", "callout", "checklist"]);

/**
 * Everything edge routing reads: card geometry (cards are obstacles too), the edges, the zoom and
 * the topics of mind maps that edges attach to. Equal keys give equal routes.
 */
function routingKey(nodes: CanvasNode[], edges: CanvasEdge[]) {
  const topics: Set<string> = new Set();
  for (const e of edges) for (const end of ["from", "to"]) {
    if (e.folio?.[end + "Topic"]) topics.add(endNode(e, end));
  }
  let key = JSON.stringify(edges) + "#";
  for (const n of nodes) {
    key += n.id + "," + n.x + "," + n.y + "," + n.width + "," + n.height + "," + n.type + "," + (n.folio?.kind || "") + ";";
    if (topics.has(n.id) && n.folio?.mm) key += JSON.stringify(n.folio.mm) + (n.folio.ox ?? "") + "," + (n.folio.oy ?? "") + ";";
  }
  return key;
}

/** The card an edge end is attached to, in any of the endpoint forms the routing reads. */
/** The point of a sampled path nearest to p, and how far along the path it is (0–1). */
/** Whether a path of points runs through a box. */
function crossesBox(points: Point[], box: Box) {
  return points.some((a, i) => {
    const b = points[i + 1] ?? a;
    // The part of the segment inside the box, by clipping it at each pair of sides.
    let from = 0, to = 1;
    for (const [at, by, low, high] of [[a.x, b.x - a.x, box.x, box.x + box.w], [a.y, b.y - a.y, box.y, box.y + box.h]]) {
      if (!by) {
        if (at < low || at > high) return false;
        continue;
      }
      const ends = [(low - at) / by, (high - at) / by];
      from = Math.max(from, Math.min(...ends));
      to = Math.min(to, Math.max(...ends));
    }
    return from <= to;
  });
}

function alongPath(samples: Point[], p: Point) {
  if (samples.length < 2) return null;
  const lengths = [0];
  for (let i = 1; i < samples.length; i++)
    lengths.push(lengths[i - 1] + Math.hypot(samples[i].x - samples[i - 1].x, samples[i].y - samples[i - 1].y));
  const total = lengths.at(-1) || 1;
  let best: {point:Point, distance:number, t:number} | null = null;
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1], b = samples[i];
    const dx = b.x - a.x, dy = b.y - a.y, size = Math.hypot(dx, dy);
    const u = size ? clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / (size * size), 0, 1) : 0;
    const point = { x: a.x + dx * u, y: a.y + dy * u };
    const distance = Math.hypot(p.x - point.x, p.y - point.y);
    if (!best || distance < best.distance) best = { point, distance, t: (lengths[i - 1] + u * size) / total };
  }
  return best;
}

function endNode(edge: CanvasEdge, end: string) {
  return edge[(end + "Node" as "fromNode" | "toNode")];
}

/** The topmost note card (not `except`) under a canvas point. */
function noteAt(nodes: CanvasNode[], x: number, y: number, except?: string) {
  for (let i = nodes.length - 1; i >= 0; i--) {
    const n = nodes[i];
    // Any Note card takes text dropped on it, framed or not.
    if (n.id === except || n.type !== "text" || !["note", "text"].includes(n.folio?.kind || "note")) continue;
    if (x >= n.x && x <= n.x + n.width && y >= n.y && y <= n.y + n.height) return n;
  }
  return null;
}

/** A note's text with another card's text added as a paragraph after it. */
function mergeNoteText(target: string|undefined, source: string|undefined) {
  const head = String(target ?? "").replace(/\s+$/, "");
  const tail = String(source ?? "").replace(/^\s*\n/, "").replace(/\s+$/, "");
  if (!tail) return String(target ?? "");
  return head ? head + "\n\n" + tail : tail;
}
const placementType = "application/x-folio-card-kind";
// Note is the note card (a card by default; frameless text is its other look, set in Border).
// Every creation tool; the settings decide their order and which sit on the rail and which in More.
const creationTools = () => [
  ["note", t("board.note"), "fc-note"], ["table", t("board.table"), "fc-table"],
  ["mindmap", t("board.mindMap"), "fc-mindmap"], ["kanban", t("board.kanban"), "fc-kanban"], ["calendar", t("board.calendar"), "fc-calendar"],
  ["column", t("board.container"), "fc-column"],
  ["sticky", t("board.stickyNote"), "fc-sticky"], ["callout", t("board.callout"), "fc-callout"], ["checklist", t("board.checklist"), "fc-checklist"],
  ["swatch", t("board.colorSwatch"), "fc-swatch"], ["vault-note", t("board.vaultNote"), "fc-file"], ["file", t("board.file"), "fc-attachment"], ["link", t("board.webLink"), "fc-link"],
];
/**
 * The order of the creation tools and the ones kept in More, from the settings. Vault notes and files
 * were one tool: a layout saved before they were split keeps the note tool beside the file tool.
 */
const toolLayout = ({ toolOrder, hiddenTools }: Pick<Preferences, "toolOrder" | "hiddenTools">) => {
  const known = creationTools().map(([kind]) => kind);
  const saved = Array.isArray(toolOrder) ? toolOrder.filter((kind) => known.includes(kind)) : [];
  const hidden = new Set(Array.isArray(hiddenTools) ? hiddenTools : MORE_TOOLS);
  if (!saved.includes("vault-note")) {
    if (saved.includes("file")) saved.splice(saved.indexOf("file"), 0, "vault-note");
    if (hidden.has("file")) hidden.add("vault-note");
  }
  return { order: [...new Set([...saved, ...known])], hidden };
};
const toolLabels = (): Record<string,string> => ({
  text: t("board.text"), note: t("board.note"), sticky: t("board.stickyNote"), callout: t("board.callout"), table: t("board.table"), mindmap: t("board.mindMap"), kanban: t("board.kanban"),
  calendar: t("board.calendar"), column: t("board.container"), swatch: t("board.colorSwatch"), group: t("board.group"),
});
const uid = () => crypto.randomUUID();
const svg = <K extends keyof SVGElementTagNameMap>(doc: Document, tag: K, attrs: Record<string,string|number> = {}) => {
  const el = doc.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
};
const isInput = (target: EventTarget | null) =>
  !!(target as Element | null)?.closest?.('input,textarea,select,[contenteditable="true"]');
const allEdges = (d: CanvasData) => [...(d.edges || []), ...(d.folio?.lines || [])];
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(value, high));
const arrows: Record<string,number[]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
/** Fixed keys the view's Scope must see before Obsidian's own hotkeys; the rest come from the settings. */
const fixedShortcuts: Array<[import("obsidian").Modifier[], string]> = [[['Mod'], 'Y'], [['Mod', 'Shift'], 'Z'], [['Mod'], 'Z']];
/** Every [modifiers, key] the view registers, for the given preferences. */
const boardShortcuts: (prefs?: { shortcuts?: Record<string, string> }) => Array<[import("obsidian").Modifier[], string]> = (prefs = {}) => [...fixedShortcuts, ...scopeBindings(resolveShortcuts(prefs.shortcuts))];

function axisScrollable(overflow: string, position: number, limit: number, delta: number) {
  return delta !== 0 && /^(auto|scroll|overlay)$/.test(overflow) &&
    (delta < 0 ? position > 0.5 : position < limit - 0.5);
}
function matchesSearch(node: CanvasNode, query: string) {
  if ([node.label, node.text, node.file, node.url, node.folio?.description, node.folio?.name].some(field =>
    typeof field === "string" && field.toLowerCase().includes(query))) return true;
  const map = node.folio?.kind === "mindmap" && readMindmap(node.folio);
  const pending = map ? [map.root] : [];
  while (pending.length) {
    const topic = (pending.pop() as MindmapTopic);
    if (topic.text.toLowerCase().includes(query)) return true;
    for (const child of topic.children) pending.push(child);
  }
  return false;
}

function canScrollWithin(target: Element | null, boundary: HTMLElement, dx: number, dy: number) {
  const win = (boundary.ownerDocument.defaultView as ViewWindow);
  for (let el = target; el && el !== boundary; el = el.parentElement) {
    if (el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight) continue;
    const css = win.getComputedStyle(el);
    const horizontal = css.direction === "rtl" ? -el.scrollLeft : el.scrollLeft;
    if (axisScrollable(css.overflowX, horizontal, el.scrollWidth - el.clientWidth, css.direction === "rtl" ? -dx : dx) ||
        axisScrollable(css.overflowY, el.scrollTop, el.scrollHeight - el.clientHeight, dy)) return true;
  }
  return false;
}
/** Whether something between `target` and `boundary` scrolls along the axis the delta points on, at its end or not. */
function scrollsAlong(target: Element | null, boundary: HTMLElement, dx: number, dy: number) {
  const win = (boundary.ownerDocument.defaultView as ViewWindow);
  for (let el = target; el && el !== boundary; el = el.parentElement) {
    const css = win.getComputedStyle(el);
    if (dx && el.scrollWidth > el.clientWidth + 0.5 && /^(auto|scroll|overlay)$/.test(css.overflowX)) return true;
    if (dy && el.scrollHeight > el.clientHeight + 0.5 && /^(auto|scroll|overlay)$/.test(css.overflowY)) return true;
  }
  return false;
}
const iconFallbacks: Record<string,string> = {
  type: "T", "sticky-note": "▤", table: "▦", network: "⌘", "swatch-book": "◩",
  group: "⧉", "columns-2": "▥", "git-merge": "↗", ellipsis: "⋯",
  minus: "−", plus: "+", maximize: "⛶", map: "▧", "layout-dashboard": "▣",
  "align-horizontal-justify-start": "≡", "align-horizontal-distribute-center": "↔",
  "trash-2": "×", "paintbrush": "◒", "spline": "⌁", "sliders-horizontal": "☷",
  "pencil": "✎", "palette": "◉", "square-dashed": "▧", "panel-top": "▣",
  search: "⌕", "undo-2": "↶", "redo-2": "↷", "chevron-up": "⌃", "chevron-down": "⌄", x: "×",
  "square-pen": "✎", "table-2": "▦", "git-branch": "⑂", copy: "⎘", scaling: "⤢",
  pen: "✒", highlighter: "▱", eraser: "▰", check: "✓",
  crop: "⌗", info: "ⓘ", captions: "≣", globe: "◎", play: "▶", pause: "❚❚", "chevron-left": "‹", "chevron-right": "›",
};

function toolIcon(el: Element, name?: string): void {
  if (!name) return;
  const mark = el.createSpan({ cls: "fc-tool-icon" });
  mark.setAttribute("aria-hidden", "true");
  if (!drawIcon(mark, name)) setIcon?.(mark, name);
  if (!mark.firstChild) mark.dataset.fallback = iconFallbacks[name] || "·";
}

/** Line colours 1–6 of the soft palette, then graphite: scheme variables, so each mode has its own shade. */
const inks = [1, 2, 3, 4, 5, 6].map((n) => `var(--folio-soft-line-${n})`).concat("var(--folio-edge-line)");
/** Line colours 1–6 of the classic palette: the same classic colours the cards use. */
const classic = [1, 2, 3, 4, 5, 6].map(classicColor);
function extent(nodes: CanvasNode[]) {
  if (!nodes.length) return null;
  const x = Math.min(...nodes.map((n) => n.x)),
    y = Math.min(...nodes.map((n) => n.y));
  return {
    x,
    y,
    w: Math.max(...nodes.map((n) => n.x + n.width)) - x,
    h: Math.max(...nodes.map((n) => n.y + n.height)) - y,
  };
}
function hasNodeList(data: CanvasData): data is CanvasWithNodes {
  return Array.isArray(data.nodes);
}

export {
  allEdges, alongPath, arrangeCommands, arrows, backgroundStrip, boardBackground, boardShortcuts, themeStrip,
  canScrollWithin, scrollsAlong, clamp, classic, clipboardType, creationTools, DEFAULT_PREFERENCES, endNode, extent,
  hasNodeList, inks, isEdgeRoute, isInput, isTextKind, JOIN_DISTANCE, LIVE_ZOOM, matchesSearch,
  mergeNoteText, noteAt, PICK_TOOLS, placementType, routingKey, svg, TEXT_CREATE_KINDS, TEXT_FIT_KINDS,
  crossesBox, toolIcon, toolLabels, toolLayout, uid, type BuildMenu, type CanvasWithNodes, type CardConnection,
  type CardFields, type CardSeed, type Connection, type DragApp, type EditableEdge,
  type ElectronWindow, type ExplorerApp, type FragmentParser, type MenuItem, type Origin,
  type PinnedConnection, type Popover, type TrackPointer, type Viewport,
};
