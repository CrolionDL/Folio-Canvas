/** @typedef {import("./types").ViewWindow} ViewWindow */
/** @typedef {import("./types").ViewDocument} ViewDocument */
/** @typedef {CanvasEdge & {folio: import("./types").FolioEdgeData}} EditableEdge */
/** @typedef {{el:HTMLElement,anchor:HTMLElement|null,x?:number,y?:number,restore?:()=>void}} Popover */
/** @typedef {{toolKeyButtons?:Map<string,{button:HTMLButtonElement,label:string}>,localPrefs?:Preferences,edgeDom?:Map<string,{look:string,g:SVGGElement}>,arrangeSeed?:number}} BoardCaches */
/** @typedef {{grid?:BuildMenu,label?:string,run?:()=>void|Promise<void>,icon?:string,key?:string,danger?:boolean,checked?:boolean,disabled?:boolean,more?:boolean}} MenuItem */
/** @typedef {import("obsidian").App & {dragManager?:{draggable?:{type:string,files?:import("obsidian").TFile[],file?:import("obsidian").TFile}}}} DragApp */
/** @typedef {import("obsidian").App & {internalPlugins?:{getEnabledPluginById?:(name:string)=>{revealInFolder?:(file:import("obsidian").TFile)=>void}}}} ExplorerApp */
/** @typedef {Window & {require?:(name:"electron")=>{webUtils?:{getPathForFile?:(file:File)=>string}}}} ElectronWindow */
/** @typedef {(text:string,revive:(key:string,value:import("./types").JsonValue,context?:{source?:string})=>import("./types").JsonValue|{rawJSON:string})=>CanvasData} FragmentParser */
/** @typedef {import("./types").CanvasNode} CanvasNode */
/** @typedef {Partial<CanvasNode> & Pick<CanvasNode,"type">} CardSeed */
/** @typedef {CardSeed & Pick<Rect,"width"|"height">} CardFields */
/** @typedef {import("./types").EdgeRoute} EdgeRoute */
/** @typedef {import("./types").CanvasEdge} CanvasEdge */
/** @typedef {import("./types").CanvasData} CanvasData */
/** @typedef {CanvasData & {nodes: CanvasNode[]}} CanvasWithNodes */
/** @typedef {import("./types").FolioNodeData} FolioNodeData */
/** @typedef {import("./types").Point} Point */
/** @typedef {import("./types").Rect} Rect */
/** @typedef {import("./types").BoardItem} BoardItem */
/** @typedef {import("./types").Preferences} Preferences */
/** @typedef {import("./types").ToolCommand} ToolCommand */
/** @typedef {import("./types").PointerLike} PointerLike */
/** @typedef {import("./types").PatchOptions} PatchOptions */
/** @typedef {import("./types").MindmapData} MindmapData */
/** @typedef {import("./types").MindmapTopic} MindmapTopic */
/** @typedef {import("./geometry").ShapeGeometry} Route */
/** @typedef {{centerX:number, centerY:number, zoom:number}} Viewport */
/** @typedef {(event:PointerEvent)=>void} TrackPointer */
/** @typedef {(el:HTMLElement)=>void} BuildMenu */
/** @typedef {HTMLElement | (PointerLike & {getBoundingClientRect?: never})} Origin */
/** @typedef {{id:string, topic?:string, free?:false, point?:never, anchor?:Point, side?:import("./types").Side, t?:number, distance?:number}} CardConnection */
/** @typedef {CardConnection & {anchor:Point,side:import("./types").Side,t:number}} PinnedConnection */
/** @typedef {CardConnection | {free:true, point:Point, id?:never, topic?:never, side?:never, anchor?:never}} Connection */

import {
  groupMembers,
  fitGroups,
  remapGroupExclusions,
  routeEdges,
  layoutColumns,
  columnDropTarget,
  columnContents,
  columnHeader,
  columnSlotAt,
  nearestPort,
} from "./geometry.js";
import { positionPopup } from "./popup.js";
import { appendStroke, drawingText, nearDrawing, newDrawing, setStroke, strokesAt } from "./drawing.js";
import { mountMinimap } from "./minimap.js";
import { optionStrip, art, drawIcon, cardIcons } from "./options.js";
import { cardFor, cropFromFrame, cropOf, dragFrame, flipOf, flipTransform, isCropped, ratioFrame, viewBox, visiblePart, wholeRect } from "./crop.js";
import { isVaultFile, attachmentName, fitSize, layoutRow, locksRatio, measureMedia, mediaKind } from "./attachments.js";
import { newKanbanText } from "./kanban.js";
import { newCalendarFields } from "./calendar.js";
import { comparePaths, compareNames, packToAspect, pushTogether, shuffle, stack } from "./arrange.js";
import { comboOf, commandFor, formatCombo, resolveShortcuts, scopeBindings } from "./shortcuts.js";
import { renderCard, newMindmapFields, mindmapFromOutline, newSwatchFields, surfaceColors, readMindmap, cardColors, cardColorPatch,
  extractTopic, graftTopic, mindmapFromTopic, mindmapPatch, isBlankText } from "./cards.js";
import { renderTable, measureTable, gridFromClipboard, tableFromGrid } from "./table.js";
import { Notice, FuzzySuggestModal, Modal, setIcon } from "obsidian";
const SVG = "http://www.w3.org/2000/svg";
const clipboardType = "application/x-folio-canvas";
/** A pen stroke joins the sketch being drawn when it starts this close to it (board units). */
const JOIN_DISTANCE = 48;
/**
 * Board preferences kept by the plugin for every view (the settings tab edits them): background
 * grid and snapping, what a double-click or pasted text creates, what dragging the blank board
 * does, and which creation tools the toolbar shows.
 */
// Creation tools that start in 更多 rather than on the rail.
const MORE_TOOLS = ["sticky", "callout", "checklist", "swatch", "file", "link"];
/** @type {Preferences} */
const DEFAULT_PREFERENCES = {
  grid: "dots", snap: false, gridSize: 20, background: "",
  doubleClick: "note", pasteText: "note", blankDrag: "select", hiddenTools: null,
  fontSize: 16, edgeRoute: "", arrangeGap: 20,
  toolbarSide: "right", toolbarSize: "normal", toolOrder: [], shortcuts: {}, folders: [],
  connectHover: false,
  // A text card emptied while editing stays unless this is on.
  dropEmptyText: false,
};
/**
 * Board grounds: each a tint of the theme's own background, so it holds in light and dark themes.
 * A "#rrggbb" value is a colour of the user's own, used as it is.
 */
const BOARD_BACKGROUNDS = [
  ["", "主题", "var(--canvas-background, var(--background-primary))"],
  ["paper", "纸张", "color-mix(in srgb, #e9cf9b 22%, var(--background-primary))"],
  ["gray", "浅灰", "color-mix(in srgb, var(--text-normal) 5%, var(--background-primary))"],
  ["blue", "雾蓝", "color-mix(in srgb, #5b8fd9 10%, var(--background-primary))"],
  ["green", "薄荷", "color-mix(in srgb, #4fae8a 10%, var(--background-primary))"],
  ["rose", "淡粉", "color-mix(in srgb, #d97a8f 9%, var(--background-primary))"],
];
/** The 背景色 choice: a swatch for each ground, and a colour of the user's own. */
/** @param {HTMLElement} parent @param {string} value @param {(color:string)=>void} onChange */
function backgroundStrip(parent, value, onChange) {
  const custom = /^#[0-9a-f]{6}$/i.test(value) ? value : "";
  const block = optionStrip(parent, {
    title: "背景色", field: "background", value: custom ? "custom" : value, tiles: true,
    options: [...BOARD_BACKGROUNDS.map(([key, label, css]) => ({
      value: key, label, text: label,
      art: (/** @type {HTMLElement} */ el) => { el.createDiv({ cls: "fc-ground-swatch" }).style.background = css; },
    })), {
      value: "custom", label: "自定义颜色", text: "自定义",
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
  // The system colour picker for 自定义: each change shows at once.
  const picker = block.createEl("input", { type: "color", cls: "fc-ground-picker" });
  block.classList.add("has-ground-picker");
  picker.value = custom || "#f4f1ea";
  picker.setAttribute("aria-label", "自定义背景色");
  picker.addEventListener("input", () => {
    onChange(picker.value);
    for (const option of block.querySelectorAll(".fc-option")) option.setAttribute("aria-pressed", String(/** @type {HTMLElement} */ (option).dataset.value === "custom"));
    const swatch = block.querySelector(".fc-ground-swatch.is-custom");
    if (swatch) /** @type {HTMLElement} */ (swatch).style.background = picker.value;
  });
  return block;
}
/** @param {string} value */
const boardBackground = (value) => /^#[0-9a-f]{6}$/i.test(value || "") ? value
  : (BOARD_BACKGROUNDS.find(([key]) => key === value) || BOARD_BACKGROUNDS[0])[2];
/** Sorting, shuffling, stacking and pushing commands of the 排列 panel. */
const arrangeCommands = [
  ["by-name", "按名称"], ["by-added", "按加入顺序"], ["by-path", "按路径"], ["random", "随机"], ["stack", "堆叠"],
  ["push-left", "向左推齐"], ["push-right", "向右推齐"], ["push-up", "向上推齐"], ["push-down", "向下推齐"],
];
/** Card kinds a double-click or pasted text may create. */
// Buttons that show the board's own tooltip (name and key) instead of the host's.
const TIPPED = ".fc-tool-button, [data-fc-tip]";
// Screen-sized labels that follow every zoom step, even while the rest of the board waits.
const LIVE_ZOOM = ".folio-group-title, .folio-media-zoom, .folio-gif-bar, .fc-column-plus, .fc-column-add-tab";
const TEXT_CREATE_KINDS = ["note", "text", "sticky", "callout", "checklist"];
/** @param {string} kind @returns {kind is "note"|"text"|"sticky"|"callout"|"checklist"} */
const isTextKind = kind => TEXT_CREATE_KINDS.includes(kind);
/** @param {string} route @returns {route is EdgeRoute} */
const isEdgeRoute = route => route === "straight" || route === "curve" || route === "elbow";
/** Text cards whose box can be fitted to their text (double-click a resize handle). */
const TEXT_FIT_KINDS = new Set(["text", "note", "sticky", "callout", "checklist"]);

/**
 * Everything edge routing reads: card geometry (cards are obstacles too), the edges, the zoom and
 * the topics of mind maps that edges attach to. Equal keys give equal routes.
 */
/** @param {CanvasNode[]} nodes @param {CanvasEdge[]} edges @param {number} zoom */
function routingKey(nodes, edges, zoom) {
  /** @type {Set<string>} */
  const topics = new Set();
  for (const e of edges) for (const end of ["from", "to"]) {
    if (e.folio?.[end + "Topic"]) topics.add(endNode(e, end));
  }
  let key = zoom + "#" + JSON.stringify(edges) + "#";
  for (const n of nodes) {
    key += n.id + "," + n.x + "," + n.y + "," + n.width + "," + n.height + "," + n.type + "," + (n.folio?.kind || "") + ";";
    if (topics.has(n.id) && n.folio?.mm) key += JSON.stringify(n.folio.mm) + (n.folio.ox ?? "") + "," + (n.folio.oy ?? "") + ";";
  }
  return key;
}

/** The card an edge end is attached to, in any of the endpoint forms the routing reads. */
/** The point of a sampled path nearest to p, and how far along the path it is (0–1). */
/** @param {Point[]} samples @param {Point} p */
function alongPath(samples, p) {
  if (samples.length < 2) return null;
  const lengths = [0];
  for (let i = 1; i < samples.length; i++)
    lengths.push(lengths[i - 1] + Math.hypot(samples[i].x - samples[i - 1].x, samples[i].y - samples[i - 1].y));
  const total = lengths.at(-1) || 1;
  /** @type {{point:Point, distance:number, t:number} | null} */
  let best = null;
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

/** @param {CanvasEdge} edge @param {string} end */
function endNode(edge, end) {
  return edge[/** @type {"fromNode" | "toNode"} */ (end + "Node")];
}

/** The topmost note card (not `except`) under a canvas point. */
/** @param {CanvasNode[]} nodes @param {number} x @param {number} y @param {string} [except] */
function noteAt(nodes, x, y, except) {
  for (let i = nodes.length - 1; i >= 0; i--) {
    const n = nodes[i];
    // Any 文本 card takes text dropped on it, framed or not.
    if (n.id === except || n.type !== "text" || !["note", "text"].includes(n.folio?.kind || "note")) continue;
    if (x >= n.x && x <= n.x + n.width && y >= n.y && y <= n.y + n.height) return n;
  }
  return null;
}

/** A note's text with another card's text added as a paragraph after it. */
/** @param {string|undefined} target @param {string|undefined} source */
function mergeNoteText(target, source) {
  const head = String(target ?? "").replace(/\s+$/, "");
  const tail = String(source ?? "").replace(/^\s*\n/, "").replace(/\s+$/, "");
  if (!tail) return String(target ?? "");
  return head ? head + "\n\n" + tail : tail;
}
const placementType = "application/x-folio-card-kind";
// 文本 is the note card (a card by default; frameless text is its other look, set in 边框).
// Every creation tool; the settings decide their order and which sit on the rail and which in 更多.
const creationTools = [
  ["note", "文本", "fc-note"], ["table", "表格", "fc-table"],
  ["mindmap", "脑图", "fc-mindmap"], ["kanban", "看板", "fc-kanban"], ["calendar", "日历", "fc-calendar"],
  ["column", "容器", "fc-column"],
  ["sticky", "便签", "fc-sticky"], ["callout", "提示框", "fc-callout"], ["checklist", "待办清单", "fc-checklist"],
  ["swatch", "色卡", "fc-swatch"], ["file", "库内笔记或附件", "fc-file"], ["link", "网页链接", "fc-link"],
];
/** @type {Record<string,string>} */
const toolLabels = {
  text: "无框文字", note: "文本", sticky: "便签", callout: "提示框", table: "表格", mindmap: "脑图", kanban: "看板",
  calendar: "日历", column: "容器", swatch: "色卡", group: "群组",
};
const uid = () => crypto.randomUUID();
/** @template {keyof SVGElementTagNameMap} K @param {Document} doc @param {K} tag @param {Record<string,string|number>} [attrs] */
const svg = (doc, tag, attrs = {}) => {
  const el = doc.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
};
/** @param {EventTarget | null} target */
const isInput = (target) =>
  !!/** @type {Element | null} */ (target)?.closest?.('input,textarea,select,[contenteditable="true"]');
/** @param {CanvasData} d */
const allEdges = (d) => [...(d.edges || []), ...(d.folio?.lines || [])];
/** @param {number} value @param {number} low @param {number} high */
const clamp = (value, low, high) => Math.max(low, Math.min(value, high));
/** @type {Record<string,number[]>} */
const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
/** Fixed keys the view's Scope must see before Obsidian's own hotkeys; the rest come from the settings. */
/** @type {Array<[import("obsidian").Modifier[], string]>} */
const fixedShortcuts = [[['Mod'], 'Y'], [['Mod', 'Shift'], 'Z'], [['Mod'], 'Z']];
/** Every [modifiers, key] the view registers, for the given preferences. */
/** @type {(prefs?: { shortcuts?: Record<string, string> }) => Array<[import("obsidian").Modifier[], string]>} */
const boardShortcuts = (prefs = {}) => [...fixedShortcuts, ...scopeBindings(resolveShortcuts(prefs.shortcuts))];

/** @param {string} overflow @param {number} position @param {number} limit @param {number} delta */
function axisScrollable(overflow, position, limit, delta) {
  return delta !== 0 && /^(auto|scroll|overlay)$/.test(overflow) &&
    (delta < 0 ? position > 0.5 : position < limit - 0.5);
}
/** @param {CanvasNode} node @param {string} query */
function matchesSearch(node, query) {
  if ([node.label, node.text, node.file, node.url, node.folio?.description, node.folio?.name].some(field =>
    typeof field === "string" && field.toLowerCase().includes(query))) return true;
  const map = node.folio?.kind === "mindmap" && readMindmap(node.folio);
  const pending = map ? [map.root] : [];
  while (pending.length) {
    const topic = /** @type {MindmapTopic} */ (pending.pop());
    if (topic.text.toLowerCase().includes(query)) return true;
    for (const child of topic.children) pending.push(child);
  }
  return false;
}

/** @param {Element | null} target @param {HTMLElement} boundary @param {number} dx @param {number} dy */
function canScrollWithin(target, boundary, dx, dy) {
  const win = /** @type {ViewWindow} */ (boundary.ownerDocument.defaultView);
  for (let el = target; el && el !== boundary; el = el.parentElement) {
    if (el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight) continue;
    const css = win.getComputedStyle(el);
    const horizontal = css.direction === "rtl" ? -el.scrollLeft : el.scrollLeft;
    if (axisScrollable(css.overflowX, horizontal, el.scrollWidth - el.clientWidth, css.direction === "rtl" ? -dx : dx) ||
        axisScrollable(css.overflowY, el.scrollTop, el.scrollHeight - el.clientHeight, dy)) return true;
  }
  return false;
}
/** @type {Record<string,string>} */
const iconFallbacks = {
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

/** @param {Element} el @param {string} [name] @returns {void} */
function toolIcon(el, name) {
  if (!name) return;
  const mark = el.createSpan({ cls: "fc-tool-icon" });
  mark.setAttribute("aria-hidden", "true");
  // Folio's own drawn set first (the older names are kept as aliases), then Obsidian's icons.
  const own = { "folio-container": "fc-column", "folio-grid": "fc-grid" }[name] || name;
  if (!drawIcon(mark, own)) setIcon?.(mark, name);
  if (!mark.firstChild) mark.dataset.fallback = iconFallbacks[name] || "·";
}

const inks = [
  "#D6D9DF",
  "#C4C8D0",
  "#AFC4D8",
  "#B0C9B8",
  "#C2B7D6",
  "#D8C5AB",
  "#595959",
];
const classic = [
  "#e76a68",
  "#e49249",
  "#c7ae48",
  "#58a771",
  "#48a5a8",
  "#a37dd5",
];
/** @param {CanvasNode[]} nodes */
function extent(nodes) {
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
/** @param {CanvasData} data @returns {data is CanvasWithNodes} */
function hasNodeList(data) {
  return Array.isArray(data.nodes);
}

class Board {
  /**
   * @param {HTMLElement} host
   * @param {import("./document").FileSession} session
   * @param {import("./types").BoardView} view
   */
  constructor(host, session, view) {
    this.host = host;
    this.session = session;
    this.view = view;
    this.dom = /** @type {ViewDocument} */ (host.ownerDocument);
    /** @type {Map<string, import("./types").BoardItem>} */
    this.items = new Map();
    /** @type {Set<string>} */
    this.selected = new Set();
    this.camera = { x: 0, y: 0, z: 1 };
    /** @type {ReturnType<typeof routeEdges>} */
    this.routes = new Map();
    this.life = new this.dom.defaultView.AbortController();
    /** @type {string | null} */
    this.activeEdge = null;
    /** @type {number | undefined} */
    this.zoomLinesTimer = undefined;
    this.penMode = false;
    this.connecting = false;
    this.pen = { mode: "pen", color: "", width: 4 };
    this.stage = host.createDiv({ cls: "fc-stage" });
    this.stage.tabIndex = 0;
    this.toolbar = this.stage.createDiv({ cls: "fc-tools" });
    this.toolbar.setAttribute("role", "toolbar");
    this.toolbar.setAttribute("aria-label", "画布工具");
    this.toolbar.setAttribute("aria-orientation", "vertical");
    this.world = this.stage.createDiv({ cls: "fc-world" });
    this.edgeLayer = svg(this.dom, "svg", {
      class: "fc-edges",
      width: 1,
      height: 1,
    });
    this.handles = svg(this.dom, "svg", {
      class: "fc-edges fc-handles",
      width: 1,
      height: 1,
    });
    this.connectionLayer = svg(this.dom, "svg", {
      class: "fc-edges fc-connection", width: 1, height: 1, "aria-hidden": "true",
    });
    this.connectionPreview = svg(this.dom, "path", {
      class: "fc-connection-preview", "vector-effect": "non-scaling-stroke",
    });
    this.connectionPin = svg(this.dom, "circle", {
      class: "fc-connection-port", "vector-effect": "non-scaling-stroke",
    });
    this.connectionLayer.append(this.connectionPreview, this.connectionPin);
    this.world.append(this.edgeLayer, this.handles, this.connectionLayer);
    this.bindEdgeEvents();
    this.columnDropMark = this.world.createDiv({ cls: "fc-column-drop" });
    this.columnDropMark.hidden = true;
    // A picked container offers to add text: resting on a gap between its cards shows an insertion
    // line with a round + on it (a click adds text there), and a tab hangs under its bottom edge to
    // add text at the end. Both keep their size on screen at any zoom; neither changes the container.
    this.columnHint = this.world.createDiv({ cls: "fc-column-hint" });
    this.columnHint.hidden = true;
    this.columnPlus = this.world.createEl("button", { cls: "fc-column-plus", attr: { type: "button", "aria-label": "在此处添加文字", "data-canvas-control": "true" } });
    toolIcon(this.columnPlus, "plus");
    this.columnPlus.hidden = true;
    this.columnTab = this.world.createEl("button", { cls: "fc-column-add-tab", attr: { type: "button", "data-canvas-control": "true" } });
    toolIcon(this.columnTab, "plus");
    this.columnTab.createSpan({ text: "添加文字" });
    this.columnTab.hidden = true;
    for (const button of [this.columnPlus, this.columnTab]) {
      button.addEventListener("pointerdown", (e) => { e.stopPropagation(); e.preventDefault(); });
      button.addEventListener("dblclick", (e) => e.stopPropagation());
    }
    this.columnPlus.addEventListener("click", (e) => {
      e.stopPropagation();
      const slot = this.columnPlusSlot;
      this.hideColumnHint();
      if (!slot) return;
      if (slot.body) {
        this.select([slot.column.id]);
        this.items.get(slot.column.id)?.ctrl?.editBody?.();
      } else this.insertColumnText(slot.column.id, slot.index);
    });
    this.columnTab.addEventListener("click", (e) => {
      e.stopPropagation();
      const column = this.pickedColumn();
      if (!column) return;
      this.columnTab.hidden = true;
      this.insertColumnText(column.id, (columnContents(this.nodes).get(column.id) || []).length);
    });
    this.bind(this.stage, "pointermove", (e) => this.paintColumnHint(e));
    this.bind(this.stage, "pointerdown", (e) => { if (!this.columnPlus.contains(/** @type {Node | null} */ (e.target))) this.hideColumnHint(); }, { capture: true });
    this.bind(this.stage, "pointerleave", () => this.hideColumnHint());
    this.resizeFrame = this.world.createDiv({ cls: "fc-multi-resize" });
    this.resizeFrame.hidden = true;
    this.mountResizeHandles(this.resizeFrame);
    const ports = this.mountConnectDots();
    this.connectDots = ports.layer;
    this.connectDot = ports.dot;
    this.placePreview = this.world.createDiv({ cls: "fc-place-preview" });
    this.placePreview.hidden = true;
    this.contextToolbar = this.stage.createDiv({ cls: "fc-context-tools" });
    this.contextToolbar.setAttribute("role", "toolbar");
    this.contextToolbar.setAttribute("aria-label", "选区工具");
    this.contextToolbar.hidden = true;
    const tools = this.mountToolbar();
    this.creationButtons = tools.creationButtons;
    this.penButton = tools.penButton;
    this.groupButton = tools.groupButton;
    this.connectButton = tools.connectButton;
    this.moreButton = tools.moreButton;
    this.mapPanel = tools.mapPanel;
    this.viewTools = tools.viewTools;
    this.zoomValue = tools.zoomValue;
    this.status = tools.status;
    this.penDock = tools.penDock;
    this.searchPanel = tools.searchPanel;
    this.searchInput = tools.searchInput;
    this.searchCounter = tools.searchCounter;
    /** @type {CanvasNode[]} */
    this.searchResults = [];
    this.mountTooltip();
    this.applyPreferences();
    for (const toolbar of [this.toolbar, this.viewTools, this.contextToolbar]) {
      this.bind(toolbar, "keydown", (e) => this.toolbarKeys(toolbar, e));
      this.bind(toolbar, "scroll", () => this.closeToolMenus());
    }
    this.bind(this.dom, "pointerdown", (e) => {
      const p = this.popover;
      if (p && !p.el.contains(/** @type {Node | null} */ (e.target)) && !p.anchor?.contains(/** @type {Node | null} */ (e.target)))
        this.closePopover();
    }, { capture: true });
    this.bind(this.dom, "keydown", (e) => {
      if (e.key !== "Escape" || !this.popover) return;
      const { el } = this.popover;
      if (!this.host.contains(/** @type {Node | null} */ (e.target)) && !el.contains(/** @type {Node | null} */ (e.target))) return;
      e.preventDefault();
      e.stopPropagation();
      this.closePopover(true);
    }, { capture: true });
    this.bind(this.stage, "pointerdown", (e) => this.background(e));
    this.bind(this.stage, "pointerdown", (e) => {
      if (!this.placement || this.space || e.button !== 0 || this.isCanvasTool(e.target)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const { kind, fields } = this.placement;
      this.stopPlacement();
      this.add(kind, this.point(e), fields);
    }, { capture: true });
    this.bind(this.stage, "pointermove", (e) => this.previewPlacement(e));
    this.bind(this.stage, "contextmenu", (e) => {
      if (e.defaultPrevented || this.isCanvasTool(/** @type {Element} */ (e.target)) || /** @type {Element} */ (e.target).closest(".fc-frame,.fc-edges")) return;
      e.preventDefault();
      this.rightMenu(e, { blank: true });
    });
    this.bind(this.stage, "pointerdown", (e) => this.drawPointerDown(e), { capture: true });
    this.bind(this.stage, "pointerdown", (e) => this.connectionPointerDown(e), { capture: true });
    this.bind(this.stage, "pointermove", (e) => this.updateConnection(e));
    this.bind(this.stage, "pointerup", (e) => {
      const press = this.connectionPress;
      this.connectionPress = null;
      if (press?.id === e.pointerId && Math.hypot(e.clientX - press.x, e.clientY - press.y) >= 5)
        this.finishConnection(this.connectionTarget(e, this.dom.elementFromPoint(e.clientX, e.clientY)), e);
    });
    this.bind(this.stage, "pointercancel", () => { this.connectionPress = null; });
    this.bind(this.stage, "pointerleave", () => {
      this.clearConnectionPreview();
      this.placePreview.hidden = true;
    });
    this.bind(this.stage, "click", (e) => {
      if (!e.detail || (!this.connectionClick && !(this.penMode && !this.isCanvasTool(e.target)))) return;
      e.preventDefault();
      e.stopPropagation();
    }, { capture: true });
    this.bind(this.stage, "dblclick", (e) => {
      if (this.connecting || this.connectionClick || this.penMode || this.placement) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (this.columnDoubleClick(e)) return;
      const kind = this.prefs.doubleClick;
      if ((e.target === this.stage || e.target === this.world) && kind !== "none")
        this.add(TEXT_CREATE_KINDS.includes(kind) ? kind : "note", this.point(e));
    }, { capture: true });
    this.bind(this.stage, "dragover", (e) => {
      if (e.dataTransfer?.types.includes(placementType) && this.placement) {
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        this.previewPlacement(e);
        return;
      }
      if (
        e.dataTransfer?.types.includes("Files") ||
        e.dataTransfer?.types.includes("text/plain") ||
        e.dataTransfer?.types.includes("text/uri-list")
      ) {
        e.preventDefault();
        if (e.dataTransfer.types.includes("Files")) e.dataTransfer.dropEffect = "copy";
      }
    });
    this.bind(this.stage, "dragleave", (e) => {
      if (!this.stage.contains(/** @type {Node | null} */ (e.relatedTarget))) this.placePreview.hidden = true;
    });
    this.bind(this.stage, "drop", (e) => {
      const kind = e.dataTransfer?.getData(placementType);
      if (kind && this.placement?.kind === kind) {
        e.preventDefault();
        const { fields } = this.placement;
        this.stopPlacement();
        this.add(kind, this.point(e), fields);
        return;
      }
      // Several files, or one picture or video, dragged from Obsidian's file explorer.
      const drag = /** @type {DragApp} */ (this.view.app)?.dragManager?.draggable;
      const dragged = drag && (drag.type === "file" || drag.type === "files")
        ? (drag.files ?? (drag.file ? [drag.file] : [])).filter((f) => f && typeof f.path === "string" && "extension" in f)
        : [];
      if (dragged.length > 1 || (dragged.length === 1 && mediaKind(dragged[0].path) !== "other")) {
        e.preventDefault();
        e.stopPropagation();
        void this.addVaultFiles(dragged, this.point(e));
        return;
      }
      // Files from Finder or another app: copied into the attachment folder.
      const files = [...(e.dataTransfer?.files || [])];
      if (files.length && !dragged.length) {
        e.preventDefault();
        e.stopPropagation();
        void this.importFiles(files, this.point(e));
        return;
      }
      const plain = e.dataTransfer?.getData("text/plain") || "",
        uri = e.dataTransfer?.getData("text/uri-list") || "";
      const link = plain.match(
        /^!?\[\[([^\]|#]+)(#[^\]|]*)?(?:\|[^\]]*)?\]\]$/,
      );
      const file =
        link &&
        this.view.app.metadataCache.getFirstLinkpathDest(
          link[1],
          this.session.file.path,
        );
      if (file) {
        e.preventDefault();
        this.add(
          {
            type: "file",
            file: file.path,
            ...(link[2] ? { subpath: link[2] } : {}),
          },
          this.point(e),
        );
      } else if (/^https?:\/\//i.test(uri)) {
        e.preventDefault();
        this.add({ type: "link", url: uri.split(/\r?\n/)[0] }, this.point(e));
      }
    });
    this.bind(
      this.stage,
      "wheel",
      (e) => {
        if (this.isCanvasTool(e.target)) return;
        const dx = e.shiftKey ? e.deltaX || e.deltaY : e.deltaX;
        const dy = e.shiftKey ? 0 : e.deltaY;
        const zooming = e.ctrlKey || e.metaKey;
        if (!zooming && canScrollWithin(/** @type {Element | null} */ (e.target), this.stage, dx, dy)) return;
        e.preventDefault();
        const scale =
          e.deltaMode === 1
            ? 16
            : e.deltaMode === 2
              ? this.stage.clientHeight
              : 1;
        if (zooming) {
          const p = this.point(e);
          const z = this.camera.z;
          this.camera.z = Math.max(
            0.04,
            Math.min(
              8,
              z *
                Math.exp(
                    Math.max(-0.15, Math.min(0.15, -e.deltaY * scale * (e.metaKey && !e.ctrlKey ? 0.002 : 0.01))),
                ),
            ),
          );
          this.camera.x += p.x * (z - this.camera.z);
          this.camera.y += p.y * (z - this.camera.z);
        } else {
          this.camera.x -= dx * scale;
          this.camera.y -= dy * scale;
        }
        this.transform();
      },
      { passive: false },
    );
    this.bind(this.stage, "keydown", (e) => this.keys(e));
    this.bind(this.stage, "keyup", (e) => {
      if (e.code === "Space") this.space = false;
    });
    this.bind(this.dom.defaultView, "blur", () => {
      this.space = false;
      this.connectionPress = null;
      this.clearConnectionPreview();
      this.endGesture?.();
      this.closeToolMenus();
    });
    for (const name of /** @type {const} */ (["copy", "cut", "paste"]))
      this.bind(this.stage, name, (e) => this.clip(name, e));
    this.map = mountMinimap(this.mapPanel, {
      getNodes: () => this.nodes,
      getView: () => this.viewport(),
      setCenter: (x, y) => this.center(x, y),
    });
    this.resizeObs = new ResizeObserver(() => {
      if (!this.fitted) this.fit();
      else {
        if (!this.mapPanel.hidden) this.map.update();
        this.positionContext();
        this.positionPopover();
        this.positionPenDock();
      }
    });
    this.resizeObs.observe(this.stage);
    this.refresh();
    this.fit();
  }
  /** @template {keyof HTMLElementEventMap} K @param {EventTarget} el @param {K} type @param {(event:HTMLElementEventMap[K])=>void} fn @param {AddEventListenerOptions} [opts] */
  bind(el, type, fn, opts = {}) {
    el.addEventListener(type, /** @type {EventListener} */ (fn), { ...opts, signal: this.life.signal });
  }
  /**
   * One tooltip for the board's own buttons: Obsidian's (from aria-label) is turned off on them
   * with --no-tooltip, so a button never shows two, and this one can carry the tool's key.
   * It uses Obsidian's tooltip look and sits on the side away from the toolbar's edge.
   */
  mountTooltip() {
    /** @type {number|null} */
    let timer = null, /** @type {HTMLElement|null} */ shown = null;
    const hide = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = null;
      shown = null;
      this.tooltipEl?.remove();
      this.tooltipEl = null;
    };
    /** @param {HTMLElement} button */
    const show = (button) => {
      hide();
      const label = button.getAttribute("aria-label");
      if (!label || !button.isConnected) return;
      shown = button;
      const tip = this.dom.body.createDiv({ cls: "tooltip fc-tooltip" });
      tip.createSpan({ text: label });
      if (button.dataset.key) tip.createSpan({ cls: "fc-tooltip-key", text: button.dataset.key });
      const r = button.getBoundingClientRect(), t = tip.getBoundingClientRect();
      const win = this.dom.defaultView;
      const rail = /** @type {HTMLElement} */ (button.closest(".fc-tools"));
      const side = rail ? { right: "left", left: "right", top: "bottom", bottom: "top" }[/** @type {import("./types").Side} */ (rail.dataset.side || "right")] : "top";
      let x, y;
      // Beside the rail's own edge, not the button's, so every tip sits the same small gap away.
      const edge = rail?.getBoundingClientRect() || r;
      if (side === "left") { x = edge.left - t.width - 6; y = r.top + r.height / 2 - t.height / 2; }
      else if (side === "right") { x = edge.right + 6; y = r.top + r.height / 2 - t.height / 2; }
      else if (side === "bottom") { x = r.left + r.width / 2 - t.width / 2; y = edge.bottom + 6; }
      else { x = r.left + r.width / 2 - t.width / 2; y = (rail ? edge.top : r.top) - t.height - 6; }
      tip.style.left = Math.max(4, Math.min(win.innerWidth - t.width - 4, x)) + "px";
      tip.style.top = Math.max(4, Math.min(win.innerHeight - t.height - 4, y)) + "px";
      tip.dataset.side = side;
      this.tooltipEl = tip;
    };
    this.bind(this.host, "pointerover", (e) => {
      const button = /** @type {Element | null} */ (e.target)?.closest?.(TIPPED);
      if (!(button instanceof this.dom.defaultView.HTMLElement) || button === shown || !this.host.contains(button)) return;
      // A menu of named choices is open: its words say enough.
      if (e.pointerType === "touch" || button.getAttribute("aria-expanded") === "true" || this.popover) return;
      hide();
      timer = window.setTimeout(() => show(button), 450);
    });
    this.bind(this.host, "pointerout", (e) => {
      const button = /** @type {Element | null} */ (e.target)?.closest?.(TIPPED);
      if (button && !button.contains(/** @type {Node | null} */ (e.relatedTarget))) hide();
    });
    this.bind(this.host, "pointerdown", hide, { capture: true });
    this.bind(this.host, "wheel", hide, { capture: true, passive: true });
    this.hideTooltip = hide;
  }
  mountToolbar() {
    const create = this.toolbar.createDiv({ cls: "fc-tool-section fc-tools-create" });
    const structure = this.toolbar.createDiv({ cls: "fc-tool-section fc-tools-structure" });
    /** @type {Map<string, HTMLButtonElement>} */
    const creationButtons = new Map();
    for (const [kind, label, icon] of creationTools) {
      const picks = kind === "file" || kind === "link";
      const button = this.addTool(create, {
        label, icon, compact: true, run: (anchor, e) => {
          if (picks) void this.createFromTool(kind);
          else if (e?.detail) this.startPlacement(kind, label, anchor);
          else this.add(kind);
        },
      });
      creationButtons.set(kind, button);
      this.showToolKey(button, label, kind);
      if (picks) continue;
      button.draggable = true;
      this.bind(button, "dragstart", (e) => {
        if (!e.dataTransfer) return;
        this.startPlacement(kind, label, button, true);
        e.dataTransfer.setData(placementType, kind);
        e.dataTransfer.effectAllowed = "copy";
      });
      this.bind(button, "dragend", () => this.stopPlacement());
    }
    const penButton = this.addTool(structure, {
      label: "画笔", icon: "fc-pen", compact: true, run: () => this.setPenMode(!this.penMode),
    });
    penButton.setAttribute("aria-pressed", "false");
    this.showToolKey(penButton, "画笔", "pen");
    const groupButton = this.addTool(structure, { label: "群组", icon: "fc-group", compact: true, run: (anchor, e) => {
      if (!this.selected.size && e?.detail) this.startPlacement("group", "群组", anchor);
      else this.group();
    } });
    this.showToolKey(groupButton, "群组", "group");
    const connectButton = this.addTool(structure, {
      label: "连线", icon: "fc-connect", compact: true, run: () => {
        this.setConnectionMode(!this.connecting);
        this.stage.focus({ preventScroll: true });
      },
    });
    connectButton.setAttribute("aria-pressed", "false");
    this.showToolKey(connectButton, "连线", "connect");
    const moreButton = this.addTool(structure, {
      label: "更多", icon: "fc-more", popup: true, compact: true,
      run: (anchor) => this.menu(anchor),
    });
    const corner = this.stage.createDiv({ cls: "fc-view-controls" });
    const mapPanel = corner.createDiv({ cls: "fc-map-panel" });
    mapPanel.id = "fc-map-" + uid();
    mapPanel.hidden = true;
    const viewTools = corner.createDiv({ cls: "fc-view-tools" });
    viewTools.setAttribute("role", "toolbar");
    viewTools.setAttribute("aria-label", "视野工具");
    // Zoom first, then fit, then the board's own views and history, each part set off by a rule.
    const part = () => viewTools.createDiv({ cls: "fc-view-group" });
    const zoom = part();
    this.addTool(zoom, { label: "缩小", icon: "minus", compact: true, run: () => this.zoomBy(1 / 1.25) });
    const zoomValue = /** @type {HTMLSpanElement} */ (this.addTool(zoom, { label: "缩放至 100%", run: () => this.zoomBy(1 / this.camera.z) })
      .querySelector(".fc-tool-label"));
    zoomValue.classList.add("fc-zoom-value");
    this.addTool(zoom, { label: "放大", icon: "plus", compact: true, run: () => this.zoomBy(1.25) });
    this.addTool(part(), { label: "适应", icon: "fc-fit", compact: true, run: () => this.fit() });
    const views = part();
    const minimap = this.addTool(views, {
      label: "缩略图", icon: "fc-minimap", compact: true, run: (anchor) => {
        mapPanel.hidden = !mapPanel.hidden;
        anchor.setAttribute("aria-expanded", String(!mapPanel.hidden));
        if (!mapPanel.hidden) this.map.update();
      },
    });
    minimap.setAttribute("aria-expanded", "false");
    minimap.setAttribute("aria-controls", mapPanel.id);
    this.addTool(views, { label: "搜索画布", icon: "fc-search", compact: true, run: () => {
      if (this.searchPanel.hidden) this.openSearch();
      else this.closeSearch();
    } });
    this.addTool(views, {
      label: "背景", icon: "fc-background", compact: true, popup: true,
      run: (anchor) => this.showPopover(anchor, "背景", (el) => this.gridMenu(el)),
    });
    const history = part();
    this.addTool(history, { label: "撤销", icon: "undo-2", compact: true, run: () => this.history(false) });
    this.addTool(history, { label: "重做", icon: "redo-2", compact: true, run: () => this.history(true) });
    const search = this.mountSearch(corner, viewTools);
    const status = this.stage.createSpan({ cls: "fc-status" });
    status.setAttribute("role", "status");
    const penDock = this.mountPenDock();
    return {
      creationButtons, penButton, groupButton, connectButton, moreButton,
      mapPanel, viewTools, zoomValue, status, penDock, ...search,
    };
  }
  /** @param {HTMLElement} parent @param {ToolCommand} command */
  addTool(parent, command) {
    const { label, icon, compact, danger, popup } = command;
    const button = parent.createEl("button", { type: "button", cls: "fc-tool-button" });
    button.setAttribute("aria-label", label);
    button.classList.toggle("is-compact", !!compact);
    button.classList.toggle("is-danger", !!danger);
    if (popup) {
      button.setAttribute("aria-haspopup", "dialog");
      button.setAttribute("aria-expanded", "false");
    }
    toolIcon(button, icon);
    if (command.pressed !== undefined) button.setAttribute("aria-pressed", String(!!command.pressed));
    button.createSpan({ cls: "fc-tool-label", text: label });
    // A mouse command can act on the current card editor without moving its focus.
    button.addEventListener("pointerdown", (e) => { if (!button.draggable) e.preventDefault(); });
    return this.bindTool(button, command);
  }
  /** The tooltip names the tool's key; the accessible name stays the plain label. */
  /** @param {HTMLButtonElement} button @param {string} label @param {string} tool */
  showToolKey(button, label, tool) {
    (/** @type {Board & BoardCaches} */ (this).toolKeyButtons ??= new Map()).set(tool, { button, label });
    this.paintToolKey(tool);
  }
  /** @param {string} tool */
  paintToolKey(tool) {
    const entry = /** @type {Board & BoardCaches} */ (this).toolKeyButtons?.get(tool);
    if (!entry) return;
    const combo = this.shortcuts.get("tool-" + tool);
    // The key shows in the button's tooltip (see mountTooltip).
    if (combo) {
      entry.button.dataset.key = formatCombo(combo);
      entry.button.setAttribute("aria-keyshortcuts", combo.replace("Mod", "Meta"));
    } else {
      delete entry.button.dataset.key;
      entry.button.removeAttribute("aria-keyshortcuts");
    }
  }
  get shortcuts() {
    const own = this.prefs.shortcuts;
    if (!this.resolvedShortcuts || this.resolvedFor !== own) {
      /** @type {Record<string,string>} */
      this.resolvedFor = own;
      this.resolvedShortcuts = resolveShortcuts(own);
    }
    return this.resolvedShortcuts;
  }
  /** Runs a settings-bound command; false when it does not apply now. */
  /** @param {string} id */
  runShortcut(id) {
    if (id.startsWith("tool-")) return this.useToolKey(id.slice(5)), true;
    if (id === "duplicate") return this.selected.size ? (this.duplicate(), true) : false;
    if (id === "group") return this.selected.size ? (this.group(), true) : false;
    if (id === "ungroup") return this.selected.size ? (this.ungroup(), true) : false;
    if (id === "search") return this.openSearch(), true;
    if (id === "zoom-in") return this.zoomBy(1.25), true;
    if (id === "zoom-out") return this.zoomBy(1 / 1.25), true;
    if (id === "zoom-reset") return this.zoomBy(1 / this.camera.z), true;
    if (id === "fit") return this.fit(), true;
    if (id === "fit-selection") return this.fitSelection(), true;
    if (id === "fit-content") return this.fitSelectedToContent();
    if (arrangeCommands.some(([command]) => command === id)) {
      if (this.selectionRoots().length < 2) return false;
      this.arrangeBy(id);
      return true;
    }
    return false;
  }
  /** A tool's letter key: the same as pressing its toolbar button. */
  /** @param {string} tool */
  useToolKey(tool) {
    if (tool === "select") {
      if (this.placement) this.stopPlacement();
      if (this.penMode) this.setPenMode(false);
      if (this.connecting) this.setConnectionMode(false);
      return;
    }
    if (tool === "pen") return this.setPenMode(!this.penMode);
    if (tool === "connect") return this.setConnectionMode(!this.connecting);
    if (tool === "group" && this.selected.size) return this.group();
    const anchor = tool === "group" ? this.groupButton : this.creationButtons.get(tool);
    if (anchor) this.startPlacement(tool, toolLabels[tool], anchor);
  }
  /** @param {HTMLButtonElement} button @param {ToolCommand} options */
  bindTool(button, { run, disabled, paint, nightPaint, line }) {
    if (paint) button.style.setProperty("--fc-tool-paint", paint);
    if (paint) button.style.setProperty("--fc-night-paint", nightPaint || paint);
    if (line) button.dataset.line = line;
    button.disabled = !!disabled;
    button.onclick = (e) => {
      e.stopPropagation();
      if (button.disabled) return;
      if (this.connecting && this.toolbar.contains(button) && button !== this.connectButton)
        this.setConnectionMode(false);
      if (this.penMode && this.toolbar.contains(button) && button !== this.penButton)
        this.setPenMode(false);
      if (this.placement && this.placement.anchor !== button) this.stopPlacement();
      void run(button, e);
    };
    return button;
  }
  /** @param {HTMLElement} toolbar @param {KeyboardEvent} e */
  toolbarKeys(toolbar, e) {
    const arrows = toolbar === this.toolbar ? ["ArrowUp", "ArrowDown"] : ["ArrowLeft", "ArrowRight"];
    if (![...arrows, "Home", "End"].includes(e.key) || e.altKey || e.metaKey || e.ctrlKey) return;
    const buttons = /** @type {HTMLButtonElement[]} */ ([...toolbar.querySelectorAll("button:not(:disabled)")]);
    const current = /** @type {readonly (EventTarget | null)[]} */ (buttons).indexOf(e.target);
    if (current < 0) return;
    const next = e.key === "Home" ? 0 : e.key === "End" ? buttons.length - 1
      : (current + buttons.length + (e.key === arrows[0] ? -1 : 1)) % buttons.length;
    e.preventDefault();
    e.stopPropagation();
    buttons[next].focus();
  }
  /** @param {number} factor */
  zoomBy(factor) {
    const { x, y, width, height } = this.viewport();
    this.camera.z = clamp(this.camera.z * factor, 0.04, 8);
    this.center(x + width / 2, y + height / 2);
  }
  /** @param {HTMLElement} corner @param {HTMLElement} viewTools */
  mountSearch(corner, viewTools) {
    const panel = corner.createDiv({ cls: "fc-search-panel" });
    panel.hidden = true;
    corner.insertBefore(panel, viewTools);
    panel.setAttribute("role", "search");
    const searchInput = panel.createEl("input", { type: "search", placeholder: "搜索画布" });
    searchInput.setAttribute("aria-label", "搜索画布");
    const searchCounter = panel.createSpan({ cls: "fc-search-count" });
    searchCounter.setAttribute("role", "status");
    this.addTool(panel, { label: "上一个匹配", icon: "chevron-up", compact: true, run: () => this.navigateSearch(-1) });
    this.addTool(panel, { label: "下一个匹配", icon: "chevron-down", compact: true, run: () => this.navigateSearch(1) });
    this.addTool(panel, { label: "关闭搜索", icon: "x", compact: true, run: () => this.closeSearch() });
    this.bind(searchInput, "input", () => this.updateSearch(true));
    this.bind(panel, "keydown", e => {
      if (e.isComposing) return;
      if (e.key === "Escape") this.closeSearch();
      else if (e.target === searchInput && e.key === "Enter") this.navigateSearch(e.shiftKey ? -1 : 1);
      else return;
      e.preventDefault();
      e.stopPropagation();
    });
    return { searchPanel: panel, searchInput, searchCounter };
  }
  openSearch() {
    this.searchPanel.hidden = false;
    this.updateSearch();
    this.searchInput.focus({ preventScroll: true });
    this.searchInput.select();
  }
  closeSearch() {
    this.searchPanel.hidden = true;
    /** @type {string | null} */
    this.searchActive = null;
    this.updateSearch();
    this.stage.focus({ preventScroll: true });
  }
  updateSearch(reset = false) {
    const query = this.searchPanel.hidden ? "" : this.searchInput.value.trim().toLowerCase();
    this.searchResults = query ? this.nodes.filter(n => matchesSearch(n, query)) : [];
    if (reset || !this.searchResults.some(n => n.id === this.searchActive)) this.searchActive = null;
    const matches = new Set(this.searchResults.map(n => n.id));
    for (const [id, item] of this.items) {
      item.el.classList.toggle("is-search-match", matches.has(id));
      item.el.classList.toggle("is-search-current", this.searchActive === id);
    }
    const index = this.searchResults.findIndex(n => n.id === this.searchActive);
    this.searchCounter.textContent = query ? (index < 0 ? String(matches.size) : `${index + 1} / ${matches.size}`) : "";
  }
  /** @param {number} delta */
  navigateSearch(delta) {
    const matches = this.searchResults;
    if (!matches.length) return;
    const index = matches.findIndex(n => n.id === this.searchActive);
    const n = matches[(matches.length + (index < 0 && delta < 0 ? 0 : index) + delta) % matches.length];
    this.searchActive = n.id;
    this.updateSearch();
    this.center(n.x + n.width / 2, n.y + n.height / 2);
  }
  /** @param {string} label */
  toolAnchor(label) {
    if (this.contextToolbar.hidden) return null;
    return [...this.contextToolbar.querySelectorAll("button")]
      .find((button) => button.getAttribute("aria-label") === label) || null;
  }
  renderContext() {
    const { mode, sections } = this.contextCommands();
    const toolbar = this.contextToolbar;
    if (mode !== toolbar.dataset.selection) {
      toolbar.dataset.selection = mode;
      toolbar.replaceChildren();
    }
    sections.forEach((commands, index) => {
      const group = /** @type {HTMLElement} */ (toolbar.children[index] || toolbar.createDiv({ cls: "fc-tool-section" }));
      const existing = new Map([.../** @type {HTMLCollectionOf<HTMLButtonElement>} */ (group.children)].map((button) => [button.getAttribute("aria-label"), button]));
      commands.forEach((command, i) => {
        const button = existing.get(command.label) || this.addTool(group, { ...command, compact: true });
        this.bindTool(button, command);
        if (group.children[i] !== button) group.insertBefore(button, group.children[i] || null);
        existing.delete(command.label);
      });
      for (const button of existing.values()) button.remove();
    });
    while (toolbar.children.length > sections.length) toolbar.lastElementChild?.remove();
    this.positionContext();
  }
  positionContext() {
    const toolbar = this.contextToolbar;
    const card = /** @type {import("./types").CardController | null} */ (this.selected.size === 1 && this.items.get([...this.selected][0])?.ctrl);
    card?.repositionEditor?.();
    this.positionResizeFrame();
    const { x, y, z } = this.camera;
    const w = this.stage.clientWidth;
    const h = this.stage.clientHeight;
    const r = this.activeEdge && this.routes.get(this.activeEdge);
    const selected = this.selected.size && extent(this.nodes.filter((n) => this.selected.has(n.id)));
    /** @param {Point} p */
    const visible = (p) => p.x * z + x >= 0 && p.x * z + x <= w && p.y * z + y >= 0 && p.y * z + y <= h;
    const label = r && { x: r.labelX, y: r.labelY };
    const visibleEdge = label && !visible(label) ? r.samples?.filter(visible) : null;
    const mark = visibleEdge?.[Math.floor(visibleEdge.length / 2)] || label;
    const box = mark
      ? { ...mark, w: 0, h: 0 }
      : selected;
    if (!box || this.gesture || this.connecting || this.penMode || card?.isEditing?.() || !toolbar.childElementCount) {
      toolbar.hidden = true;
      return;
    }
    const left = x + box.x * z;
    const top = y + box.y * z;
    const right = left + box.w * z;
    const bottom = top + box.h * z;
    if (right < 0 || left > w || bottom < 0 || top > h) {
      toolbar.hidden = true;
      return;
    }
    const pad = 8;
    const gap = r ? 16 : 9;
    toolbar.hidden = false;
    const width = toolbar.offsetWidth;
    const height = toolbar.offsetHeight;
    const center = (Math.max(0, left) + Math.min(w, right)) / 2;
    const above = top - gap - height;
    // Under a picked container hangs its add-text tab: below, the toolbar goes past it.
    const tab = !r && this.columnTab && !this.columnTab.hidden ? this.columnTab.getBoundingClientRect().height + 8 : 0;
    const below = bottom + gap + tab;
    // Keep clear of the creation toolbar on whichever side it sits.
    const side = this.toolbar.dataset.side || "right";
    const bar = this.toolbar.hidden ? null : {
      left: this.toolbar.offsetLeft, top: this.toolbar.offsetTop,
      right: this.toolbar.offsetLeft + this.toolbar.offsetWidth, bottom: this.toolbar.offsetTop + this.toolbar.offsetHeight,
    };
    const lowX = bar && side === "left" ? bar.right + pad : pad;
    const highX = bar && side === "right" ? bar.left - width - pad : w - width - pad;
    const lowY = bar && side === "top" ? bar.bottom + pad : pad;
    const highY = bar && side === "bottom" ? bar.top - height - pad : h - height - pad;
    /** @param {number} left @param {number} top */
    const place = (left, top) => ({
      x: clamp(left, lowX, Math.max(lowX, highX)),
      y: clamp(top, lowY, Math.max(lowY, highY)),
    });
    const nominal = place(center - width / 2, above >= pad ? above : below);
    const location = !r ? nominal : this.edgeToolbarPosition(nominal, [
      place(center - width / 2, above), place(center - width / 2, below),
      place(center - gap - width, top - height / 2), place(center + gap, top - height / 2),
    ], width, height, r, place);
    toolbar.style.left = location.x + "px";
    toolbar.style.top = location.y + "px";
  }
  /**
   * Where an edge's toolbar covers least: never the line itself, its handles or its label if any
   * place avoids them, and as few cards as possible after that.
   */
  /** @param {Point} nominal @param {Point[]} alternatives @param {number} width @param {number} height @param {Route | null} [route] @param {(x:number,y:number)=>Point} [place] */
  edgeToolbarPosition(nominal, alternatives, width, height, route = null, place = (a, b) => ({ x: a, y: b })) {
    const { x, y, z } = this.camera;
    /** @param {number} a @param {number} b @param {number} c @param {number} d */
    const overlap = (a, b, c, d) => Math.max(0, Math.min(b, d) - Math.max(a, c));
    const cards = this.nodes.filter((node) => node.type !== "group");
    /** @param {Point} p */
    const screen = (p) => ({ x: x + p.x * z, y: y + p.y * z });
    const marks = route ? [
      ...(route.samples || []).map(screen),
      screen({ x: route.x1, y: route.y1 }), screen({ x: route.x2, y: route.y2 }),
      screen({ x: route.bendX ?? route.labelX, y: route.bendY ?? route.labelY }), screen({ x: route.labelX, y: route.labelY }),
    ] : [];
    const candidates = [nominal, ...alternatives];
    if (marks.length) {
      // Also beside the whole line, not only beside its middle.
      const xs = marks.map((p) => p.x), ys = marks.map((p) => p.y);
      const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      const mid = (nominal.x + width / 2);
      candidates.push(place(mid - width / 2, minY - 14 - height), place(mid - width / 2, maxY + 14),
        place(minX - 14 - width, (minY + maxY - height) / 2), place(maxX + 14, (minY + maxY - height) / 2));
    }
    const margin = 10;
    /** @param {Point} pos */
    const score = (pos) => {
      const hits = marks.filter((p) => p.x > pos.x - margin && p.x < pos.x + width + margin &&
        p.y > pos.y - margin && p.y < pos.y + height + margin).length;
      const covered = cards.reduce((sum, card) => sum +
        overlap(pos.x, pos.x + width, x + card.x * z, x + (card.x + card.width) * z) *
        overlap(pos.y, pos.y + height, y + card.y * z, y + (card.y + card.height) * z), 0);
      // Distance from the line's middle keeps the toolbar near what it acts on.
      const far = Math.hypot(pos.x + width / 2 - (nominal.x + width / 2), pos.y - nominal.y) / 100;
      return hits * 1e7 + covered + far;
    };
    let best = nominal;
    let lowest = score(best);
    for (const candidate of candidates.slice(1)) {
      const value = score(candidate);
      if (value < lowest) {
        best = candidate;
        lowest = value;
      }
    }
    return best;
  }
  closePopover(restoreFocus = false) {
    if (!this.popover) return;
    const { el, anchor } = this.popover;
    this.popover.restore?.();
    /** @type {Popover|null} */
    this.popover = null;
    el.remove();
    anchor?.setAttribute("aria-expanded", "false");
    if (restoreFocus) (anchor?.isConnected ? anchor : this.stage).focus({ preventScroll: true });
  }
  closeToolMenus() {
    this.closePopover();
    if (this.selected.size === 1)
      this.items.get([...this.selected][0])?.ctrl?.closeTools?.();
  }
  /** @param {Origin} origin @param {string} label @param {BuildMenu} build */
  showPopover(origin, label, build) {
    const anchor = /** @type {HTMLElement} */ (origin).getBoundingClientRect ? /** @type {HTMLElement} */ (origin) : null;
    const same = anchor && this.popover?.anchor === anchor;
    this.closeToolMenus();
    if (same) return;
    const el = this.host.createDiv({ cls: "fc-tool-popover" });
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-label", label);
    anchor?.setAttribute("aria-expanded", "true");
    /** @type {Popover|null} */
    this.popover = { el, anchor, x: /** @type {PointerLike} */ (origin).clientX, y: /** @type {PointerLike} */ (origin).clientY };
    build(el);
    this.positionPopover();
    const focus = /** @type {HTMLInputElement | HTMLButtonElement} */ (el.querySelector('input:not([type="color"]),button:not(:disabled)'));
    focus?.focus({ preventScroll: true });
    if (focus?.type === "text") focus.select();
  }
  positionPopover() {
    if (!this.popover) return;
    const { el, anchor, x, y } = this.popover;
    if (anchor && (!anchor.isConnected || anchor.closest("[hidden]"))) {
      this.closePopover();
      return;
    }
    const rail = anchor?.closest(".fc-tools, .fc-pen-dock") && (this.toolbar.dataset.side || "right");
    const target = anchor || (x !== undefined && y !== undefined && { left: x, top: y, bottom: y });
    if (!target) return this.closePopover();
    positionPopup(el, target, {
      within: this.host, relativeTo: this.host,
      side: rail ? { right: "left", left: "right", top: "below", bottom: "above" }[/** @type {import("./types").Side} */ (rail)] : "below",
      gap: anchor ? 6 : 0,
    });
  }
  get data() {
    return this.session.doc.data;
  }
  /** @returns {import("./types").CanvasNode[]} */
  get nodes() {
    return this.data.nodes || [];
  }
  viewport() {
    const { x, y, z } = this.camera;
    return {
      x: -x / z,
      y: -y / z,
      width: this.stage.clientWidth / z,
      height: this.stage.clientHeight / z,
    };
  }
  /** @param {number} x @param {number} y */
  center(x, y) {
    this.camera.x = this.stage.clientWidth / 2 - x * this.camera.z;
    this.camera.y = this.stage.clientHeight / 2 - y * this.camera.z;
    this.transform();
  }
  /** @param {Viewport} view */
  restoreViewport(view) {
    if (this.stage.clientWidth < 50 || this.stage.clientHeight < 50) {
      this.pendingViewport = view;
      this.fitted = false;
      return;
    }
    this.camera.z = view.zoom;
    this.center(view.centerX, view.centerY);
    this.fitted = true;
  }
  /** @param {CanvasNode[]} [nodes] */
  fit(nodes = this.nodes) {
    const w = this.stage.clientWidth,
      h = this.stage.clientHeight;
    if (w < 50 || h < 50) return;
    if (this.pendingViewport) {
      const vp = this.pendingViewport;
      this.pendingViewport = null;
      this.restoreViewport(vp);
      return;
    }
    const r = extent(nodes);
    this.camera.z = r
      ? Math.max(
          0.04,
          Math.min(
            1.5,
            (w - 60) / Math.max(1, r.w),
            (h - 60) / Math.max(1, r.h),
          ),
        )
      : 1;
    this.center(r ? r.x + r.w / 2 : 0, r ? r.y + r.h / 2 : 0);
    this.fitted = true;
  }
  fitSelection() {
    if (this.selected.size) this.fit(this.nodes.filter(node => this.selected.has(node.id)));
  }
  /** @returns {Preferences} */
  get prefs() {
    return this.view.preferences || (/** @type {Board & BoardCaches} */ (this).localPrefs ??= { ...DEFAULT_PREFERENCES });
  }
  /** @template {keyof Preferences} K @param {K} key @param {Preferences[K]} value */
  setPreference(key, value) {
    if (this.prefs[key] === value) return;
    this.prefs[key] = value;
    this.view.savePreferences?.();
    this.applyPreferences();
  }
  /** Brings this board in line with the shared preferences (grid, blank drag, toolbar tools). */
  applyPreferences() {
    this.paintGrid();
    this.stage.dataset.blankDrag = this.prefs.blankDrag === "pan" ? "pan" : "select";
    for (const [kind, button] of this.creationButtons || []) button.hidden = this.toolHidden(kind);
    const section = /** @type {HTMLElement | null | undefined} */ (this.toolbar?.querySelector(".fc-tools-create"));
    if (section) section.hidden = creationTools.every(([kind]) => this.toolHidden(kind));
    // 更多 holds the tools kept off the rail; with none, it goes.
    if (this.moreButton) this.moreButton.hidden = !creationTools.some(([kind]) => this.toolHidden(kind));
    if (section && this.creationButtons) {
      const sorted = this.orderedTools().map(([kind]) => this.creationButtons.get(kind)).filter(button => button !== undefined);
      if (sorted.some((button, i) => section.children[i] !== button)) section.append(...sorted);
    }
    for (const tool of /** @type {Board & BoardCaches} */ (this).toolKeyButtons?.keys() || []) this.paintToolKey(tool);
    if (this.toolbar) {
      this.toolbar.dataset.side = ["left", "right", "top", "bottom"].includes(this.prefs.toolbarSide) ? this.prefs.toolbarSide : "right";
      this.toolbar.dataset.size = ["compact", "normal", "large"].includes(this.prefs.toolbarSize) ? this.prefs.toolbarSize : "normal";
      this.stage.dataset.toolbarSide = this.toolbar.dataset.side;
    }
    this.positionPenDock();
  }
  get gridSize() {
    const size = Number(this.prefs.gridSize);
    return size >= 4 && size <= 200 ? size : DEFAULT_PREFERENCES.gridSize;
  }
  /** A board coordinate on the grid when snapping is on. */
  /** @param {number} value */
  snap(value) {
    return this.prefs.snap ? Math.round(value / this.gridSize) * this.gridSize : value;
  }
  /** The background grid follows the camera; at small zooms it thins out by doubling its step. */
  paintGrid() {
    const style = ["dots", "lines", "none"].includes(this.prefs.grid) ? this.prefs.grid : "dots";
    this.stage.dataset.grid = style;
    const ground = boardBackground(this.prefs.background);
    if (this.groundPainted !== ground) {
      this.stage.style.backgroundColor = ground;
      this.stage.dataset.background = this.prefs.background ? (this.prefs.background.startsWith("#") ? "custom" : this.prefs.background) : "theme";
      /** @type {string} */
      this.groundPainted = ground;
    }
    this.stage.dataset.snap = String(!!this.prefs.snap);
    const { x, y, z } = this.camera;
    // Zoomed out, the grid thins out by a factor set by the zoom alone, the same for every pitch,
    // so pitches keep their proportions (16 stays half of 32) instead of each doubling on its own.
    let thin = 1;
    while (20 * z * thin < 12) thin *= 2;
    const step = this.gridSize * z * thin;
    // Set the background itself: a custom property here would be inherited by every card, and
    // changing it on each pan step would restyle the whole board.
    const shift = style === "dots" ? step / 2 : 0;
    /** @param {number} value */
    const offset = (value) => ((((value - shift) % step) + step) % step).toFixed(2) + "px";
    const size = step.toFixed(2) + "px";
    const position = offset(x) + " " + offset(y);
    const css = this.stage.style;
    if (this.gridPainted?.size !== size) css.backgroundSize = size + " " + size;
    if (this.gridPainted?.position !== position) css.backgroundPosition = position;
    /** @type {{size:string,position:string}} */
    this.gridPainted = { size, position };
  }
  /** 背景: the board's colour, then its grid (style, pitch) and snapping. */
  /** @param {HTMLElement} el */
  gridMenu(el) {
    el.classList.add("fc-background-panel");
    backgroundStrip(el, this.prefs.background || "", (value) => this.setPreference("background", value));
    optionStrip(el, {
      title: "网格", field: "grid", value: this.prefs.grid, tiles: true,
      options: [["dots", "点阵"], ["lines", "方格"], ["none", "无"]]
        .map(([value, label]) => ({ value, label, art: art.grid(value), text: label })),
      onChange: (value) => this.setPreference("grid", value),
    });
    optionStrip(el, {
      title: "格距", field: "gridSize", value: this.gridSize, tiles: true,
      options: [16, 20, 24, 32].map((value) => ({ value, label: value + " 像素", text: String(value), art: art.pitch(value) })),
      onChange: (value) => this.setPreference("gridSize", value),
    });
    optionStrip(el, {
      title: "吸附到网格", field: "snap", value: !!this.prefs.snap, tiles: true,
      options: /** @type {[boolean, string][]} */ ([[false, "关闭"], [true, "开启"]]).map(([value, label]) => ({ value, label, art: art.snap(value), text: label })),
      onChange: (value) => this.setPreference("snap", value),
    });
  }
  transform() {
    const { x, y, z } = this.camera;
    this.paintGrid();
    this.closeToolMenus();
    this.world.style.transform =
      "translate(" + x + "px," + y + "px) scale(" + z + ")";
    const percent = Math.round(z * 100) + "%";
    if (this.zoomValue.textContent !== percent) this.zoomValue.textContent = percent;
    if (!this.mapPanel.hidden) this.map.update();
    this.clearConnectionPreview();
    if (this.appliedZoom !== z) this.scheduleZoomStyles();
    this.positionContext();
    if (this.fitted) this.view.app.workspace?.requestSaveLayout?.();
  }
  /**
   * `--fc-zoom` is inherited by every card, so changing it restyles the whole board, and edges
   * are redrawn for the new zoom. A lone zoom step applies both at once; during a burst of steps
   * (wheel, pinch) they wait until the zoom settles.
   */
  scheduleZoomStyles() {
    const clock = this.dom.defaultView.performance;
    // Measured from the end of the last step, so a slow step does not end its own burst.
    const burst = clock.now() - (this.lastZoomAt ?? -Infinity) < 160;
    window.clearTimeout(this.zoomTimer);
    if (burst) {
      this.zoomTimer = window.setTimeout(() => this.applyZoomStyles(), 140);
      this.paintLiveZoom();
    } else this.applyZoomStyles();
    this.lastZoomAt = clock.now();
  }
  /**
   * Labels drawn at screen size (group titles, edge labels' grips, the edit badges) would jump
   * when the burst ends; they are few, so they take each zoom step themselves.
   */
  paintLiveZoom() {
    const z = this.camera.z;
    for (const el of this.world.querySelectorAll(LIVE_ZOOM)) /** @type {HTMLElement} */ (el).style.setProperty("--fc-zoom", String(z));
    this.liveZoomed = true;
  }
  applyZoomStyles() {
    window.clearTimeout(this.zoomTimer);
    this.zoomTimer = undefined;
    const z = this.camera.z;
    this.appliedZoom = z;
    this.world.style.setProperty("--fc-zoom", String(z));
    if (this.liveZoomed) {
      for (const el of this.world.querySelectorAll(LIVE_ZOOM)) /** @type {HTMLElement} */ (el).style.removeProperty("--fc-zoom");
      this.liveZoomed = false;
    }
    this.positionContext();
    // Zoom only nudges where ports line up, so the drawn edges stay right meanwhile; rerouting
    // waits until the zoom has rested for a moment.
    window.clearTimeout(this.zoomLinesTimer);
    this.zoomLinesTimer = window.setTimeout(() => {
      this.zoomLinesTimer = undefined;
      if (this.renderedZoom !== this.camera.z) this.lines();
    }, 120);
  }
  /** @param {PointerLike} e */
  point(e) {
    const r = this.stage.getBoundingClientRect(),
      c = this.camera;
    return {
      x: (e.clientX - r.left - c.x) / c.z,
      y: (e.clientY - r.top - c.y) / c.z,
    };
  }
  /** @param {(data:CanvasData)=>void|boolean} fn @param {{history?:boolean,base?:string}} [options] @param {string} [keep] */
  commit(fn, options = {}, keep) {
    const changed = this.session.doc.edit(fn, options);
    if (changed) {
      this.refresh(keep);
      this.view.scheduleSave();
    }
    return changed;
  }
  /** Existing-node edits must not materialize a missing list on a legacy canvas.
   * Insertions and free-end lines use commit directly.
   * @param {(data:CanvasWithNodes)=>void|boolean} fn
   * @param {{history?:boolean,base?:string}} [options]
   * @param {string} [keep]
   */
  commitNodes(fn, options, keep) {
    return this.commit(draft => hasNodeList(draft) ? fn(draft) : false, options, keep);
  }
  /** @param {string} id */
  columnTextMembers(id) {
    return (columnContents(this.nodes).get(id) || []).filter(n =>
      n.type === "text" && (n.folio?.kind === "table" || TEXT_FIT_KINDS.has(n.folio?.kind || "note")));
  }
  /** @param {string} id @param {Partial<CanvasNode>} fields @param {PatchOptions} [options] */
  patch(id, fields, options = {}) {
    const field = options.columnFont;
    const members = /** @type {Set<string> | undefined} */ (field && new Set(this.columnTextMembers(id).map(n => n.id)));
    const applied = this.commitNodes(
      (d) => {
        const before = this.nodes;
        const node = d.nodes.find((n) => n.id === id);
        if (!node) return;
        Object.assign(node, fields);
        if (members?.size && field && fields.folio) {
          for (const child of d.nodes) {
            if (!members.has(child.id) || child.folio?.[field] === fields.folio[field]) continue;
            child.folio = { ...child.folio, [field]: fields.folio[field] };
          }
        }
        const changed =
          options.history === false && !options.layout
            ? new Set([id])
            : layoutColumns(before, d.nodes, new Set([id]));
        fitGroups(before, d.nodes, changed, {
          quiet: options.history === false,
        });
      },
      options,
      id,
    );
    if (applied && members?.size && field !== "fontColor") this.growColumnText(id, members);
  }
  /** @param {Iterable<string>} ids @param {string|null} [edge] */
  select(ids, edge = null) {
    const next = new Set(ids);
    if (this.cropping && !(next.size === 1 && next.has(this.cropping.id))) this.finishCrop(true);
    if (edge !== this.activeEdge || next.size !== this.selected.size ||
      [...next].some((id) => !this.selected.has(id))) this.closeToolMenus();
    this.selected = next;
    this.stage.classList.toggle("has-multi-selection", next.size > 1);
    this.activeEdge = edge;
    for (const [id, item] of this.items) {
      item.el.classList.toggle("is-picked", this.selected.has(id));
      item.ctrl?.syncSelection?.();
      item.ctrl?.update?.(item.node, this.selected.has(id));
    }
    this.lines();
    this.renderContext();
  }
  /**
   * A first press on a card inside a container picks the container (to select or drag it whole);
   * once the container or one of its cards is selected, presses reach the cards inside.
   */
  /**
   * A press on a card. A card inside a container answers through its container: while neither is
   * selected, or while the container is, the press picks and drags the container, and only a click
   * that does not move (on a selected container) goes on to pick the card itself. Once a card of the
   * container is picked, presses on its cards pick and drag those cards.
   */
  /** @param {string} id @param {PointerEvent} e */
  pressCard(id, e) {
    const outer = this.outerPick(id, e);
    const wasPicked = this.selected.size === 1 && this.selected.has(outer);
    if (!this.selectClick(outer, e)) return false;
    this.move(outer, e, outer !== id && wasPicked ? { onClick: () => this.select([id]) } : {});
    return true;
  }
  /** @param {string} id @param {Partial<Pick<MouseEvent,"ctrlKey"|"shiftKey"|"altKey"|"metaKey">>} e */
  outerPick(id, e) {
    if (e.shiftKey || e.metaKey || e.ctrlKey || e.altKey || this.selected.has(id)) return id;
    for (const [columnId, members] of columnContents(this.nodes)) {
      if (!members.some((member) => member.id === id)) continue;
      // A card of this container already picked: the press is for its cards.
      return members.some((member) => this.selected.has(member.id)) ? id : columnId;
    }
    return id;
  }
  /** @param {string} id @param {PointerEvent} e */
  selectClick(id, e) {
    if (e.shiftKey || e.metaKey || e.ctrlKey) {
      const set = new Set(this.selected);
      if (set.has(id)) set.delete(id);
      else set.add(id);
      this.select(set);
    } else if (!this.selected.has(id)) this.select([id]);
    return this.selected.has(id);
  }
  /** @param {string} [keep] */
  refresh(keep) {
    const alive = new Set();
    for (const [index, n] of this.nodes.entries()) {
      alive.add(n.id);
      let item = this.items.get(n.id);
      if (!item) {
        const el = this.world.createDiv({ cls: "fc-frame" });
        el.dataset.id = n.id;
        const body = el.createDiv({ cls: "fc-card" });
        this.mountResizeHandles(el, n.id);
        item = { el, body, node: { ...n }, ctrl: null, key: null };
        this.items.set(n.id, item);
        el.addEventListener("pointerdown", (e) => {
          if (
            e.defaultPrevented ||
            isInput(e.target) ||
            /** @type {Element} */ (e.target).closest("[data-canvas-control]") ||
            e.button !== 0
          )
            return;
          if (this.space) return;
          if (this.pressCard(n.id, e)) e.stopPropagation();
        });
        el.addEventListener("contextmenu", (e) => {
          if (e.defaultPrevented || isInput(e.target)) return;
          e.preventDefault();
          if (!this.selected.has(n.id)) this.select([n.id]);
          this.rightMenu(e);
        });
      }
      const key = JSON.stringify(
        Object.fromEntries(
          Object.entries(n).filter(
            ([k]) => !["x", "y", "width", "height"].includes(k),
          ),
        ),
      );
      Object.assign(item.el.style, { left: n.x + "px", top: n.y + "px" });
      // The size goes through variables so measuring classes can override it (see .fc-frame in board.css).
      item.el.style.setProperty("--fc-frame-w", n.width + "px");
      item.el.style.setProperty("--fc-frame-h", n.height + "px");
      // DOM order within each layer follows file order, including undo and reorder.
      if (item.order !== index) {
        this.world.append(item.el);
        item.order = index;
      }
      item.el.classList.toggle("is-picked", this.selected.has(n.id));
      item.el.classList.toggle("fc-group", n.type === "group");
      // Layers: groups at the back, containers above them, cards on top (see .fc-frame in board.css).
      item.el.classList.toggle("fc-column-frame", n.type === "group" && n.folio?.kind === "column");
      item.el.classList.toggle("fc-mindmap-frame", n.folio?.kind === "mindmap");
      item.el.style.removeProperty("translate");
      for (const k of Object.keys(item.node))
        if (!(k in n)) delete item.node[k];
      Object.assign(item.node, n);
      if (item.key !== key && !(keep === n.id && item.key !== null)) {
        item.ctrl?.dispose?.();
        item.body.replaceChildren();
        // eslint-disable-next-line @typescript-eslint/no-this-alias -- the card context methods below need the board
        const board = this;
        /** @type {import("./types").CardContext} */
        const ctx = {
          app: this.view.app,
          file: this.session.file,
          patch: (fields, opts) => this.patch(n.id, fields, opts),
          previewColumnInk: color => {
            for (const child of this.columnTextMembers(n.id)) this.items.get(child.id)?.ctrl?.previewInk(color);
          },
          // Quiet edits (no undo step) can be folded into the next step, or taken back entirely.
          historyMark: () => ({ source: this.session.doc.source, depth: this.session.doc.undoStack.length }),
          restoreMark: (mark) => {
            const doc = this.session.doc;
            if (!mark || doc.undoStack.length !== mark.depth) return false;
            if (doc.source !== mark.source) {
              doc.load(mark.source);
              this.refresh();
              this.view.scheduleSave();
            }
            return true;
          },
          zoom: () => this.camera.z,
          renderTable,
          boardOwnsPointer: () => this.space || this.connecting || this.penMode,
          trackTopic: (...args) => this.track(...args),
          dropTopic: (...args) => this.dropTopic(...args),
          icon: toolIcon,
          move: (e) => board.pressCard(n.id, e),
          pressGoesOuter: () => board.outerPick(n.id, {}) !== n.id,
          select: () => {
            if (!board.selected.has(n.id)) board.select([n.id]);
          },
          isSelected: () => this.selected.has(n.id),
          get selected() {
            return board.selected.has(n.id);
          },
          markdown: (text, el, path) => this.view.markdown(text, el, path),
          nodes: () => this.nodes,
          patchNode: (id, fields) => this.patch(id, fields),
          grow: (height) => {
            const current = this.nodes.find((node) => node.id === n.id);
            if (current && height > current.height) this.patch(n.id, { height: Math.ceil(height) }, { history: false });
          },
          paragraphHint: (event) => {
            const p = event && this.point(event);
            const target = p ? noteAt(this.nodes, p.x, p.y, n.id) : null;
            this.paintMergeTarget(target);
            return target ? "merge" : "new";
          },
          dropParagraph: (event, block, rest) => this.dropParagraph(n.id, this.point(event), block, rest),
          removeIfBlank: () => {
            // Text a double click added to a container and left empty goes, along with its undo step.
            const transient = this.transientText?.id === n.id && this.transientText;
            if (transient) this.transientText = null;
            const doc = this.session.doc;
            const untouched = transient && doc.undoStack.length === transient.depth;
            if (!untouched && !this.prefs.dropEmptyText) return this.fitColumnText(n.id);
            const current = this.nodes.find((node) => node.id === n.id);
            if (!current || !isBlankText(current.text) || this.items.get(n.id)?.el.querySelector("[data-editing='true']"))
              return this.fitColumnText(n.id);
            if (untouched) {
              doc.history();
              doc.redoStack.length = 0;
              this.refresh();
              this.view.scheduleSave();
            } else this.commit((d) => this.deleteObjects(d, new Set([n.id])));
            this.selected.delete(n.id);
            this.select([...this.selected]);
          },
          reveal: (id) => {
            const target = this.nodes.find((node) => node.id === id);
            if (!target) return;
            this.select([id]);
            this.center(target.x + target.width / 2, target.y + target.height / 2);
          },
          onEdit: () => this.renderContext(),
          onToolsChange: () => this.renderContext(),
          startCrop: () => this.startCrop(n.id),
          keepDrawing: () => this.keepDrawing(n.id),
          replaceFile: () => this.replaceFile(n.id),
          viewImage: (image) => this.viewImage(n.id, image),
          toolAnchor: (label) => this.selected.size === 1 && this.selected.has(n.id)
            ? this.toolAnchor(label) : null,
        };
        try {
          item.ctrl = renderCard(item.body, item.node, ctx);
        } catch (error) {
          item.body.textContent = "暂以只读方式保留此卡片";
          console.error("Folio Canvas card", error);
        }
      }
      item.key = key;
      item.ctrl?.update?.(item.node, this.selected.has(n.id));
    }
    for (const [id, item] of this.items)
      if (!alive.has(id)) {
        item.ctrl?.dispose?.();
        item.el.remove();
        this.items.delete(id);
        this.selected.delete(id);
      }
    if (this.connectionStart && !this.connectionStart.free && !alive.has(this.connectionStart.id)) this.setConnectionMode(false);
    else if (this.connecting) this.clearConnectionPreview();
    this.stage.classList.toggle("has-multi-selection", this.selected.size > 1);
    this.lines();
    if (!this.mapPanel.hidden) this.map.update();
    this.renderContext();
    if (!this.searchPanel.hidden) this.updateSearch();
  }
  /** @param {CanvasNode[]} [nodes] @param {Set<string>|null} [moved] */
  lines(nodes = this.nodes, moved = null) {
    const edges = allEdges(this.data);
    this.renderedZoom = this.camera.z;
    // Reuse settled paths when selection changes; camera translation only moves the world.
    if (
      nodes !== this.routedNodes ||
      this.routedZoom !== this.camera.z ||
      this.routedData !== this.data ||
      this.routedDuringGesture !== this.gesture
    ) {
      /** @type {Parameters<typeof routeEdges>[3]} */
      const options = {
        zoom: this.camera.z,
        optimize: !this.gesture,
        topicRect: (node, topicId) => this.topicRect(node, topicId),
      };
      if (this.gesture && moved?.size && this.routes.size) {
        // While cards move, only their edges and their neighbours' edges change; the release
        // routes everything again.
        const near = new Set(moved);
        const ends = edges.map((e) => [endNode(e, "from"), endNode(e, "to")]);
        for (const [a, b] of ends) if (moved.has(a) || moved.has(b)) near.add(a).add(b);
        const touched = edges.filter((_, i) => near.has(ends[i][0]) || near.has(ends[i][1]));
        const routes = new Map(this.routes);
        for (const [id, route] of routeEdges(nodes, touched, this.routes, options)) routes.set(id, route);
        this.routes = routes;
        /** @type {string|null} */
        this.routedKey = null;
      } else {
        const key = this.gesture ? null : routingKey(nodes, edges, this.camera.z);
        if (!key || key !== this.routedKey) this.routes = routeEdges(nodes, edges, this.routes, options);
        this.routedKey = key;
      }
      /** @type {CanvasNode[]} */
      this.routedNodes = nodes;
      this.routedData = this.data;
      this.routedZoom = this.camera.z;
      this.routedDuringGesture = this.gesture;
    }
    this.paintEdges(edges);
    this.handles.replaceChildren();
    const e = this.activeEdge && edges.find((edge) => edge.id === this.activeEdge);
    const r = e && this.routes.get(e.id);
    if (r) this.drawEdgeHandles(e, r);
  }
  /**
   * Handles of the selected edge: both ends, the bend and (with a label) the label. Every drag shows
   * the line it will make while the pointer moves; the label slides along the line.
   */
  /** @param {CanvasEdge} e @param {Route} r */
  drawEdgeHandles(e, r) {
    const z = this.camera.z;
    const group = () => [...this.edgeLayer.children].find((g) => /** @type {SVGGElement} */ (g).dataset.edgeId === e.id);
    /** @param {CanvasEdge} edge @param {string} end @param {PointerEvent} at */
    const reshape = (edge, end, at) => {
      const p = this.point(at);
      if (end === "bend") {
        const dx = r.x2 - r.x1, dy = r.y2 - r.y1;
        const bend = (-(p.x - (r.x1 + r.x2) / 2) * dy + (p.y - (r.y1 + r.y2) / 2) * dx) / (Math.hypot(dx, dy) || 1);
        edge.folio = { ...edge.folio, manualBend: true, bend: Math.round(bend) };
        return;
      }
      const surface = this.dom.elementFromPoint(at.clientX, at.clientY);
      const target = this.connectionTarget(at, surface);
      edge.folio = { ...edge.folio };
      // Drop the end's old binding before writing the new one.
      for (const suffix of ["", "Topic", "T"]) delete edge.folio[end + suffix];
      delete edge[end + "Side"];
      if (target) {
        this.writeConnectionAnchor(edge, end, target);
      } else {
        edge[end + "Node"] = "";
        edge.folio[end] = { x: Math.round(p.x), y: Math.round(p.y) };
        delete edge.folio[end + "Float"];
      }
    };
    /** @param {CanvasEdge} edge */
    const preview = (edge) => {
      const nodes = [endNode(edge, "from"), endNode(edge, "to")]
        .map((id) => id ? this.items.get(id)?.node : undefined).filter(node => node !== undefined);
      const route = routeEdges(nodes, [edge], undefined, { zoom: z, topicRect: (n, t) => this.topicRect(n, t) }).get(edge.id);
      if (route) this.connectionPreview.setAttribute("d", route.d);
      return route;
    };
    const begin = () => {
      group()?.classList.add("is-reshaping");
      this.connectionPreview.classList.add("is-reshaping");
    };
    const end = () => {
      group()?.classList.remove("is-reshaping");
      this.connectionPreview.classList.remove("is-reshaping");
      this.connectionPreview.removeAttribute("d");
    };
    for (const [part, x, y] of /** @type {const} */ ([["from", r.x1, r.y1], ["to", r.x2, r.y2], ["bend", r.bendX ?? r.labelX, r.bendY ?? r.labelY]])) {
      const h = svg(this.dom, "circle", { cx: x, cy: y, r: 6 / z, class: "fc-port", "data-part": part });
      this.handles.append(h);
      h.addEventListener("pointerdown", (ev) => {
        if (ev.button !== 0 || this.space) return;
        ev.stopPropagation();
        begin();
        // The handle follows the pointer, but must not hide the card under it from the drop test.
        h.classList.add("fc-pass-through");
        this.track(
          ev,
          (move) => {
            const p = this.point(move);
            h.setAttribute("cx", String(p.x));
            h.setAttribute("cy", String(p.y));
            if (part !== "bend") this.showConnectionPin(this.connectionTarget(move, this.dom.elementFromPoint(move.clientX, move.clientY)));
            const draft = structuredClone(e);
            reshape(draft, part, move);
            preview(draft);
          },
          (up) => {
            end();
            if (Math.hypot(up.clientX - ev.clientX, up.clientY - ev.clientY) < 3) return;
            this.commit((d) => {
              const edge = allEdges(d).find((a) => a.id === e.id);
              if (!edge) return;
              reshape(edge, part, up);
              if (part === "bend") return;
              const novelFree = !edge.fromNode || !edge.toNode;
              if (novelFree && d.edges?.includes(edge)) {
                d.edges = d.edges.filter((x) => x !== edge);
                d.folio ??= {};
                (d.folio.lines ??= []).push(edge);
              }
              if (!novelFree && d.folio?.lines?.includes(edge)) {
                d.folio.lines = d.folio.lines.filter((x) => x !== edge);
                (d.edges ??= []).push(edge);
              }
            });
          },
          end,
        );
      });
    }
    const text = /** @type {SVGTextElement | null} */ (e.label && group()?.querySelector("text"));
    const box = text?.getBBox?.();
    if (!text || !box || !box.width) return;
    // The label: drag it along the line; a double-click edits it.
    const pad = 4 / z;
    const grab = svg(this.dom, "rect", {
      x: box.x - pad, y: box.y - pad, width: box.width + pad * 2, height: box.height + pad * 2,
      rx: 4 / z, class: "fc-label-grab",
    });
    // Under the end and bend handles, so the bend stays reachable where it sits on the label.
    this.handles.prepend(grab);
    grab.addEventListener("dblclick", (ev) => {
      ev.stopPropagation();
      ev.preventDefault();
      this.showPopover(ev, "编辑标签", (el) => this.edgeLabelMenu(el, e));
    });
    grab.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0 || this.space) return;
      ev.stopPropagation();
      /** @type {number|null} */
      let t = null;
      this.track(
        ev,
        (move) => {
          const hit = alongPath(r.samples || [], this.point(move));
          if (!hit) return;
          t = clamp(hit.t, 0.04, 0.96);
          text.setAttribute("x", String(hit.point.x));
          text.setAttribute("y", String(hit.point.y));
          grab.setAttribute("x", String(hit.point.x - box.width / 2 - pad));
          grab.setAttribute("y", String(hit.point.y - box.height / 2 - pad));
        },
        () => {
          if (t === null) return;
          const labelT = Math.round(t * 1000) / 1000;
          this.commit((d) => {
            const edge = allEdges(d).find((a) => a.id === e.id);
            if (edge) edge.folio = { ...edge.folio, labelT };
          });
        },
      );
    });
  }
  /** Draws each edge in its own group, rebuilding only the groups whose look has changed. */
  /** @param {CanvasEdge[]} edges */
  paintEdges(edges) {
    /** @type {Map<string,{look:string,g:SVGGElement}>} */
    const cache = (/** @type {Board & BoardCaches} */ (this).edgeDom ??= new Map());
    const seen = new Set();
    /** @type {SVGGElement|null} */
    let previous = null;
    for (const e of edges) {
      const r = this.routes.get(e.id);
      if (!r) continue;
      const colors = e.folio?.palette === "light" ? inks : classic;
      const color = colors[Number(e.color) - 1] || e.color || "#595959";
      const ends = [["from", "none"], ["to", "arrow"]].filter(([side, fallback]) => (e[side + "End"] ?? fallback) === "arrow")
        .map(([side]) => {
          const isTo = side === "to";
          const tip = isTo ? r.samples?.at(-1) : r.samples?.[0],
            prior = isTo ? r.samples?.at(-2) : r.samples?.[1];
          const a = tip && prior
            ? (Math.atan2(tip.y - prior.y, tip.x - prior.x) * 180) / Math.PI
            : ({ left: 0, right: 180, top: 90, bottom: -90 }[/** @type {import("./types").Side} */ (r[/** @type {"fromSide"|"toSide"} */ (side + "Side")])] ?? 0);
          return [isTo ? r.x2 : r.x1, isTo ? r.y2 : r.y1, a];
        });
      const width = e.folio?.width || 2;
      // Arrowheads are drawn with the line's own width, at a screen size that follows the width
      // (the zoom is undone in CSS, so zooming does not redraw them).
      const head = 6 + width * 2.2;
      const look = [r.d, color, width, e.folio?.dash ? 1 : 0, JSON.stringify(ends), e.label || "", r.labelX, r.labelY].join("|");
      let entry = cache.get(e.id);
      if (!entry || entry.look !== look) {
        const g = svg(this.dom, "g", { "data-edge-id": e.id });
        g.append(
          svg(this.dom, "path", {
            d: r.d, fill: "none", stroke: color, "stroke-width": width,
            "stroke-dasharray": e.folio?.dash ? "6 4" : "none", "vector-effect": "non-scaling-stroke",
          }),
          svg(this.dom, "path", {
            d: r.d, class: "fc-hit", fill: "none", stroke: "transparent", "stroke-width": 14,
            "vector-effect": "non-scaling-stroke",
          }),
        );
        for (const [x, y, a] of ends)
          g.append(svg(this.dom, "path", {
            d: `M ${-head} ${-head * 0.52} L 0 0 L ${-head} ${head * 0.52}`,
            style: `transform: translate(${x}px, ${y}px) rotate(${a}deg) scale(calc(1 / var(--fc-zoom, 1)))`,
            stroke: color, "stroke-width": width, fill: "none", "stroke-linecap": "round", "stroke-linejoin": "round",
            "vector-effect": "non-scaling-stroke", "pointer-events": "none", class: "fc-edge-head",
          }));
        if (e.label) {
          const t = svg(this.dom, "text", {
            x: r.labelX, y: r.labelY, class: "fc-edge-label", "text-anchor": "middle", "dominant-baseline": "central",
          });
          t.textContent = e.label;
          g.append(t);
        }
        if (entry) entry.g.replaceWith(g);
        entry = { look, g };
        cache.set(e.id, entry);
      }
      seen.add(e.id);
      // Keep file order, which is also the paint order.
      /** @type {ChildNode|null} */
      const next = previous ? previous.nextSibling : this.edgeLayer.firstChild;
      if (entry.g !== next) this.edgeLayer.insertBefore(entry.g, next);
      previous = entry.g;
    }
    for (const [id, entry] of cache) if (!seen.has(id)) {
      entry.g.remove();
      cache.delete(id);
    }
    for (const node of /** @type {SVGElement[]} */ ([...this.edgeLayer.childNodes])) if (!node.dataset?.edgeId || !seen.has(node.dataset.edgeId)) node.remove();
  }
  /** One listener per event type for every edge: the edge is looked up when the event comes. */
  bindEdgeEvents() {
    /** @param {MouseEvent} ev */
    const edgeOf = (ev) => {
      const id = /** @type {Element} */ (ev.target).closest?.(".fc-hit") && /** @type {SVGElement} */ (/** @type {Element} */ (ev.target).closest("[data-edge-id]"))?.dataset.edgeId;
      return id ? allEdges(this.data).find((edge) => edge.id === id) : null;
    };
    this.edgeLayer.addEventListener("contextmenu", (ev) => {
      const e = edgeOf(ev);
      if (!e) return;
      ev.preventDefault();
      this.select([], e.id);
      this.rightMenu(ev);
    });
    this.edgeLayer.addEventListener("dblclick", (ev) => {
      const e = edgeOf(ev);
      if (!e) return;
      ev.stopPropagation();
      ev.preventDefault();
      this.select([], e.id);
      this.showPopover(ev, "编辑标签", el => this.edgeLabelMenu(el, e));
    });
    this.edgeLayer.addEventListener("pointerdown", (ev) => {
      const e = edgeOf(ev);
      if (!e || ev.button !== 0 || this.space) return;
      ev.stopPropagation();
      this.select([], e.id);
      this.stage.focus();
    });
  }
  /** @param {PointerEvent} e @param {TrackPointer} move @param {TrackPointer} finish @param {()=>void} [cancel] */
  track(e, move, finish, cancel) {
    this.endGesture?.();
    this.closeToolMenus();
    const controller = new this.dom.defaultView.AbortController();
    this.gesture = true;
    this.positionContext();
    const clear = () => {
      controller.abort();
      this.gesture = false;
      this.clearConnectionPreview();
      this.columnDropMark.hidden = true;
      /** @type {(() => void) | null} */
      this.endGesture = null;
    };
    this.endGesture = () => {
      clear();
      cancel?.();
      this.refresh();
    };
    const opts = { signal: controller.signal, capture: true };
    this.dom.addEventListener(
      "pointermove",
      (p) => {
        if (p.pointerId === e.pointerId) move(p);
      },
      opts,
    );
    this.dom.addEventListener(
      "pointerup",
      (p) => {
        if (p.pointerId === e.pointerId) {
          clear();
          finish(p);
          this.positionContext();
        }
      },
      opts,
    );
    this.dom.addEventListener("pointercancel", () => this.endGesture?.(), opts);
  }
  /** @param {string} id @param {PointerEvent} e @param {{onClick?:()=>void}} [options] */
  move(id, e, { onClick } = {}) {
    if (e.button !== 0 || this.space) return;
    this.stage.focus({ preventScroll: true });
    const ids = this.expanded(this.selected),
      start = this.point(e);
    const dragContainer = this.nodes.some(n => ids.has(n.id) && n.type === "group");
    /** @param {PointerEvent} event */
    const dropAt = (event) => {
      const p = this.point(event);
      return dragContainer ? undefined : columnDropTarget(this.nodes, ids, p.x, p.y);
    };
    const bounds = extent(this.nodes.filter(n => ids.has(n.id)));
    // A lone text card dropped on a note becomes the note's last paragraph.
    const single = ids.size === 1 ? this.nodes.find(n => ids.has(n.id)) : null;
    const mergeable = single && single.type === "text" && TEXT_FIT_KINDS.has(single.folio?.kind || "note");
    /** @param {PointerEvent} event */
    const mergeAt = (event) => {
      if (!mergeable || event.altKey) return null;
      const p = this.point(event);
      const target = noteAt(this.nodes, p.x, p.y, single.id);
      return target && !columnDropTarget(this.nodes, ids, p.x, p.y) ? target : null;
    };
    /** @param {PointerLike} p */
    const delta = (p) => {
      const q = this.point(p);
      const v = { x: Math.round(q.x - start.x), y: Math.round(q.y - start.y) };
      // With snapping, the moved block's top-left corner lands on the grid.
      if (this.prefs.snap && bounds) {
        v.x = this.snap(bounds.x + v.x) - bounds.x;
        v.y = this.snap(bounds.y + v.y) - bounds.y;
      }
      return v;
    };
    // ⌥ drag leaves the originals in place and drops a copy.
    const copying = e.altKey && !!bounds;
    /** @type {HTMLElement[]|null} */
    let ghosts = null;
    const clearGhosts = () => {
      for (const ghost of ghosts || []) ghost.remove();
      ghosts = null;
      this.stage.classList.remove("is-copying");
    };
    if (copying) this.track(e, (p) => {
      const v = delta(p);
      if (!ghosts) {
        this.stage.classList.add("is-copying");
        ghosts = [...ids].map(k => this.items.get(k)?.el).filter(el => el !== undefined).map(el => {
          const ghost = /** @type {HTMLElement} */ (el.cloneNode(true));
          ghost.classList.add("fc-copy-ghost");
          ghost.removeAttribute("data-id");
          ghost.setAttribute("aria-hidden", "true");
          el.after(ghost);
          return ghost;
        });
      }
      for (const ghost of ghosts) ghost.style.translate = v.x + "px " + v.y + "px";
    }, (p) => {
      clearGhosts();
      const v = delta(p);
      if (Math.hypot(e.clientX - p.clientX, e.clientY - p.clientY) < 3 || (!v.x && !v.y)) return;
      this.insertFragment(this.session.doc.fragment(ids), {
        x: bounds.x + bounds.w / 2 + v.x, y: bounds.y + bounds.h / 2 + v.y,
      });
      this.stage.focus({ preventScroll: true });
    }, clearGhosts);
    if (copying) return;
    this.track(
      e,
      (p) => {
        const v = delta(p);
        for (const k of ids) {
          const item = this.items.get(k);
          if (item) item.el.style.translate = v.x + "px " + v.y + "px";
        }
        const merge = mergeAt(p);
        this.paintMergeTarget(merge);
        const drop = merge ? null : dropAt(p);
        const column = drop && this.items.get(drop.id)?.node;
        this.columnDropMark.hidden = !column;
        if (column) Object.assign(this.columnDropMark.style, {
          left: column.x + 8 + "px", top: drop.y + "px", width: Math.max(8, column.width - 16) + "px",
        });
        this.lines(
          this.nodes.map((n) =>
            ids.has(n.id) ? { ...n, x: n.x + v.x, y: n.y + v.y } : n,
          ),
          ids,
        );
      },
      (p) => {
        for (const k of ids) {
          const item = this.items.get(k);
          if (item) item.el.style.removeProperty("translate");
        }
        this.paintMergeTarget(null);
        const v = delta(p);
        if (Math.hypot(e.clientX - p.clientX, e.clientY - p.clientY) < 3) {
          this.lines();
          return onClick?.();
        }
        if (!v.x && !v.y) return this.lines();
        const merge = mergeAt(p);
        if (merge && single) return this.mergeIntoNote(single.id, merge.id);
        this.commitNodes((d) => {
          for (const n of d.nodes)
            if (ids.has(n.id)) {
              n.x += v.x;
              n.y += v.y;
            }
          fitGroups(
            this.nodes,
            d.nodes,
            layoutColumns(this.nodes, d.nodes, ids, { drop: dropAt(p) ?? undefined }),
            { movedIds: ids },
          );
        });
      },
    );
  }
  /** @param {CanvasNode|null} target */
  paintMergeTarget(target) {
    for (const [id, item] of this.items) item.el.classList.toggle("fc-merge-target", id === target?.id);
  }
  /** Appends a text card to a note as a new paragraph and removes the card, as one undo step. */
  /** @param {string} sourceId @param {string} targetId */
  mergeIntoNote(sourceId, targetId) {
    const source = this.nodes.find(n => n.id === sourceId);
    if (!source) return;
    this.commitNodes((d) => {
      const target = d.nodes.find(n => n.id === targetId);
      if (!target) return;
      target.text = mergeNoteText(target.text, source.text);
      // Lines between the two cards are dropped; other lines to the merged card now end at the note.
      /** @param {CanvasEdge} edge */
      const between = (edge) => [edge.fromNode, edge.toNode].every(id => id === sourceId || id === targetId) &&
        (edge.fromNode === sourceId || edge.toNode === sourceId);
      if (d.edges) d.edges = d.edges.filter(edge => !between(edge));
      if (d.folio?.lines) d.folio.lines = d.folio.lines.filter(edge => !between(edge));
      for (const edge of [...(d.edges || []), ...(d.folio?.lines || [])]) {
        if (edge.fromNode === sourceId) edge.fromNode = targetId;
        if (edge.toNode === sourceId) edge.toNode = targetId;
      }
      d.nodes = d.nodes.filter(n => n.id !== sourceId);
      fitGroups(this.nodes, d.nodes, layoutColumns(this.nodes, d.nodes, new Set([sourceId])));
    });
    this.select([targetId]);
    this.growToText(targetId);
  }
  /**
   * A paragraph dragged out of a card: into the note under the point, or else a new card of the
   * source's kind there. The source keeps the rest of its text (and goes if nothing is left).
   */
  /** @param {string} sourceId @param {Point} p @param {string} block @param {string} rest */
  dropParagraph(sourceId, p, block, rest) {
    this.paintMergeTarget(null);
    const source = this.nodes.find(n => n.id === sourceId);
    if (!source) return;
    const target = noteAt(this.nodes, p.x, p.y, sourceId);
    /** @type {FolioNodeData} */
    const folio = {};
    if (source.folio?.kind) folio.kind = source.folio.kind;
    if (source.folio?.markdown === true) folio.markdown = true;
    /** @type {CanvasNode | null} */
    const created = target ? null : {
      id: uid(), type: "text", text: block,
      x: this.snap(Math.round(p.x - 16)), y: this.snap(Math.round(p.y - 16)),
      width: source.width, height: 60,
      ...(source.color !== undefined && { color: source.color }),
      ...(Object.keys(folio).length && { folio }),
    };
    const landed = created?.id ?? target?.id;
    if (!landed) return;
    const emptied = isBlankText(rest);
    this.commitNodes((d) => {
      const s = d.nodes.find(n => n.id === sourceId);
      if (!s) return false;
      if (target) {
        const t = d.nodes.find(n => n.id === target.id);
        if (!t) return false;
        t.text = mergeNoteText(t.text, block);
      } else if (created) d.nodes.push(created);
      if (emptied) this.deleteObjects(d, new Set([sourceId]));
      else {
        s.text = rest;
        fitGroups(this.nodes, d.nodes, new Set([sourceId, landed]));
      }
    });
    this.select([landed]);
    this.growToText(landed);
  }
  // Let Markdown render first. Grow overflowing cards together, retaining intentional extra space.
  /** @param {string} columnId @param {Set<string>} members */
  growColumnText(columnId, members) {
    const column = this.items.get(columnId)?.ctrl;
    this.dom.defaultView.setTimeout(() => {
      if (!column || column !== this.items.get(columnId)?.ctrl) return;
      /** @type {Map<string, number>} */
      const heights = new Map();
      for (const node of this.columnTextMembers(columnId)) {
        if (!members.has(node.id)) continue;
        const height = this.items.get(node.id)?.ctrl?.columnGrowth();
        if (height !== undefined && height > node.height) heights.set(node.id, height);
      }
      if (!heights.size) return;
      this.commitNodes(d => {
        for (const node of d.nodes) {
          const height = heights.get(node.id);
          if (height !== undefined) node.height = height;
        }
        const changed = layoutColumns(this.nodes, d.nodes, new Set(heights.keys()));
        fitGroups(this.nodes, d.nodes, changed, { quiet: true });
      }, { history: false }, columnId);
    }, 0);
  }
  /**
   * Text in a container is as tall as its lines: the container's gaps space its cards, so no blank
   * stays under the text. Quiet, so undoing the edit takes the card back to before it.
   */
  /** @param {string} id */
  fitColumnText(id) {
    this.dom.defaultView.setTimeout(() => {
      const item = this.items.get(id);
      const node = item?.node;
      if (!node || node.type !== "text" || !TEXT_FIT_KINDS.has(node.folio?.kind || "note")) return;
      if (![...columnContents(this.nodes).values()].some((members) => members.some((m) => m.id === id))) return;
      const body = item.el.querySelector(".folio-card-body");
      if (!body || item.el.querySelector("[data-editing='true'], textarea, .folio-live-editor")) return;
      item.el.classList.add("fc-measure-flat");
      const height = Math.max(30, Math.ceil(body.scrollHeight) + 2);
      item.el.classList.remove("fc-measure-flat");
      if (height !== node.height) this.patch(id, { height }, { history: false, layout: true });
    }, 0);
  }
  /** Grow a text card with its edit, without an undo step of its own. */
  /** @param {string} id */
  growToText(id) {
    const item = this.items.get(id);
    const node = item?.node;
    if (!node || node.type !== "text" || !TEXT_FIT_KINDS.has(node.folio?.kind || "note")) return false;
    const body = item.el.querySelector(".folio-card-body");
    if (!body || !body.getClientRects().length) return false;
    const frame = item.el;
    frame.classList.add("fc-measure-flat");
    const height = Math.ceil(body.scrollHeight) + 2;
    frame.classList.remove("fc-measure-flat");
    if (height <= node.height) return false;
    this.patch(id, { height }, { history: false });
    return true;
  }
  /** @param {HTMLElement} parent @param {string} [id] */
  mountResizeHandles(parent, id) {
    for (const [side, label] of [
      ["se", "右下角"], ["s", "下边"], ["sw", "左下角"], ["w", "左边"],
      ["nw", "左上角"], ["n", "上边"], ["ne", "右上角"], ["e", "右边"],
    ]) {
      const handle = parent.createDiv({ cls: "fc-resize" });
      handle.dataset.side = side;
      handle.setAttribute("aria-label", "调整" + label + "大小");
      handle.addEventListener("pointerdown", (e) => {
        if (e.button !== 0 || this.space || this.penMode || this.connecting) return;
        e.stopPropagation();
        e.preventDefault();
        this.resize(id, side, e);
      });
      handle.addEventListener("dblclick", (e) => {
        e.stopPropagation();
        e.preventDefault();
        if (id) this.fitToContent(id, side);
      });
    }
  }
  /**
   * A mind map branch dropped outside its own map: onto a topic of another map it joins that
   * topic; onto open canvas it becomes a map of its own there. One undo step either way.
   */
  /** @param {string} sourceId @param {string} topicId @param {PointerLike} pointer @param {HTMLElement|null} targetEl */
  dropTopic(sourceId, topicId, pointer, targetEl) {
    const source = this.nodes.find(n => n.id === sourceId);
    const mm = source && readMindmap(source.folio);
    const taken = mm && extractTopic(mm, topicId);
    if (!taken) return false;
    const targetFrame = /** @type {HTMLElement} */ (targetEl?.closest(".fc-frame"));
    const target = targetFrame && targetFrame.dataset.id !== sourceId && this.nodes.find(n => n.id === targetFrame.dataset.id);
    const targetMap = target && readMindmap(target.folio);
    /** @param {CanvasWithNodes} draft @param {CanvasNode} node @param {MindmapData} before @param {MindmapData} after */
    const update = (draft, node, before, after) => {
      const current = draft.nodes.find(n => n.id === node.id);
      if (!current) return false;
      Object.assign(current, mindmapPatch(node, before, after));
      return true;
    };
    if (targetMap) {
      const destination = targetEl?.dataset.topicId;
      if (!destination) return false;
      const grafted = graftTopic(targetMap, destination, taken.topic, taken.extras);
      if (!grafted) return false;
      const moved = this.commitNodes((d) => {
        if (!update(d, source, mm, taken.mm) || !update(d, target, targetMap, grafted)) return false;
        fitGroups(this.nodes, d.nodes, new Set([source.id, target.id]));
      });
      if (!moved) return false;
      this.select([target.id]);
      return true;
    }
    if (targetEl) return false;
    const hit = this.dom.elementFromPoint(pointer.clientX, pointer.clientY);
    if (!hit || !this.stage.contains(hit) || hit.closest(".fc-frame") || this.isCanvasTool(hit)) return false;
    const fields = mindmapFromTopic(taken.topic, mm, taken.extras);
    const p = this.point(pointer);
    const id = uid();
    // The new central topic sits where the branch was dropped.
    const node = {
      id, ...fields, x: Math.round(p.x - fields.folio.ox), y: Math.round(p.y - fields.folio.oy),
      ...(source.color !== undefined && { color: source.color }),
    };
    const split = this.commitNodes((d) => {
      if (!update(d, source, mm, taken.mm)) return false;
      d.nodes.push(node);
      fitGroups(this.nodes, d.nodes, new Set([source.id, id]));
    });
    if (!split) return false;
    this.select([id]);
    return true;
  }
  /**
   * Fit a text card to its text: a side handle fits the width to the longest line (then the
   * height to the wrapped text), top or bottom fits the height, a corner does both. The edge
   * opposite the handle stays put.
   */
  /**
   * A double click on a card's edge fits the card to its content, keeping the opposite edge in
   * place: text to its lines, a mind map to its topics, a table to its cells, a picture to its
   * proportions, a group to its members; other cards to what their content measures.
   */
  /** @param {string} id @param {string} side */
  fitToContent(id, side) {
    const node = this.items.get(id)?.node;
    if (!node) return false;
    if (node.type === "text" && TEXT_FIT_KINDS.has(node.folio?.kind || "note")) return this.fitToText(id, side);
    if (node.type === "group") {
      if (node.folio?.kind === "column") return false; // its height already follows its content
      const members = new Set(groupMembers(this.nodes, id));
      const r = extent(this.nodes.filter((n) => members.has(n.id)));
      if (!r) return false;
      return this.applyFit(node, { x: r.x - 24, y: r.y - 24, width: r.w + 48, height: r.h + 48 });
    }
    const own = this.items.get(id)?.ctrl?.fitFields?.(side);
    if (own) return this.applyFit(node, own, side);
    return this.applyFit(node, this.measureContent(id, side), side);
  }
  /** Fits each selected card (or `ids`) to its content, as one undo step. */
  /** @param {string[]} [ids] */
  fitSelectedToContent(ids = [...this.selected]) {
    const targets = ids.filter((id) => this.items.has(id));
    if (!targets.length) return false;
    const depth = this.session.doc.undoStack.length;
    for (const id of targets) this.fitToContent(id, "se");
    // Several cards fitted undo together: keep only the step taken before the first.
    const stack = this.session.doc.undoStack;
    if (stack.length > depth + 1) stack.splice(depth + 1);
    return true;
  }
  /** The size a card's content takes when its box does not constrain it. */
  /** @param {string} id @param {string} side */
  measureContent(id, side) {
    const item = this.items.get(id);
    if (!item || !item.el.querySelector(".folio-card-body")) return null;
    const { el: frame, node } = item;
    // Let the card take the size its content asks for (percentage heights inside then follow the
    // content too), and read that.
    const saved = { width: frame.style.width, height: frame.style.height };
    try {
      let width = node.width;
      frame.classList.add("fc-measure-auto");
      if (/[ew]/.test(side)) {
        frame.classList.add("fc-measure-wide");
        width = Math.max(60, Math.min(1600, Math.ceil(frame.offsetWidth)));
        frame.classList.remove("fc-measure-wide");
      }
      frame.style.width = width + "px";
      const height = Math.max(30, Math.min(2400, Math.ceil(frame.offsetHeight)));
      return { width, height };
    } finally {
      frame.classList.remove("fc-measure-auto", "fc-measure-wide");
      Object.assign(frame.style, saved);
    }
  }
  /** Patch a fitted size, keeping the edge opposite `side` where it was. */
  /** @param {CanvasNode} node @param {(Partial<CanvasNode> & Pick<Rect,"width"|"height">) | null} fields @param {string} [side] */
  applyFit(node, fields, side = "se") {
    if (!fields) return false;
    const next = { ...fields };
    if (next.x === undefined) next.x = side.includes("w") ? node.x + node.width - next.width : node.x;
    if (next.y === undefined) next.y = side.includes("n") ? node.y + node.height - next.height : node.y;
    next.width = Math.round(next.width);
    next.height = Math.round(next.height);
    if (Object.entries(next).every(([key, value]) => key === "folio" ? JSON.stringify(value) === JSON.stringify(node.folio) : node[key] === value)) return false;
    this.patch(node.id, next);
    return true;
  }
  /** @param {string} id @param {string} side */
  fitToText(id, side) {
    const item = this.items.get(id);
    const node = item?.node;
    if (!node || node.type !== "text" || !TEXT_FIT_KINDS.has(node.folio?.kind || "note")) return false;
    const frame = item.el;
    const body = frame.querySelector(".folio-card-body");
    if (!body || frame.querySelector("textarea")) return false;
    const saved = { width: frame.style.width, height: frame.style.height };
    let width = node.width;
    try {
      frame.classList.add("fc-measure-flat");
      if (/[ew]/.test(side)) {
        frame.classList.add("fc-measure-wide");
        width = Math.max(60, Math.min(640, Math.ceil(frame.offsetWidth) + 2));
        frame.classList.remove("fc-measure-wide");
      }
      frame.style.width = width + "px";
      const height = Math.max(30, Math.ceil(body.scrollHeight) + 2);
      const fields = {
        width, height,
        x: side.includes("w") ? node.x + node.width - width : node.x,
        y: side.includes("n") ? node.y + node.height - height : node.y,
      };
      if (/** @type {(keyof Rect)[]} */ (["x", "y", "width", "height"]).every(key => fields[key] === node[key])) return false;
      frame.classList.remove("fc-measure-flat", "fc-measure-wide");
      Object.assign(frame.style, saved);
      this.patch(id, fields);
      return true;
    } finally {
      frame.classList.remove("fc-measure-flat", "fc-measure-wide");
      if (frame.isConnected) Object.assign(frame.style, saved);
    }
  }
  positionResizeFrame() {
    const bounds = this.selected.size > 1 && extent(this.selectionRoots());
    this.resizeFrame.hidden = !bounds || this.gesture || this.penMode || this.connecting;
    if (bounds) this.paintBounds(this.resizeFrame, { x: bounds.x, y: bounds.y, width: bounds.w, height: bounds.h });
    this.positionConnectDots();
    this.positionColumnTab();
  }
  /** The container picked on its own, if that is the selection. */
  pickedColumn() {
    if (this.selected.size !== 1) return null;
    return this.nodes.find((n) => this.selected.has(n.id) && n.type === "group" && n.folio?.kind === "column") || null;
  }
  /** The add-text tab under a picked container's bottom edge; gone while it moves or is edited. */
  positionColumnTab() {
    if (!this.columnTab) return;
    const column = this.pickedColumn();
    const el = column && this.items.get(column.id)?.el;
    const busy = !column || this.gesture || this.penMode || this.connecting || this.placement ||
      el?.querySelector("[data-editing='true'], .folio-live-editor, textarea, input");
    this.columnTab.hidden = !!busy;
    if (busy) return;
    Object.assign(this.columnTab.style, { left: column.x + column.width / 2 + "px", top: column.y + column.height + "px" });
  }
  /** Four dots just outside a lone selected card: drag one out to draw a connection from that side. */
  /**
   * The connection point of the 边框连线点 setting: with it on, a point shows on a card's edge while
   * the pointer is in the band just outside that edge, and pressing there starts a line. The border
   * itself and the corners stay for resizing.
   */
  mountConnectDots() {
    const layer = this.world.createDiv({ cls: "fc-connect-dots" });
    layer.hidden = true;
    const dot = layer.createDiv({ cls: "fc-connect-dot" });
    /** @type {Connection | null} */
    this.hoverPort = null;
    this.bind(this.stage, "pointermove", (e) => this.showHoverPort(this.hoverPortAt(e)));
    this.bind(this.stage, "pointerleave", () => this.showHoverPort(null));
    this.bind(this.stage, "pointerdown", (e) => {
      if (e.button !== 0) return;
      const port = this.hoverPortAt(e, true);
      if (!port) return;
      e.preventDefault();
      e.stopPropagation();
      this.showHoverPort(null);
      this.setConnectionMode(true, port);
      this.connectionPress = { id: e.pointerId, x: e.clientX, y: e.clientY };
      this.stage.focus({ preventScroll: true });
      this.updateConnection(e);
    }, { capture: true });
    return { layer, dot };
  }
  /** The card edge whose outer band the pointer is in, as a connection start; or null. */
  /** @param {PointerEvent} e @param {boolean} [pressing] @returns {PinnedConnection | null} */
  hoverPortAt(e, pressing = false) {
    if (!this.prefs.connectHover || (!pressing && e.buttons) || this.gesture || this.penMode || this.connecting || this.placement ||
      this.space || this.viewer || this.stage.classList.contains("is-cropping")) return null;
    const target = e.target;
    if (target !== this.connectDot && (this.isCanvasTool(target) ||
      /** @type {Element} */ (target)?.closest?.(".fc-frame,.fc-resize,.fc-tool-popover,.fc-viewer,.fc-crop,.fc-handles"))) return null;
    const p = this.point(e), z = this.camera.z;
    const inner = 6 / z, outer = 24 / z, corner = 14 / z;
    let best = null;
    for (let i = this.nodes.length - 1; i >= 0; i--) {
      const n = this.nodes[i];
      if (n.folio?.kind === "mindmap" || !(n.width > 0 && n.height > 0) || this.items.get(n.id)?.ctrl?.isEditing?.()) continue;
      if (p.x < n.x - outer || p.x > n.x + n.width + outer || p.y < n.y - outer || p.y > n.y + n.height + outer) continue;
      const dx = Math.max(n.x - p.x, 0, p.x - n.x - n.width);
      const dy = Math.max(n.y - p.y, 0, p.y - n.y - n.height);
      if (!dx && !dy) {
        if (n.type === "group") continue;
        return null;
      }
      if (dx && dy) continue;
      const distance = dx || dy;
      const along = dx ? p.y - n.y : p.x - n.x;
      const span = dx ? n.height : n.width;
      if (distance < inner || distance > outer || along < corner || along > span - corner) continue;
      if (n.type === "group" ? !best : !best || best.node.type === "group" || distance < best.distance)
        best = { node: n, distance };
    }
    if (!best) return null;
    const n = best.node;
    const pin = nearestPort(n, p);
    const span = pin.side === "top" || pin.side === "bottom" ? n.width : n.height;
    // Near the middle of the edge, the point settles on the middle.
    const t = Math.abs(pin.t - 0.5) * span * z < 12 ? 0.5 : pin.t;
    const anchor = {
      top: { x: n.x + n.width * t, y: n.y }, bottom: { x: n.x + n.width * t, y: n.y + n.height },
      left: { x: n.x, y: n.y + n.height * t }, right: { x: n.x + n.width, y: n.y + n.height * t },
    }[pin.side];
    return { id: n.id, side: pin.side, t, anchor };
  }
  /** @param {PinnedConnection|null} port */
  showHoverPort(port) {
    this.hoverPort = port;
    this.connectDots.hidden = !port;
    this.stage.classList.toggle("is-connect-hover", !!port);
    if (port) Object.assign(this.connectDot.style, { left: port.anchor.x + "px", top: port.anchor.y + "px" });
  }
  positionConnectDots() {
    if (this.hoverPort && (this.gesture || this.penMode || this.connecting || this.placement)) this.showHoverPort(null);
  }
  /** @param {HTMLElement} el @param {Rect} options */
  paintBounds(el, { x, y, width, height }) {
    Object.assign(el.style, { left: x + "px", top: y + "px", width: width + "px", height: height + "px" });
  }
  /** @param {string | undefined} id @param {string} side @param {PointerEvent} e */
  resize(id, side, e) {
    const single = id ? this.items.get(id)?.node : null;
    if (id && !single) return;
    const roots = single ? [single] : this.selectionRoots();
    const bounds = extent(roots);
    if (!bounds?.w || !bounds?.h) return;
    const start = this.point(e);
    const ids = id ? new Set([id]) : this.expanded(this.selected);
    const resized = this.nodes.filter(n => ids.has(n.id));
    const minimumX = Math.max(...resized.map(n => Math.min(45, n.width) / Math.max(1, n.width)));
    const minimumY = Math.max(...resized.map(n => Math.min(30, n.height) / Math.max(1, n.height)));
    // Dragging a plain text card by a corner scales its type with it, like a picture.
    const scaled = id && side.length === 2 && resized[0]?.type === "text" && resized[0].folio?.kind === "text" ? resized[0] : null;
    const scaledCard = /** @type {HTMLElement|null} */ (scaled && this.items.get(scaled.id)?.el.querySelector(".folio-card"));
    const size = scaled?.folio?.fontSize;
    const baseFont = typeof size === "number" && Number.isFinite(size) ? size
      : (scaledCard && Number.parseFloat(this.dom.defaultView.getComputedStyle(scaledCard).fontSize)) || 16;
    /** @param {number} factor */
    const fontFor = (factor) => Math.max(8, Math.min(144, Math.round(baseFont * factor)));
    // Images (and cards set to keep proportions) always scale evenly; Shift does it for any card.
    const keepRatio = resized.some(locksRatio) || !!scaled;
    const horizontal = side.includes("w") ? -1 : side.includes("e") ? 1 : 0;
    const vertical = side.includes("n") ? -1 : side.includes("s") ? 1 : 0;
    /** @param {PointerEvent} p */
    const geometry = (p) => {
      const q = this.point(p);
      if (this.prefs.snap) {
        // The dragged edges land on the grid.
        const edgeX = horizontal > 0 ? bounds.x + bounds.w : bounds.x;
        const edgeY = vertical > 0 ? bounds.y + bounds.h : bounds.y;
        if (horizontal) q.x = this.snap(edgeX + q.x - start.x) - edgeX + start.x;
        if (vertical) q.y = this.snap(edgeY + q.y - start.y) - edgeY + start.y;
      }
      let sx = 1 + horizontal * (q.x - start.x) / bounds.w;
      let sy = 1 + vertical * (q.y - start.y) / bounds.h;
      if (p.shiftKey || keepRatio) {
        const ratio = Math.abs(sx - 1) >= Math.abs(sy - 1) ? sx : sy;
        sx = sy = Math.max(minimumX, minimumY, ratio);
      } else {
        sx = Math.max(minimumX, sx);
        sy = Math.max(minimumY, sy);
      }
      const x = bounds.x + bounds.w * (1 - sx) * (1 - horizontal) / 2;
      const y = bounds.y + bounds.h * (1 - sy) * (1 - vertical) / 2;
      return new Map(resized.map(n => [n.id, {
        x: Math.round(x + (n.x - bounds.x) * sx), y: Math.round(y + (n.y - bounds.y) * sy),
        width: Math.round(n.width * sx), height: Math.round(n.height * sy),
        ...(n.folio?.kind === "mindmap" && { folio: {
          ...n.folio, ox: typeof n.folio.ox === "number" && Number.isFinite(n.folio.ox) ? Math.round(n.folio.ox * sx) : n.folio.ox,
          oy: typeof n.folio.oy === "number" && Number.isFinite(n.folio.oy) ? Math.round(n.folio.oy * sy) : n.folio.oy,
        } }),
        ...(n === scaled && fontFor(sx) !== baseFont && { folio: { ...n.folio, fontSize: fontFor(sx) } }),
      }]));
    };
    this.track(e, (p) => {
      const changes = geometry(p);
      const font = scaled && changes.get(scaled.id)?.folio?.fontSize;
      if (font && scaledCard) scaledCard.style.setProperty("--folio-card-font-size", font + "px");
      for (const [id, size] of changes) {
        const frame = this.items.get(id)?.el;
        if (frame) this.paintBounds(frame, size);
      }
      this.lines(this.nodes.map(node => changes.has(node.id) ? { ...node, ...changes.get(node.id) } : node), new Set(changes.keys()));
    }, (p) => {
      if (p.clientX === e.clientX && p.clientY === e.clientY) return this.refresh();
      const changes = geometry(p);
      if (id) {
        const change = changes.get(id);
        if (change) this.patch(id, change);
      } else this.commitNodes(draft => {
        for (const n of draft.nodes) if (changes.has(n.id)) Object.assign(n, changes.get(n.id));
        const ids = new Set(changes.keys());
        fitGroups(this.nodes, draft.nodes, layoutColumns(this.nodes, draft.nodes, ids, { resizeColumns: true }), { movedIds: ids });
      });
      this.refresh();
    });
  }
  /** @param {PointerEvent} e */
  background(e) {
    if (e.defaultPrevented || isInput(e.target)) return;
    if (this.isCanvasTool(e.target)) return;
    if (![0, 1].includes(e.button)) return;
    if (
      !this.space &&
      e.button !== 1 &&
      /** @type {Element} */ (e.target).closest(".fc-frame,.fc-edges")
    )
      return;
    e.preventDefault();
    this.stage.focus();
    const x = e.clientX,
      y = e.clientY,
      c = { ...this.camera };
    // Dragging the blank board draws a selection box, or pans when the settings say so (then
    // Shift draws the box, and Cmd/Ctrl with it adds to the selection).
    const pans = this.prefs.blankDrag === "pan";
    if (!this.space && e.button === 0 && (!pans || e.shiftKey)) {
      const additive = pans ? e.metaKey || e.ctrlKey : e.shiftKey || e.metaKey || e.ctrlKey;
      const origin = this.point(e),
        initial = additive ? new Set(this.selected) : new Set();
      const marquee = this.world.createDiv({ cls: "fc-marquee" });
      // While the box is drawn, the cards it will pick light up (groups only when wholly inside).
      /** @type {Set<string>} */
      const lit = new Set();
      /** @param {import("./types").Box} r */
      const light = (r) => {
        const right = r.x + r.w, bottom = r.y + r.h;
        /** @type {Set<string>} */
        const next = new Set();
        if (r.w > 0 || r.h > 0) for (const n of this.nodes) {
          const hit = n.type === "group"
            ? n.x >= r.x && n.y >= r.y && n.x + n.width <= right && n.y + n.height <= bottom
            : n.x < right && n.y < bottom && n.x + n.width > r.x && n.y + n.height > r.y;
          if (hit) next.add(n.id);
        }
        for (const id of lit) if (!next.has(id)) this.items.get(id)?.el.classList.remove("fc-marquee-hit");
        for (const id of next) if (!lit.has(id)) this.items.get(id)?.el.classList.add("fc-marquee-hit");
        lit.clear();
        for (const id of next) lit.add(id);
      };
      const unlight = () => {
        for (const id of lit) this.items.get(id)?.el.classList.remove("fc-marquee-hit");
        lit.clear();
      };
      /** @param {PointerLike} p */
      const rect = (p) => {
        const q = this.point(p);
        return {
          x: Math.min(q.x, origin.x),
          y: Math.min(q.y, origin.y),
          w: Math.abs(q.x - origin.x),
          h: Math.abs(q.y - origin.y),
        };
      };
      this.track(
        e,
        (p) => {
          const r = rect(p);
          Object.assign(marquee.style, {
            left: r.x + "px",
            top: r.y + "px",
            width: r.w + "px",
            height: r.h + "px",
          });
          light(r);
        },
        (up) => {
          const r = rect(up);
          marquee.remove();
          unlight();
          if (Math.hypot(up.clientX - x, up.clientY - y) >= 3) {
            const right = r.x + r.w, bottom = r.y + r.h;
            /** @type {(node:Rect)=>boolean} */
            const intersects = n => n.x < right && n.y < bottom && n.x + n.width > r.x && n.y + n.height > r.y;
            for (const n of this.nodes) {
              const matches = n.type === "group"
                ? n.x >= r.x && n.y >= r.y && n.x + n.width <= right && n.y + n.height <= bottom
                : intersects(n);
              if (!matches) continue;
              if (n.folio?.kind === "mindmap") {
                const item = this.items.get(n.id);
                if (!item) continue;
                const all = [...(item.ctrl?.visibleTopics?.() ?? [])];
                const topics = all.filter(id => {
                  const rect = this.topicRect(n, id);
                  return rect && intersects(rect);
                });
                if (!topics.length) continue;
                // Some of a map's topics (not all of them): those topics are picked inside it.
                if (topics.length < all.length || topics.length === 1) item.marqueeTopic = topics;
              }
              initial.add(n.id);
            }
          }
          this.select(initial);
          for (const item of this.items.values()) {
            if (item.marqueeTopic && initial.size === 1 && initial.has(item.node.id))
              item.ctrl?.focusMarqueeTopic?.(item.marqueeTopic);
            delete item.marqueeTopic;
          }
        },
      );
      const cancel = this.endGesture;
      this.endGesture = () => {
        marquee.remove();
        unlight();
        cancel?.();
      };
      return;
    }
    this.track(
      e,
      (p) => {
        this.camera.x = c.x + p.clientX - x;
        this.camera.y = c.y + p.clientY - y;
        this.transform();
      },
      () => {},
    );
  }
  /** @param {Iterable<string>} ids */
  expanded(ids) {
    const out = new Set(ids);
    for (const id of ids) {
      const n = this.nodes.find((n) => n.id === id);
      if (n?.type === "group")
        for (const m of groupMembers(this.nodes, id)) out.add(m);
    }
    return out;
  }
  /** @param {string | CardSeed} kind @returns {CardFields} */
  cardFields(kind) {
    if (typeof kind === "object") return { width: 250, height: 140, ...kind };
    if (kind === "kanban") return { width: 880, height: 380, type: "text", text: newKanbanText(), folio: { kind } };
    if (kind === "calendar") return { width: 640, height: 520, ...newCalendarFields() };
    /** @type {CardSeed} */
    let fields;
    if (kind === "table") fields = tableFromGrid([["列一", "列二"], ["", ""]]);
    else if (kind === "mindmap") fields = newMindmapFields();
    else if (kind === "swatch") fields = newSwatchFields();
    else if (kind === "group" || kind === "column") {
      fields = {
        type: "group",
        label: kind === "group" ? "群组" : "容器",
        ...(kind === "column" ? { folio: { kind: "column" } } : {}),
      };
    } else {
      fields = { type: "text", text: kind === "checklist" ? "- [ ] " : "", folio: this.textVC(isTextKind(kind) ? kind : "note") };
    }
    return { width: kind === "mindmap" ? 360 : 250, height: 140, ...fields };
  }
  /** A new text card's `folio`: its kind, plus the default font size when the settings change it. */
  /** @param {import("./types").CardKind} kind */
  textVC(kind) {
    const size = Number(this.prefs.fontSize);
    return size >= 8 && size <= 144 && size !== 16 ? { kind, fontSize: size } : { kind };
  }
  /** @param {string} kind @param {string} label @param {HTMLButtonElement} anchor @param {boolean} [drag] */
  startPlacement(kind, label, anchor, drag = false) {
    const same = this.placement?.kind === kind;
    this.stopPlacement();
    if (same && !drag) return;
    if (this.connecting) this.setConnectionMode(false);
    if (this.penMode) this.setPenMode(false);
    /** @type {{kind:string, anchor:HTMLButtonElement, fields:CardFields} | null} */
    this.placement = { kind, anchor, fields: this.cardFields(kind) };
    this.paintPlacePreview(kind, label);
    anchor?.setAttribute("aria-pressed", "true");
    this.stage.classList.add("is-placing");
    this.status.textContent = label + " · 点击放置，Esc 取消";
    if (!drag) this.stage.focus({ preventScroll: true });
  }
  /** The placement ghost: a sketch of the card type with its name, so the drop target is clear. */
  /** @param {string|Partial<CanvasNode>} kind @param {string} label */
  paintPlacePreview(kind, label) {
    const el = this.placePreview;
    el.replaceChildren();
    const type = typeof kind === "string" ? kind : kind?.folio?.kind || kind?.type || "card";
    el.dataset.kind = type;
    const sample = el.createDiv({ cls: "fc-place-sample" });
    if (type === "table") for (let i = 0; i < 6; i++) sample.createDiv({ cls: "fc-place-cell" });
    else if (type === "mindmap") {
      const art = svg(this.dom, "svg", { viewBox: "0 0 120 60", preserveAspectRatio: "xMidYMid meet", fill: "none", stroke: "currentColor" });
      art.append(
        svg(this.dom, "path", { d: "M 46 30 C 60 30 58 14 72 14 M 46 30 C 60 30 58 46 72 46", "stroke-width": 1.6 }),
        svg(this.dom, "rect", { x: 14, y: 22, width: 32, height: 16, rx: 6, fill: "currentColor", "fill-opacity": 0.18, "stroke-width": 1.4 }),
        svg(this.dom, "rect", { x: 72, y: 7, width: 30, height: 14, rx: 4, "stroke-width": 1.2 }),
        svg(this.dom, "rect", { x: 72, y: 39, width: 30, height: 14, rx: 4, "stroke-width": 1.2 }));
      sample.append(art);
    } else if (type === "swatch") sample.createDiv({ cls: "fc-place-chip" });
    else if (type === "kanban") for (const count of [3, 2, 1]) {
      const column = sample.createDiv({ cls: "fc-place-kb-col" });
      for (let i = 0; i < count; i++) column.createDiv({ cls: "fc-place-kb-item" });
    }
    else if (type === "calendar") {
      sample.createDiv({ cls: "fc-place-cal-head" });
      const grid = sample.createDiv({ cls: "fc-place-cal-grid" });
      for (let i = 0; i < 35; i++) grid.createDiv({ cls: i === 17 ? "fc-place-cal-day is-today" : "fc-place-cal-day" });
    }
    else if (type === "checklist") for (const width of [70, 84, 56]) {
      const row = sample.createDiv({ cls: "fc-place-task" });
      row.createDiv({ cls: "fc-place-box" });
      row.createDiv({ cls: "fc-place-line" }).style.width = width + "%";
    }
    else if (["note", "text", "sticky", "callout"].includes(type)) for (const width of [72, 88, 54]) {
      sample.createDiv({ cls: "fc-place-line" }).style.width = width + "%";
    }
    const tag = el.createDiv({ cls: "fc-place-label" });
    toolIcon(tag, cardIcons[type]);
    tag.createSpan({ text: label || "卡片" });
  }
  stopPlacement() {
    if (!this.placement) return;
    this.placement.anchor?.setAttribute("aria-pressed", "false");
    this.placement = null;
    this.stage.classList.remove("is-placing");
    this.status.textContent = "";
    this.placePreview.hidden = true;
  }
  /** @param {MouseEvent} e */
  previewPlacement(e) {
    const fields = this.placement?.fields;
    if (!fields || this.isCanvasTool(e.target)) {
      this.placePreview.hidden = true;
      return;
    }
    const p = this.point(e);
    this.paintBounds(this.placePreview, {
      ...fields, x: p.x - fields.width / 2, y: p.y - fields.height / 2,
    });
    this.placePreview.hidden = false;
  }
  /**
   * The slot of a container's content stream under the pointer, when it rests on the container's
   * own free space (below its title and body, beside or between its cards), else null.
   */
  /**
   * The free space of the selected container under the pointer: a gap between its cards, the space
   * above the first (its body, while it has none), or below the last. Only a container picked on its
   * own offers it, so a container passed over, or a card of it being worked on, shows nothing.
   */
  /**
   * The gap of the picked container under the pointer: between two of its cards, or above the first
   * (its body, while it has none). Near a card's top or bottom edge counts too, since the gaps are
   * narrow; the end below the last card is the tab's. A container not picked offers nothing.
   */
  /** @param {MouseEvent} e @param {{end?:boolean}} [options] */
  columnSlot(e, { end = false } = {}) {
    if (e.buttons || this.connecting || this.connectionClick || this.penMode || this.placement || this.space) return null;
    const column = this.pickedColumn();
    if (!column) return null;
    const target = /** @type {HTMLElement} */ (e.target);
    if (!target?.closest || target.closest(".folio-group-title, .folio-column-description.has-description, .fc-resize, [data-editing='true'], [data-canvas-control], input, textarea")) return null;
    const members = columnContents(this.nodes).get(column.id) || [];
    const frame = /** @type {HTMLElement} */ (target.closest(".fc-frame"));
    const member = frame && members.find((n) => n.id === frame.dataset.id);
    if (frame ? frame.dataset.id !== column.id && !member : target !== this.stage && target !== this.world) return null;
    const p = this.point(e);
    if (p.x < column.x || p.x > column.x + column.width || p.y < column.y + columnHeader(column) - 4 || p.y > column.y + column.height) return null;
    if (member && p.y > member.y + 8 && p.y < member.y + member.height - 8) return null;
    const slot = columnSlotAt(this.nodes, column, p.y);
    if (!end && slot.index >= members.length && members.length) return null;
    return { column, ...slot };
  }
  hideColumnHint() {
    this.columnHint.hidden = this.columnPlus.hidden = true;
    this.columnPlusSlot = null;
  }
  /** @param {PointerEvent} e */
  paintColumnHint(e) {
    // Over the + (or the icon inside it) the line stays as it is.
    if (this.columnPlus.contains(/** @type {Node | null} */ (e.target))) return;
    const slot = this.columnSlot(e);
    // Drawn at canvas scale, the line goes when too far out to read.
    if (!slot || this.camera.z < 0.35) return this.hideColumnHint();
    const width = Math.max(8, slot.column.width - 24);
    Object.assign(this.columnHint.style, { left: slot.column.x + 12 + "px", top: slot.y + "px", width: width + "px" });
    Object.assign(this.columnPlus.style, { left: slot.column.x + slot.column.width / 2 + "px", top: slot.y + "px" });
    this.columnPlus.setAttribute("aria-label", slot.body ? "添加正文" : "在此处添加文字");
    this.columnPlusSlot = slot;
    this.columnHint.hidden = this.columnPlus.hidden = false;
  }
  /** A double click on a container's free space writes its body, or adds text at that slot. */
  /** @param {MouseEvent} e */
  columnDoubleClick(e) {
    const slot = this.columnSlot(e, { end: true });
    if (!slot) return false;
    e.preventDefault();
    e.stopPropagation();
    this.hideColumnHint();
    if (slot.body) {
      this.select([slot.column.id]);
      this.items.get(slot.column.id)?.ctrl?.editBody?.();
    } else this.insertColumnText(slot.column.id, slot.index);
    return true;
  }
  /** A borderless text card at `index` of a container's cards, being edited; left empty, it goes again. */
  /** @param {string} columnId @param {number} index */
  insertColumnText(columnId, index) {
    const column = this.nodes.find((n) => n.id === columnId);
    if (!column) return null;
    const id = uid();
    const card = {
      id, ...this.cardFields("text"),
      x: column.x + 12, y: column.y + column.height, width: Math.max(40, column.width - 24), height: 34,
    };
    this.commitNodes((d) => {
      const before = this.nodes;
      d.nodes.push(card);
      fitGroups(before, d.nodes, layoutColumns(before, d.nodes, new Set([id]), { drop: { id: columnId, index } }));
    });
    this.transientText = { id, depth: this.session.doc.undoStack.length };
    this.select([id]);
    this.items.get(id)?.ctrl?.edit?.();
    return id;
  }
  /** @param {string | CardSeed} kind @param {Point} [p] @param {CardFields} [fields] */
  add(kind, p, fields = this.cardFields(kind)) {
    const port = this.viewport();
    p ??= { x: port.x + port.width / 2, y: port.y + port.height / 2 };
    return this.insertCard({ id: uid(), ...fields, x: 0, y: 0 }, true, p);
  }
  /** @param {CanvasNode} n @param {boolean} [select] @param {Point} [center] */
  insertCard(n, select = true, center) {
    const { id } = n;
    if (n.folio?.kind === "table") Object.assign(n, measureTable(this.world, n));
    if (center) {
      n.x = this.snap(Math.round(center.x - n.width / 2));
      n.y = this.snap(Math.round(center.y - n.height / 2));
    }
    this.commit((d) => {
      (d.nodes ??= []).push(n);
      fitGroups(this.nodes, d.nodes, new Set([id]));
    });
    if (select) this.select([id]);
    this.stage.focus();
    return id;
  }
  group() {
    const members = this.nodes.filter((n) => this.selected.has(n.id)),
      r = extent(members);
    if (!r) return this.add("group");
    const id = uid();
    this.commitNodes((d) => {
      d.nodes.unshift({
        id,
        type: "group",
        label: "群组",
        x: r.x - 24,
        y: r.y - 24,
        width: r.w + 48,
        height: r.h + 48,
      });
    });
    this.select([id]);
  }
  /** @param {CanvasNode} node @param {string} topicId */
  topicRect(node, topicId) {
    const rect = this.items.get(node.id)?.ctrl?.topicRect?.(topicId);
    return rect ? { ...rect, x: node.x + rect.x, y: node.y + rect.y } : null;
  }
  /** @param {string} id @param {Connection} from @param {Connection} to @returns {EditableEdge} */
  connectionEdge(id, from, to) {
    /** @type {EditableEdge} */
    const edge = { id, fromNode: "", toNode: "", folio: {} };
    for (const [name, anchor] of /** @type {[string,Connection][]} */ ([["from", from], ["to", to]])) {
      if (anchor?.free) edge.folio[name] = { x: Math.round(anchor.point.x), y: Math.round(anchor.point.y) };
      else if (anchor) this.writeConnectionAnchor(edge, name, anchor);
    }
    return edge;
  }
  /** @param {CanvasEdge} edge @param {string} name @param {CardConnection} anchor */
  writeConnectionAnchor(edge, name, anchor) {
    edge.folio ??= {};
    edge[name + "Node"] = anchor.id;
    if (anchor.side) {
      edge[name + "Side"] = anchor.side;
      edge.folio[name + "T"] = Math.round((anchor.t ?? 0.5) * 1000) / 1000;
      edge.folio.autoRoute = false;
      delete edge.folio[name + "Float"];
    } else edge.folio[name + "Float"] = true;
    if (anchor.topic) edge.folio[name + "Topic"] = anchor.topic;
  }
  /** @param {Connection} from @param {Connection} to */
  makeEdge(from, to) {
    const duplicate = this.duplicateEdge(from, to);
    if (duplicate) {
      new Notice("这两张卡片已经这样连接了");
      return this.select([], duplicate.id);
    }
    const edge = this.connectionEdge(uid(), from, to);
    if (isEdgeRoute(this.prefs.edgeRoute)) edge.folio.route = this.prefs.edgeRoute;
    this.commit((d) => {
      // A line with a free end is stored with the other free lines in `folio.lines`, not in `edges`.
      if (from.free || to.free) ((d.folio ??= {}).lines ??= []).push(edge);
      else (d.edges ??= []).push(edge);
    });
    this.select([], edge.id);
  }
  /** An existing edge joining the same two ends (same cards, topics and sides), either way round. */
  /** @param {Connection} from @param {Connection} to */
  duplicateEdge(from, to) {
    if (from.free || to.free) return null;
    /** @param {CanvasEdge} edge @param {"from" | "to"} name */
    const end = (edge, name) => {
      return {
        id: edge[/** @type {"fromNode" | "toNode"} */ (name + "Node")],
        topic: edge.folio?.[/** @type {"fromTopic" | "toTopic"} */ (name + "Topic")] ?? undefined,
        side: edge[/** @type {"fromSide" | "toSide"} */ (name + "Side")] ?? undefined,
      };
    };
    /** @param {Partial<CardConnection>} a @param {Partial<CardConnection>} b */
    const same = (a, b) => a.id === b.id && (a.topic || undefined) === (b.topic || undefined) &&
      (a.side || undefined) === (b.side || undefined);
    return allEdges(this.data).find((edge) => {
      const a = end(edge, "from"), b = end(edge, "to");
      return (same(a, from) && same(b, to)) || (same(a, to) && same(b, from));
    }) || null;
  }
  connectSelection() {
    const [from, to] = [...this.selected].map((id) => ({ id }));
    if (to) this.makeEdge(from, to);
    else if (from) this.setConnectionMode(true, from);
    this.stage.focus({ preventScroll: true });
  }
  /** @param {boolean} active @param {Connection|null} [start] */
  setConnectionMode(active, start = null) {
    this.connecting = active;
    this.connectionStart = start;
    this.connectionPress = null;
    this.clearConnectionPreview();
    if (active) this.closeToolMenus();
    this.stage.classList.toggle("is-connecting", active);
    this.status.textContent = active ? (start ? "选择终点卡片" : "选择起点卡片") : "";
    this.connectButton.setAttribute("aria-pressed", String(active));
    this.positionContext();
  }
  /** @param {EventTarget | null} target */
  isCanvasTool(target) {
    return Boolean(/** @type {Element | null} */ (target)?.closest(".fc-tools,.fc-view-controls,.fc-context-tools,.fc-pen-dock"));
  }
  mountPenDock() {
    const dock = this.stage.createDiv({ cls: "fc-pen-dock" });
    dock.hidden = true;
    dock.setAttribute("role", "toolbar");
    dock.setAttribute("aria-label", "画笔工具");
    /** @type {[string,HTMLButtonElement][]} */
    const tools = [];
    for (const [mode, label, icon] of [["pen", "钢笔", "pen"], ["highlight", "荧光笔", "highlighter"], ["erase", "橡皮", "eraser"]]) {
      const button = this.addTool(dock, {
        label, icon, compact: true, run: () => {
          this.pen.mode = mode;
          this.stage.dataset.pen = mode;
          for (const [name, el] of tools) el.setAttribute("aria-pressed", String(name === mode));
        },
      });
      button.setAttribute("aria-pressed", String(mode === this.pen.mode));
      tools.push([mode, button]);
    }
    dock.createDiv({ cls: "fc-pen-sep" });
    optionStrip(dock, {
      field: "penWidth", value: this.pen.width, compact: true,
      options: [2, 4, 8, 16].map((size) => ({ value: size, label: "笔宽 " + size + " px", art: art.dot(size) })),
      onChange: (size) => { this.pen.width = size; },
    }).setAttribute("aria-label", "笔宽");
    dock.createDiv({ cls: "fc-pen-sep" });
    // The ink shows as a dot of its own colour; the palette opens beside the dock.
    const ink = this.addTool(dock, {
      label: "笔迹颜色", icon: "palette", compact: true, popup: true,
      run: (anchor) => this.showPopover(anchor, "笔迹颜色", (el) => surfaceColors(el, "笔迹颜色",
        this.pen.color, (color) => {
          this.pen.color = color;
          paintInk();
        }, { empty: "主题墨色" })),
    });
    ink.classList.add("fc-pen-ink");
    ink.replaceChildren();
    const dot = ink.createSpan({ cls: "fc-pen-ink-dot" });
    const paintInk = () => {
      const color = this.pen.color || "";
      dot.style.background = /^[1-6]$/.test(color) ? `rgb(var(--canvas-color-${color}))` : color || "var(--text-normal)";
    };
    paintInk();
    dock.createDiv({ cls: "fc-pen-sep" });
    this.addTool(dock, { label: "完成绘制", icon: "check", compact: true, run: () => this.setPenMode(false) })
      .classList.add("fc-pen-done");
    return dock;
  }
  /** The pen's options stand beside the creation toolbar, level with the pen button. */
  positionPenDock() {
    const dock = this.penDock;
    if (!dock || dock.hidden) return;
    const side = this.toolbar.dataset.side || "right";
    const across = side === "top" || side === "bottom";
    dock.dataset.axis = across ? "row" : "column";
    const stage = this.stage.getBoundingClientRect();
    const rail = this.toolbar.getBoundingClientRect();
    const pen = this.penButton.getBoundingClientRect();
    const gap = 8, pad = 8;
    for (const key of ["left", "right", "top", "bottom"]) dock.style.removeProperty(key);
    if (across) {
      const center = pen.left + pen.width / 2 - stage.left;
      dock.style.left = clamp(center - dock.offsetWidth / 2, pad, stage.width - dock.offsetWidth - pad) + "px";
      if (side === "top") dock.style.top = rail.bottom - stage.top + gap + "px";
      else dock.style.top = rail.top - stage.top - gap - dock.offsetHeight + "px";
    } else {
      const middle = pen.top + pen.height / 2 - stage.top;
      dock.style.top = clamp(middle - dock.offsetHeight / 2, pad, stage.height - dock.offsetHeight - pad) + "px";
      if (side === "left") dock.style.left = rail.right - stage.left + gap + "px";
      else dock.style.left = rail.left - stage.left - gap - dock.offsetWidth + "px";
    }
  }
  /** @param {boolean} active */
  setPenMode(active) {
    this.endGesture?.();
    this.closeToolMenus();
    this.penMode = active;
    // Strokes of one pen session that start near each other form one drawing card.
    /** @type {string | null} */
    this.penSketch = null;
    if (this.penTarget) this.items.get(this.penTarget)?.el.classList.remove("is-pen-target");
    /** @type {string | null} */
    this.penTarget = null;
    this.penButton.setAttribute("aria-pressed", String(active));
    this.penDock.hidden = !active;
    this.positionPenDock();
    if (active) {
      this.finishEditors();
      this.select([]);
      this.stage.dataset.pen = this.pen.mode;
      this.status.textContent = "拖动绘制 · Esc 退出";
    } else {
      delete this.stage.dataset.pen;
      this.status.textContent = "";
    }
    this.stage.focus({ preventScroll: true });
    this.positionContext();
  }
  /** Pen mode drawing into one drawing card ("继续画"), even when it was resized. */
  /** @param {string} id */
  keepDrawing(id) {
    const node = this.nodes.find((n) => n.id === id);
    if (node?.folio?.kind !== "drawing") return false;
    this.setPenMode(true);
    // Keep drawing means the pen, not the highlighter or eraser.
    if (this.pen.mode !== "pen") /** @type {HTMLButtonElement} */ (this.penDock.querySelector('[aria-label="钢笔"]'))?.click();
    this.penTarget = id;
    this.penSketch = id;
    this.items.get(id)?.el.classList.add("is-pen-target");
    this.status.textContent = "继续画在这张笔迹卡上 · Esc 退出";
    return true;
  }
  /** @param {PointerEvent} e */
  drawPointerDown(e) {
    if (!this.penMode || this.space || e.button !== 0 || this.isCanvasTool(e.target)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    this.stage.focus({ preventScroll: true });
    if (this.pen.mode === "erase") {
      this.eraseDrawings(e);
      return;
    }
    const highlight = this.pen.mode === "highlight";
    /** @type {import("./types").PenStroke} */
    const stroke = {
      points: [], width: this.pen.width * (highlight ? 3 : 1),
      color: this.pen.color || (highlight ? "#e6aa25" : "currentColor"), highlight,
    };
    const path = svg(this.dom, "path", { class: "fc-pen-live" });
    /** @type {TrackPointer} */
    const sample = event => {
      const p = this.point(event);
      const last = stroke.points.at(-1);
      if (!last || Math.hypot(p.x - last.x, p.y - last.y) * this.camera.z >= 1)
        stroke.points.push({ ...p, pressure: event.pointerType === "pen" ? Math.round(event.pressure * 100) / 100 : 0 });
    };
    /** @param {PointerEvent} event */
    const paint = (event) => {
      const points = event.getCoalescedEvents?.();
      for (const point of points?.length ? points : [event]) sample(point);
      setStroke(path, stroke);
    };
    this.track(e, paint, (up) => {
      sample(up);
      path.remove();
      // "继续画": every pen stroke goes into the chosen drawing, wherever it starts.
      const target = !highlight && this.penTarget && this.nodes.find(node => node.id === this.penTarget);
      const sketch = /** @type {CanvasNode | undefined} */ (target || (!highlight && this.penSketch && this.nodes.find(node => node.id === this.penSketch)));
      const grown = sketch?.folio?.kind === "drawing" && stroke.points.length &&
        (target || nearDrawing(sketch, stroke.points[0], JOIN_DISTANCE))
        ? appendStroke(sketch, stroke, { scaled: Boolean(target) }) : null;
      if (grown && sketch) {
        this.commitNodes((d) => {
          const node = d.nodes.find(item => item.id === sketch.id);
          if (!node) return false;
          Object.assign(node, grown);
          fitGroups(this.nodes, d.nodes, new Set([node.id]));
        });
        return;
      }
      const id = this.insertCard({ id: uid(), ...newDrawing(stroke) }, false);
      if (!highlight) this.penSketch = id;
    });
    paint(e);
    this.connectionLayer.append(path);
    const cancel = this.endGesture;
    this.endGesture = () => { path.remove(); cancel?.(); };
  }
  /** @param {PointerEvent} e */
  eraseDrawings(e) {
    const drawings = this.nodes.filter(node => node.folio?.kind === "drawing");
    /** @type {Map<string, Set<number>>} */
    const marked = new Map();
    let previous = this.point(e);
    /** @type {TrackPointer} */
    const mark = event => {
      const end = this.point(event);
      const steps = Math.max(1, Math.ceil(Math.hypot(end.x - previous.x, end.y - previous.y) * this.camera.z / 6));
      for (let i = 1; i <= steps; i++) {
        const point = { x: previous.x + (end.x - previous.x) * i / steps, y: previous.y + (end.y - previous.y) * i / steps };
        for (const node of drawings) {
          const matches = strokesAt(node, point, 7 / this.camera.z);
          if (!matches.length) continue;
          let indices = marked.get(node.id);
          if (!indices) {
            indices = new Set();
            marked.set(node.id, indices);
          }
          for (const index of matches) indices.add(index);
          this.items.get(node.id)?.el.classList.add("is-erasing-stroke");
        }
      }
      previous = end;
    };
    const clear = () => {
      for (const id of marked.keys()) this.items.get(id)?.el.classList.remove("is-erasing-stroke");
    };
    this.track(e, mark, (up) => {
      mark(up);
      clear();
      if (!marked.size) return;
      this.commitNodes((draft) => {
        /** @type {Set<string>} */
        const removed = new Set();
        for (const node of draft.nodes) {
          const indexes = marked.get(node.id);
          if (!indexes || !Array.isArray(node.folio?.strokes)) continue;
          const strokes = node.folio.strokes.filter((_, index) => !indexes.has(index));
          if (!strokes.length) removed.add(node.id);
          else {
            node.folio.strokes = strokes;
            node.text = drawingText(strokes, Number(node.folio.vw) || node.width, Number(node.folio.vh) || node.height);
          }
        }
        this.deleteObjects(draft, removed);
      });
    });
    mark(e);
    const cancel = this.endGesture;
    this.endGesture = () => { clear(); cancel?.(); };
  }
  clearConnectionPreview() {
    this.connectionPin.removeAttribute("r");
    this.connectionPreview.removeAttribute("d");
  }
  /** @param {PointerEvent} e @param {Element|null} [surface] @returns {CardConnection | null} */
  connectionTarget(e, surface = e.target instanceof this.dom.defaultView.Element ? e.target : null) {
    if (this.isCanvasTool(surface)) return null;
    const p = this.point(e);
    const threshold = 12 / this.camera.z;
    const hitId = surface?.closest(".fc-frame")?.getAttribute("data-id");
    const hit = hitId ? this.items.get(hitId) : undefined;
    const hitTopic = surface?.closest("[data-topic-id]")?.getAttribute("data-topic-id") ?? undefined;
    // A foreground edge remains hittable from the outside, including over its parent group.
    /** @param {CanvasNode} node @param {string|undefined} topic @param {Rect|null} rect */
    const near = (node, topic, rect) => {
      if (!rect || !(rect.width > 0 && rect.height > 0) ||
          p.x < rect.x - threshold || p.x > rect.x + rect.width + threshold ||
          p.y < rect.y - threshold || p.y > rect.y + rect.height + threshold) return null;
      const pin = nearestPort(rect, p);
      return pin.distance <= threshold ? { id: node.id, topic, ...pin } : null;
    };
    const atHit = () => {
      if (!hit) return null;
      const rect = (hitTopic && this.topicRect(hit.node, hitTopic)) || hit.node;
      return near(hit.node, hitTopic, rect) || { id: hit.node.id, topic: hitTopic };
    };
    if (hitTopic || (hit && hit.node.type !== "group" && hit.node.folio?.kind !== "mindmap")) return atHit();
    let groupPin;
    for (let i = this.nodes.length - 1; i >= 0; i--) {
      const node = this.nodes[i];
      if (node.folio?.kind === "mindmap") {
        for (const topic of this.items.get(node.id)?.ctrl?.visibleTopics?.() || []) {
          const pin = near(node, topic, this.topicRect(node, topic));
          if (pin) return pin;
        }
        continue;
      }
      const pin = near(node, undefined, node);
      if (!pin) continue;
      if (node.type !== "group") return pin;
      if (!groupPin || (node.folio?.kind === "column" && this.items.get(groupPin.id)?.node.folio?.kind !== "column"))
        groupPin = pin;
    }
    return groupPin || atHit();
  }
  /** @param {Connection|null} target */
  canConnectTo(target) {
    const from = this.connectionStart;
    return target && (!from || from.free || from.id !== target.id ||
      (from.topic && target.topic && from.topic !== target.topic));
  }
  /** Where the line being drawn starts, in canvas coordinates. */
  connectionOrigin() {
    const from = this.connectionStart;
    if (!from) return null;
    if (from.free) return from.point;
    if (from.anchor) return from.anchor;
    const n = this.items.get(from.id)?.node;
    return n && { x: n.x + n.width / 2, y: n.y + n.height / 2 };
  }
  /** @param {PointerEvent} e */
  connectionPointerDown(e) {
    this.connectionClick = false;
    if (!this.connecting || this.space || e.button !== 0 ||
      /** @type {Element} */ (e.target).closest(".fc-tools,.fc-view-controls,.fc-context-tools")) return;
    this.connectionClick = true;
    e.preventDefault();
    e.stopPropagation();
    this.stage.focus({ preventScroll: true });
    const target = this.connectionTarget(e);
    if (this.connectionStart) return this.finishConnection(target, e);
    // Pressing empty canvas starts a line with a free end there.
    /** @type {Connection|null} */
    const start = this.canConnectTo(target) ? target : { free: true, point: this.point(e) };
    this.setConnectionMode(true, start);
    this.connectionPress = { id: e.pointerId, x: e.clientX, y: e.clientY };
    this.updateConnection(e);
  }
  /**
   * Ends the line on `target`, or, with no card there, at the pointer as a free end: only past a
   * short distance (a short slip off a card is not a line) and never between two free ends that
   * are almost the same point.
   */
  /** @param {Connection|null} target @param {PointerEvent|null} [e] */
  finishConnection(target, e = null) {
    const from = this.connectionStart;
    if (!from) return;
    if (target && this.canConnectTo(target)) {
      this.setConnectionMode(false);
      return this.makeEdge(from, target);
    }
    const origin = this.connectionOrigin();
    if (!e || !origin) return;
    const point = this.point(e);
    const distance = Math.hypot(point.x - origin.x, point.y - origin.y) * this.camera.z;
    if (distance < (from.free ? 12 : 24)) return;
    this.setConnectionMode(false);
    this.makeEdge(from, { free: true, point });
  }
  /** @param {PointerEvent} e */
  updateConnection(e) {
    if (!this.connecting || this.space) return;
    const hit = this.connectionTarget(e);
    const target = this.canConnectTo(hit) ? hit : null;
    this.showConnectionPin(target);
    if (!this.connectionStart) return;
    const edge = this.connectionEdge("preview", this.connectionStart, target || { free: true, point: this.point(e) });
    const nodes = [this.connectionStart.id, target?.id].map(id => id ? this.items.get(id)?.node : undefined).filter(node => node !== undefined);
    const preview = routeEdges(nodes, [edge], undefined, {
      zoom: this.camera.z,
      topicRect: (node, id) => this.topicRect(node, id),
    }).get(edge.id);
    if (preview) this.connectionPreview.setAttribute("d", preview.d);
  }
  /** @param {Connection|null} target */
  showConnectionPin(target) {
    const pin = this.connectionPin;
    if (!target?.anchor) {
      pin.removeAttribute("r");
      return;
    }
    pin.setAttribute("cx", String(target.anchor.x));
    pin.setAttribute("cy", String(target.anchor.y));
    pin.setAttribute("r", String(5 / this.camera.z));
  }
  remove() {
    const ids = new Set(this.selected),
      edge = this.activeEdge;
    if (!ids.size && !edge) return;
    this.commit((d) => this.deleteObjects(d, ids, edge));
    this.select([]);
  }
  /** @param {CanvasData} d @param {Set<string>} ids @param {string|null} [edge] */
  deleteObjects(d, ids, edge = null) {
    if (!ids.size && !edge) return;
    if (d.nodes) d.nodes = d.nodes.filter(n => !ids.has(n.id));
    /** @param {CanvasEdge} e */
    const keep = (e) => e.id !== edge && !ids.has(e.fromNode) && !ids.has(e.toNode);
    if (d.edges) d.edges = d.edges.filter(keep);
    if (d.folio?.lines) d.folio.lines = d.folio.lines.filter(keep);
    if (d.nodes) fitGroups(this.nodes, d.nodes, layoutColumns(this.nodes, d.nodes, ids));
  }
  /** @param {boolean} redo */
  history(redo) {
    this.finishCrop(false);
    this.closeViewer();
    if (this.session.doc.history(redo)) {
      this.refresh();
      this.view.scheduleSave();
    }
  }
  /** @param {Element} target */
  editFocusedTopic(target) {
    const id = /** @type {HTMLElement} */ (target.closest?.(".fc-frame"))?.dataset.id;
    if (!id) return;
    return this.items.get(id)?.ctrl?.editFocusedTopic?.(target);
  }
  /** @param {KeyboardEvent} e */
  keys(e) {
    if (e.defaultPrevented || e.isComposing || isInput(e.target)) return;
    if (this.viewer) {
      // The picture viewer takes the keys while it is open: Esc closes it, + − 0 zoom.
      const step = { "=": 1.25, "+": 1.25, "-": 0.8, "_": 0.8 }[e.key];
      if (e.key === "Escape") this.closeViewer();
      else if (step) this.viewer.zoom(step);
      else if (e.key === "0") this.viewer.fit();
      else if (!(e.metaKey || e.ctrlKey)) return;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (this.cropping) {
      // Enter and Escape belong to the crop; other keys wait until it ends.
      if (e.key === "Enter") this.finishCrop(true);
      else if (e.key === "Escape") this.finishCrop(false);
      else if (!(e.metaKey || e.ctrlKey)) return;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (e.key !== "Escape" && this.isCanvasTool(e.target)) return;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    const combo = comboOf(e);
    // Cmd/Ctrl with "+" is often typed with Shift held.
    const command = commandFor(combo, this.shortcuts) || (combo === "Mod+Shift+=" ? commandFor("Mod+=", this.shortcuts) : null);
    if (mod && !e.altKey && (key === "z" || key === "y")) this.history(key === "y" || e.shiftKey);
    else if (mod && e.key.toLowerCase() === "a")
      this.select(this.nodes.map((n) => n.id));
    else if (command && !(command.startsWith("tool-") && e.repeat) && this.runShortcut(command)) {
      // A handled shortcut consumes the event below, without also running a built-in key.
    }
    else if (!mod && !e.altKey && arrows[e.key] && this.selected.size) this.nudge(arrows[e.key], e.shiftKey ? 10 : 1);
    else if (e.key === "Delete" || e.key === "Backspace") this.remove();
    else if (e.key === "Enter" && this.selected.size === 1)
      this.items.get([...this.selected][0])?.ctrl?.edit?.();
    else if (e.key === "Escape") {
      if (this.placement) this.stopPlacement();
      else if (this.penMode) this.setPenMode(false);
      else if (this.connecting) this.setConnectionMode(false);
      else this.select([]);
      this.stage.focus({ preventScroll: true });
    } else if (e.code === "Space") this.space = true;
    else return;
    e.preventDefault();
    e.stopPropagation();
    return true;
  }
  /** @param {number[]} options @param {number} step */
  nudge([dx, dy], step) {
    const ids = this.expanded(this.selected);
    this.commitNodes((draft) => {
      for (const n of draft.nodes) if (ids.has(n.id)) {
        n.x += dx * step;
        n.y += dy * step;
      }
      fitGroups(this.nodes, draft.nodes, ids, { movedIds: ids });
    });
  }
  ungroup() {
    const ids = new Set(this.nodes.filter(n => n.type === "group" && this.selected.has(n.id)).map(n => n.id));
    if (!ids.size) return;
    const members = this.expanded(ids);
    for (const id of ids) members.delete(id);
    this.commit(draft => this.deleteObjects(draft, ids));
    this.select(members);
  }
  /** @param {string} type @param {ClipboardEvent} e @param {Point} [at] */
  clip(type, e, at) {
    if (e.defaultPrevented) return;
    const item =
      this.selected.size === 1 ? this.items.get([...this.selected][0]) : null;
    // A card may take the clipboard itself: table cells, mind map topics.
    if (
      type === "paste" &&
      !at &&
      item?.ctrl?.handlePaste?.(e, Boolean(e.clipboardData?.types.includes(clipboardType)))
    )
      return;
    if ((type === "copy" || type === "cut") && item?.ctrl?.handleCopy?.(e, type === "cut")) return;
    if (isInput(e.target)) return;
    if (type === "copy" || type === "cut") {
      if (!this.selected.size || !e.clipboardData) return;
      const ids = type === "cut" ? this.selected : this.expanded(this.selected);
      const packet = this.session.doc.fragment(ids);
      e.clipboardData.setData(clipboardType, packet);
      e.clipboardData.setData("text/plain", packet);
      e.preventDefault();
      if (type === "cut") this.remove();
      return;
    }
    const plain = e.clipboardData?.getData("text/plain") || "";
    let bundle = e.clipboardData?.getData(clipboardType);
    if (!bundle && /^\s*\{/.test(plain)) {
      try {
        if (Array.isArray(/** @type {(input:string)=>CanvasData} */ (JSON.parse)(plain).nodes)) bundle = plain;
      } catch {
        /* ordinary text */
      }
    }
    if (bundle) {
      try {
        this.insertFragment(bundle, at);
      } catch (error) {
        new Notice(/** @type {Error} */ (error).message);
      }
      e.preventDefault();
      return;
    }
    const grid = gridFromClipboard(e.clipboardData);
    if (grid) {
      const vp = this.viewport(),
        id = uid();
      this.insertCard({
        id,
        x: Math.round(vp.x + vp.width * 0.35),
        y: Math.round(vp.y + vp.height * 0.35),
        width: Math.min(900, Math.max(250, (grid[0]?.length || 2) * 110)),
        height: 140,
        ...tableFromGrid(grid),
      }, true, at);
      e.preventDefault();
    } else if (e.clipboardData?.files?.length) {
      e.preventDefault();
      void this.importFiles([...e.clipboardData.files], at || this.viewCenter());
    } else if (at && plain) {
      const kind = isTextKind(this.prefs.pasteText) ? this.prefs.pasteText : "note";
      this.add({ type: "text", text: plain, folio: this.textVC(kind) }, at);
      e.preventDefault();
    }
  }
  viewCenter() {
    const vp = this.viewport();
    return { x: vp.x + vp.width / 2, y: vp.y + vp.height / 2 };
  }
  /** Store outside files as attachments next to this canvas, then add them as cards. */
  /** @param {File[]} files @param {Point} at */
  async importFiles(files, at) {
    const app = this.view.app;
    const manager = app?.fileManager;
    if (!app?.vault?.createBinary || !manager?.getAvailablePathForAttachment) {
      new Notice("当前环境无法保存附件");
      return;
    }
    const win = this.dom.defaultView;
    const saved = [];
    for (const file of files) {
      try {
        const kind = mediaKind(attachmentName(file));
        const natural = await measureMedia(win, kind, file);
        const path = await manager.getAvailablePathForAttachment(attachmentName(file), this.session.file.path);
        const created = await app.vault.createBinary(path, await file.arrayBuffer());
        saved.push({ path: created?.path || path, size: fitSize(kind, natural?.width, natural?.height) });
      } catch (error) {
        console.error(error);
        new Notice("无法添加文件：" + (file.name || "剪贴板内容"));
      }
    }
    if (!this.life.signal.aborted) this.placeFiles(saved, at);
  }
  /** Notes and attachments already in the vault, laid out in a row. */
  /** @param {import("obsidian").TFile[]} files @param {Point} at */
  async addVaultFiles(files, at) {
    const win = this.dom.defaultView;
    /** @param {import("obsidian").TFile} file */
    const resource = (file) => this.view.app?.vault?.getResourcePath?.(file);
    const entries = await Promise.all(files.map(async (file) => {
      const kind = mediaKind(file.path);
      const url = resource(file);
      const natural = url ? await measureMedia(win, kind, url) : null;
      return { path: file.path, size: fitSize(kind, natural?.width, natural?.height) };
    }));
    if (!this.life.signal.aborted) this.placeFiles(entries, at);
  }
  /** @param {{path:string,size:ReturnType<typeof fitSize>}[]} entries @param {Point} at */
  placeFiles(entries, at) {
    if (!entries.length) return;
    const rects = layoutRow(entries.map((entry) => entry.size), at);
    // New pictures show just the picture; the file name stays one setting away.
    /** @type {CanvasNode[]} */
    const nodes = entries.map((entry, i) => ({
      id: uid(), type: "file", file: entry.path, ...rects[i],
      ...(mediaKind(entry.path) === "image" && { folio: { showName: false } }),
    }));
    const ids = new Set(nodes.map((node) => node.id));
    this.commit((d) => {
      (d.nodes ??= []).push(...nodes);
      fitGroups(this.nodes, d.nodes, ids);
    });
    this.select([...ids]);
    this.stage.focus({ preventScroll: true });
  }
  duplicate() {
    if (!this.selected.size) return;
    this.insertFragment(this.session.doc.fragment(this.expanded(this.selected)));
    this.stage.focus({ preventScroll: true });
  }
  /** @param {string} bundle @param {Point} [at] */
  insertFragment(bundle, at) {
    // Keep large integers inside foreign extensions on the copy/paste path.
    const payload = /** @type {FragmentParser} */ (JSON.parse)(bundle, (k, v, context) =>
      typeof v === "number" && Number.isInteger(v) && !Number.isSafeInteger(v) &&
      context?.source && /** @type {JSON & {rawJSON?:(source:string)=>{rawJSON:string}}} */ (JSON).rawJSON ? /** @type {JSON & {rawJSON?:(source:string)=>{rawJSON:string}}} */ (JSON).rawJSON(context.source) : v,
    );
    this.insertBundle(payload, at);
  }
  /** @param {CanvasData} payload @param {Point} [at] */
  insertBundle(payload, at) {
    if (!Array.isArray(payload.nodes) || !payload.nodes.length) return;
    const bounds = at && extent(payload.nodes);
    const offset = bounds ? {
      x: Math.round(at.x - bounds.x - bounds.w / 2),
      y: Math.round(at.y - bounds.y - bounds.h / 2),
    } : { x: 32, y: 32 };
    const nodes = payload.nodes;
    const ids = new Map(nodes.map((n) => [n.id, uid()]));
    /** @param {string} id */
    const mappedId = id => {
      const next = ids.get(id);
      if (!next) throw Error("粘贴的画布包含失联端点");
      return next;
    };
    const existing = new Map(this.nodes.map((node) => [node.id, node]));
    /** @param {CanvasEdge} original */
    const edge = (original) => {
      /** @type {CanvasEdge} */
      const mapped = { ...original, id: uid() };
      if (original.folio) mapped.folio = { ...original.folio };
      for (const end of /** @type {const} */ (["from", "to"])) {
        const key = /** @type {const} */ (`${end}Node`);
        const connected = original[key];
        if (connected) mapped[key] = mappedId(connected);
        // A free end keeps its point, moved with the pasted cards.
        const free = mapped.folio?.[end];
        if (!connected && mapped.folio && free && Number.isFinite(free.x) && Number.isFinite(free.y))
          mapped.folio[end] = { ...free, x: free.x + offset.x, y: free.y + offset.y };
      }
      return mapped;
    };
    this.commit((d) => {
      (d.nodes ??= []).push(
        ...nodes.map((n) => remapGroupExclusions({
          ...n,
          id: mappedId(n.id),
          x: n.x + offset.x,
          y: n.y + offset.y,
        }, ids, existing)),
      );
      (d.edges ??= []).push(...(payload.edges || []).map(edge));
      if (payload.folio?.lines?.length) {
        d.folio ??= {};
        (d.folio.lines ??= []).push(...payload.folio.lines.map(edge));
      }
    });
    this.select(ids.values());
  }
  selectionRoots() {
    const selected = this.nodes.filter((n) => this.selected.has(n.id));
    const childIds = new Set(
      selected
        .filter((n) => n.type === "group")
        .flatMap((n) => groupMembers(this.nodes, n.id)),
    );
    return selected.filter((n) => !childIds.has(n.id));
  }
  /** @param {boolean} distribute @param {"x" | "y"} [axis] @param {number} [fraction] */
  arrange(distribute, axis = distribute ? "x" : "y", fraction = 0) {
    const size = axis === "x" ? "width" : "height";
    const roots = this.selectionRoots().sort((a, b) => a[axis] - b[axis]);
    if (roots.length < (distribute ? 3 : 2)) return;
    const min = Math.min(...roots.map((n) => n[axis])),
      max = Math.max(...roots.map((n) => n[axis] + n[size]));
    const span = max - min;
    const gap =
      (span - roots.reduce((s, n) => s + n[size], 0)) / (roots.length - 1);
    /** @type {Map<string,number>} */
    const deltas = new Map();
    let cursor = min;
    for (const node of roots) {
      const next = distribute ? cursor : min + (span - node[size]) * fraction;
      const diff = Math.round(next) - node[axis];
      cursor += node[size] + gap;
      for (const id of this.expanded([node.id]))
        if (!deltas.has(id)) deltas.set(id, diff);
    }
    this.commitNodes((d) => {
      for (const n of d.nodes) {
        const delta = deltas.get(n.id);
        if (delta !== undefined) n[axis] += delta;
      }
      fitGroups(this.nodes, d.nodes, deltas.keys());
    });
  }
  get arrangeGap() {
    const gap = Number(this.prefs.arrangeGap);
    return gap >= 0 && gap <= 200 ? gap : DEFAULT_PREFERENCES.arrangeGap;
  }
  /**
   * Runs one of `arrangeCommands` on the selected cards (groups move with their members; a stack
   * takes the cards only). Running the same sort on the same cards again reverses its order.
   */
  /**
   * Crop mode for a picture card: the whole picture shows around the card with what is cut away
   * dimmed, and the frame's edges, corners and inside are dragged to choose the part shown. Enter, a
   * press outside or 完成 applies; Escape or 取消 leaves it as it was. Only folio.crop and the card's
   * box change, so the shown part stays where it was on the board.
   */
  /** @param {string} id */
  startCrop(id) {
    this.finishCrop(true);
    const node = this.nodes.find((n) => n.id === id);
    const item = this.items.get(id);
    const picture = /** @type {HTMLImageElement} */ (item?.el.querySelector("img.folio-file-preview"));
    if (!node || !item || !picture?.naturalWidth) return false;
    if (!this.selected.has(id) || this.selected.size !== 1) this.select([id]);
    const z = this.camera.z;
    const outer = item.el.getBoundingClientRect(), r = picture.getBoundingClientRect();
    const box = { x: node.x + (r.left - outer.left) / z, y: node.y + (r.top - outer.top) / z, w: r.width / z, h: r.height / z };
    const fit = getComputedStyle(picture).objectFit === "cover" ? "cover" : "contain";
    const natural = { w: picture.naturalWidth, h: picture.naturalHeight };
    const flip = flipOf(node);
    const seen = visiblePart(box, natural, cropOf(node), fit);
    const whole = wholeRect(seen.shown, seen.crop, flip);
    /** @type {{id:string,node:CanvasNode,box:typeof box,flip:typeof flip,whole:typeof whole,frame:typeof whole,start:typeof whole,ratio:number,cleanup?:()=>void,layer?:HTMLElement,seen?:typeof seen}} */
    const state = { id, node, box, flip, whole, frame: { ...seen.shown }, start: { ...seen.shown }, ratio: 0 };
    this.closeToolMenus();
    this.stage.classList.add("is-cropping");
    item.el.classList.add("is-cropping");

    const layer = this.world.createDiv({ cls: "fc-crop" });
    Object.assign(layer.style, { left: whole.x + "px", top: whole.y + "px", width: whole.w + "px", height: whole.h + "px" });
    const full = layer.createEl("img", { cls: "fc-crop-picture" });
    full.src = picture.currentSrc || picture.src;
    full.alt = "";
    full.draggable = false;
    full.style.transform = flipTransform(flip);
    const hole = layer.createDiv({ cls: "fc-crop-shade" }).createDiv({ cls: "fc-crop-hole" });
    const frame = layer.createDiv({ cls: "fc-crop-frame" });
    frame.setAttribute("aria-label", "裁剪范围");
    for (const line of ["v1", "v2", "h1", "h2"]) frame.createDiv({ cls: "fc-crop-third" }).dataset.line = line;
    const sides = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
    for (const side of sides) {
      const handle = frame.createDiv({ cls: "fc-crop-handle" });
      handle.dataset.side = side;
      handle.addEventListener("pointerdown", (e) => drag(side, e));
    }
    frame.addEventListener("pointerdown", (e) => drag("move", e));
    const paint = () => {
      const f = state.frame;
      const place = { left: f.x - whole.x + "px", top: f.y - whole.y + "px", width: f.w + "px", height: f.h + "px" };
      Object.assign(frame.style, place);
      Object.assign(hole.style, place);
    };
    /** @param {string} side @param {PointerEvent} e */
    const drag = (side, e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const from = { ...state.frame }, at = this.point(e);
      const win = /** @type {ViewWindow} */ (this.stage.ownerDocument.defaultView);
      /** @param {PointerEvent} ev */
      const move = (ev) => {
        const p = this.point(ev);
        // Shift keeps the frame's proportions from a corner when no ratio is chosen.
        const ratio = state.ratio || (ev.shiftKey && side.length === 2 ? from.w / from.h : 0);
        state.frame = dragFrame(from, side, p.x - at.x, p.y - at.y, whole, { ratio, min: 12 / this.camera.z });
        paint();
      };
      const up = () => {
        win.removeEventListener("pointermove", move);
        win.removeEventListener("pointerup", up);
        win.removeEventListener("pointercancel", up);
      };
      win.addEventListener("pointermove", move);
      win.addEventListener("pointerup", up);
      win.addEventListener("pointercancel", up);
    };

    const bar = layer.createDiv({ cls: "fc-crop-bar" });
    bar.addEventListener("pointerdown", (e) => e.stopPropagation());
    /** @type {[string,string,number,number][]} */
    const ratios = [["free", "自由", 0, 0], ["original", "原图", natural.w, natural.h], ["1:1", "1:1", 1, 1],
      ["4:3", "4:3", 4, 3], ["3:4", "3:4", 3, 4], ["16:9", "16:9", 16, 9]];
    optionStrip(bar, {
      field: "cropRatio", value: "free", compact: true,
      options: ratios.map(([value, label, w, h]) => ({ value, label: label === "自由" ? "自由比例" : label === "原图" ? "原图比例" : label, art: art.aspect(w, h), text: label })),
      onChange: (value) => {
        const ratio = ratios.find(([key]) => key === value);
        if (!ratio) return;
        const [, , w, h] = ratio;
        state.ratio = w && h ? w / h : 0;
        if (state.ratio) state.frame = ratioFrame(whole, state.ratio, state.frame);
        paint();
      },
    });
    const actions = bar.createDiv({ cls: "fc-crop-actions" });
    /** @param {string} label @param {()=>void} run @param {string} [cls] */
    const action = (label, run, cls = "") => {
      const b = actions.createEl("button", { cls: "fc-crop-action " + cls, text: label });
      b.type = "button";
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        run();
      });
      return b;
    };
    action("还原", () => {
      state.ratio = 0;
      /** @type {HTMLButtonElement} */ (bar.querySelector('[data-appearance-field="cropRatio"] button[data-value="free"]'))?.click();
      state.frame = { ...whole };
      paint();
    });
    action("取消", () => this.finishCrop(false));
    action("完成", () => this.finishCrop(true), "mod-cta");
    paint();

    // A press anywhere else on the board applies the crop.
    /** @param {PointerEvent} e */
    const outside = (e) => {
      if (!layer.contains(/** @type {Node | null} */ (e.target))) this.finishCrop(true);
    };
    this.stage.addEventListener("pointerdown", outside, true);
    state.cleanup = () => {
      this.stage.removeEventListener("pointerdown", outside, true);
      layer.remove();
      this.stage.classList.remove("is-cropping");
      this.items.get(id)?.el.classList.remove("is-cropping");
    };
    state.layer = layer;
    state.seen = seen;
    this.cropping = state;
    this.stage.focus({ preventScroll: true });
    return true;
  }

  /** The system's own file dialog: one file, or null when it was closed without one. */
  /** @param {string} accept @returns {Promise<File | null>} */
  pickFile(accept) {
    return new Promise((resolve) => {
      const input = this.dom.createElement("input");
      input.type = "file";
      if (accept) input.accept = accept;
      input.hidden = true;
      let done = false;
      /** @param {File | null | undefined} file */
      const finish = (file) => {
        if (done) return;
        done = true;
        input.remove();
        resolve(file || null);
      };
      input.addEventListener("change", () => finish(input.files?.[0]));
      input.addEventListener("cancel", () => finish(null));
      this.dom.body.appendChild(input);
      input.click();
    });
  }
  /** A picked file's place in the vault, when it is already there (Electron knows its path). */
  /** @param {File} file */
  vaultPathOf(file) {
    try {
      const win = this.dom.defaultView;
      const absolute = /** @type {ElectronWindow} */ (win).require?.("electron")?.webUtils?.getPathForFile?.(file) || /** @type {File & {path?:string}} */ (file).path || "";
      const base = /** @type {import("obsidian").FileSystemAdapter & {basePath?:string}} */ (this.view.app?.vault?.adapter)?.getBasePath?.() || /** @type {import("obsidian").FileSystemAdapter & {basePath?:string}} */ (this.view.app?.vault?.adapter)?.basePath || "";
      if (!absolute || !base) return "";
      /** @param {string} value */
      const normal = (value) => value.replace(/\\/g, "/").replace(/\/+$/, "");
      const root = normal(base) + "/";
      const full = normal(absolute);
      if (!full.startsWith(root)) return "";
      const inside = full.slice(root.length);
      return this.view.app.vault.getAbstractFileByPath?.(inside) ? inside : "";
    } catch {
      return "";
    }
  }
  /**
   * 更改文件: pick another file with the system dialog. A file from outside the vault is saved as an
   * attachment first. A bare picture keeps its width and takes the new picture's proportions.
   */
  /** @param {string} id */
  async replaceFile(id) {
    const node = this.nodes.find((n) => n.id === id);
    if (!node || node.type !== "file") return;
    const kind = mediaKind(node.file || "");
    // Notes and other attachments are chosen from the vault, as Obsidian's own file picker does;
    // pictures and videos come from the system dialog and are saved as attachments when needed.
    if (kind !== "image" && kind !== "video") {
      const chosen = await this.pickVaultFile(node.file);
      if (chosen && !this.life.signal.aborted) this.applyReplacement(id, chosen, null);
      return;
    }
    const file = await this.pickFile(kind === "image" ? "image/*" : "video/*");
    if (!file || this.life.signal.aborted) return;
    const app = this.view.app;
    let path = this.vaultPathOf(file);
    try {
      if (!path) {
        const manager = app?.fileManager;
        if (!app?.vault?.createBinary || !manager?.getAvailablePathForAttachment) {
          new Notice("当前环境无法保存附件");
          return;
        }
        path = await manager.getAvailablePathForAttachment(attachmentName(file), this.session.file.path);
        path = (await app.vault.createBinary(path, await file.arrayBuffer()))?.path || path;
      }
    } catch (error) {
      console.error(error);
      new Notice("无法添加文件：" + file.name);
      return;
    }
    const natural = mediaKind(path) === "image" ? await measureMedia(this.dom.defaultView, "image", file) : null;
    if (this.life.signal.aborted) return;
    this.applyReplacement(id, path, natural);
  }
  /** Obsidian's fuzzy file picker over the vault; resolves to the chosen path, or null. */
  /** @returns {Promise<string | null>} */
  pickVaultFile(current = "") {
    const session = this.session;
    return new Promise((resolve) => {
      /** @type {string|null} */
      let chosen = null;
      /** @extends {FuzzySuggestModal<import("obsidian").TFile>} */
      class FilePicker extends FuzzySuggestModal {
        getItems() {
          return this.app.vault.getFiles().filter((f) => f.path !== session.file?.path && f.path !== current);
        }
        /** @param {import("obsidian").TFile} file */
        getItemText(file) {
          return file.path;
        }
        /** @param {import("obsidian").TFile} file */
        onChooseItem(file) {
          chosen = file.path;
        }
        onClose() {
          super.onClose?.();
          // Obsidian closes the picker before it reports the choice.
          window.setTimeout(() => resolve(chosen), 0);
        }
      }
      const modal = new FilePicker(this.view.app);
      modal.setPlaceholder?.("选择库内的笔记或附件");
      modal.open();
    });
  }
  /** @param {string} id @param {string} path @param {{width:number,height:number}|null} natural */
  applyReplacement(id, path, natural) {
    this.commitNodes((d) => {
      const target = d.nodes.find((n) => n.id === id);
      if (!target) return;
      target.file = path;
      delete target.subpath;
      if (target.folio) {
        // The old crop was of the old picture.
        delete target.folio.crop;
        if (!Object.keys(target.folio).length) delete target.folio;
      }
      if (natural?.width && natural?.height && target.folio?.showName === false) {
        const extra = Number(target.folio?.descH) || 0;
        target.height = Math.max(24, Math.round(target.width * natural.height / natural.width + extra));
      }
      fitGroups(this.nodes, d.nodes, new Set([id]));
    });
  }
  /** A closer look at a picture: over the board (and no larger), on a dim backdrop. */
  /** @param {string} id @param {{src:string,alt:string}} image */
  viewImage(id, image) {
    this.closeViewer();
    const node = this.nodes.find((n) => n.id === id);
    if (!node || !image?.src) return;
    if (this.penMode) this.setPenMode(false);
    if (this.connecting) this.setConnectionMode(false);
    this.stopPlacement();
    this.closeToolMenus();
    const layer = this.stage.createDiv({ cls: "fc-viewer" });
    layer.setAttribute("role", "dialog");
    // Named by its own file-name label: an aria-label here would show as a hover tooltip in Obsidian.
    layer.setAttribute("aria-labelledby", "fc-viewer-name-" + id);
    layer.dataset.canvasControl = "true";
    const stagePicture = layer.createDiv({ cls: "fc-viewer-stage" });
    const picture = stagePicture.createEl("img", { cls: "fc-viewer-picture" });
    picture.src = image.src;
    picture.alt = image.alt || "";
    picture.draggable = false;
    const box = viewBox(cropOf(node));
    if (box) picture.style.setProperty("object-view-box", box);
    const flip = flipTransform(flipOf(node));
    const bar = layer.createDiv({ cls: "fc-viewer-bar" });
    bar.createSpan({ cls: "fc-viewer-name", text: image.alt || "", attr: { id: "fc-viewer-name-" + id } });
    const scaleLabel = bar.createSpan({ cls: "fc-viewer-scale" });
    const close = this.addTool(layer, { label: "关闭", icon: "x", compact: true, run: () => this.closeViewer() });
    close.classList.add("fc-viewer-close");
    // Zoom and pan of the picture inside the viewer (not the board).
    const state = { scale: 1, x: 0, y: 0, fitted: 1 };
    const paint = () => {
      picture.style.transform = `translate(${state.x}px, ${state.y}px) scale(${state.scale})${flip ? " " + flip : ""}`;
      scaleLabel.textContent = Math.round(state.scale * state.fitted * 100) + "%";
    };
    const measure = () => {
      const natural = picture.naturalWidth || 1;
      state.fitted = picture.getBoundingClientRect().width / Math.max(0.01, state.scale) / natural;
    };
    /** @param {number} factor @param {number} [cx] @param {number} [cy] */
    const zoomAt = (factor, cx, cy) => {
      const rect = stagePicture.getBoundingClientRect();
      const ox = (cx ?? rect.left + rect.width / 2) - (rect.left + rect.width / 2);
      const oy = (cy ?? rect.top + rect.height / 2) - (rect.top + rect.height / 2);
      const next = clamp(state.scale * factor, 0.2, 12);
      const k = next / state.scale;
      state.x = ox - (ox - state.x) * k;
      state.y = oy - (oy - state.y) * k;
      state.scale = next;
      paint();
    };
    const fit = () => {
      state.scale = 1;
      state.x = state.y = 0;
      paint();
    };
    this.viewer = { layer, zoom: (/** @type {number} */ factor) => zoomAt(/** @type {number} */ factor), fit };
    picture.addEventListener("load", () => { measure(); paint(); }, { once: true });
    if (picture.complete) { measure(); paint(); }
    layer.addEventListener("wheel", (e) => {
      e.preventDefault();
      e.stopPropagation();
      zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002)), e.clientX, e.clientY);
    }, { passive: false });
    layer.addEventListener("dblclick", (e) => {
      e.stopPropagation();
      if (state.scale !== 1) fit();
      else zoomAt(Math.max(2, 1 / state.fitted), e.clientX, e.clientY);
    });
    layer.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
      if (e.button !== 0 || /** @type {Element} */ (e.target).closest(".fc-viewer-close")) return;
      const start = { x: e.clientX, y: e.clientY, ox: state.x, oy: state.y };
      let moved = false;
      /** @param {PointerEvent} ev */
      const move = (ev) => {
        if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) > 3) moved = true;
        if (!moved) return;
        state.x = start.ox + ev.clientX - start.x;
        state.y = start.oy + ev.clientY - start.y;
        layer.classList.add("is-panning");
        paint();
      };
      /** @param {PointerEvent} ev */
      const up = (ev) => {
        this.dom.removeEventListener("pointermove", move);
        this.dom.removeEventListener("pointerup", up);
        layer.classList.remove("is-panning");
        // A click on the backdrop (not on the picture) closes the viewer.
        if (!moved && ev.target === layer || !moved && ev.target === stagePicture) this.closeViewer();
      };
      this.dom.addEventListener("pointermove", move);
      this.dom.addEventListener("pointerup", up);
    });
    layer.addEventListener("contextmenu", (e) => e.stopPropagation());
    this.stage.classList.add("is-viewing");
    layer.tabIndex = -1;
    layer.focus({ preventScroll: true });
  }
  closeViewer() {
    if (!this.viewer) return;
    this.viewer.layer.remove();
    this.viewer = null;
    this.stage.classList.remove("is-viewing");
    this.stage.focus({ preventScroll: true });
  }
  finishCrop(apply = true) {
    const state = this.cropping;
    if (!state) return false;
    this.cropping = null;
    /** @type {typeof state & {cleanup:()=>void}} */ (state).cleanup();
    if (!apply) return true;
    /** @param {number} a @param {number} b */
    const near = (a, b) => Math.abs(a - b) < 1e-3;
    const f = state.frame, s = state.start;
    if (near(f.x, s.x) && near(f.y, s.y) && near(f.w, s.w) && near(f.h, s.h)) return true;
    const node = this.nodes.find((n) => n.id === state.id);
    if (!node) return true;
    const next = cropFromFrame(state.whole, f, state.flip);
    /** @param {number} value */
    const tidy = (value) => Math.round(value * 1e6) / 1e6;
    const folio = { ...node.folio };
    // A frame that shows the whole picture is stored as no crop at all.
    if (!isCropped({ folio: { crop: next } })) delete folio.crop;
    else folio.crop = { x: tidy(next.x), y: tidy(next.y), w: tidy(next.w), h: tidy(next.h) };
    const fields = { ...cardFor(node, state.box, f), folio };
    // A plain commit (not patch): the card draws itself again with the new crop.
    this.commitNodes((d) => {
      const before = this.nodes;
      const target = d.nodes.find((n) => n.id === state.id);
      if (!target) return false;
      Object.assign(target, fields);
      fitGroups(before, d.nodes, layoutColumns(before, d.nodes, new Set([state.id])));
    });
    return true;
  }

  /** @param {string} command */
  arrangeBy(command) {
    const roots = this.selectionRoots().filter((n) => command !== "stack" || n.type !== "group");
    if (roots.length < 2) return;
    const boxes = new Map(roots.map((n) => [n.id, { id: n.id, x: n.x, y: n.y, w: n.width, h: n.height }]));
    const key = roots.map((n) => n.id).sort().join(",");
    /** @type {boolean} */
    const reversed = this.lastArrange?.command === command && this.lastArrange.key === key && !this.lastArrange.reversed;
    const index = new Map(this.nodes.map((n, i) => [n.id, i]));
    /** @param {CanvasNode} a @param {CanvasNode} b */
    const byIndex = (a, b) => (index.get(a.id) ?? -1) - (index.get(b.id) ?? -1);
    const gap = this.arrangeGap;
    const origin = {
      x: this.snap(Math.min(...roots.map((n) => n.x))),
      y: this.snap(Math.min(...roots.map((n) => n.y))),
    };
    const aspect = Math.max(0.2, (this.stage.clientWidth || 4) / Math.max(1, this.stage.clientHeight || 3));
    /** @param {(a:CanvasNode,b:CanvasNode)=>number} compare */
    const ordered = (compare) => {
      const sorted = [...roots].sort(compare).map((n) => boxes.get(n.id)).filter(box => box !== undefined);
      return reversed ? sorted.reverse() : sorted;
    };
    let placement;
    if (command === "by-name") placement = packToAspect(ordered(compareNames), aspect, gap, origin);
    else if (command === "by-added") placement = packToAspect(ordered(byIndex), aspect, gap, origin);
    else if (command === "by-path") placement = packToAspect(ordered(comparePaths), aspect, gap, origin);
    else if (command === "random") placement = packToAspect(shuffle([...boxes.values()], /** @type {Board & BoardCaches} */ (this).arrangeSeed ?? Date.now()), aspect, gap, origin);
    else if (command === "stack") placement = stack(ordered(byIndex));
    else if (command.startsWith("push-")) placement = pushTogether([...boxes.values()], command.slice(5), gap);
    else return;
    /** @type {{command:string,key:string,reversed:boolean}} */
    this.lastArrange = { command, key, reversed };
    /** @type {Map<string,Point>} */
    const deltas = new Map();
    for (const n of roots) {
      const to = placement.get(n.id);
      if (!to) continue;
      const delta = { x: Math.round(to.x) - n.x, y: Math.round(to.y) - n.y };
      for (const id of this.expanded([n.id])) if (!deltas.has(id)) deltas.set(id, delta);
    }
    const raise = command === "stack" ? ordered(byIndex).map((b) => b.id) : null;
    this.commitNodes((draft) => {
      for (const n of draft.nodes) {
        const delta = deltas.get(n.id);
        if (!delta) continue;
        n.x += delta.x;
        n.y += delta.y;
      }
      // A stack is drawn in its order, above everything else.
      if (raise) {
        const lifted = raise.map((id) => draft.nodes.find((n) => n.id === id)).filter(n => n !== undefined);
        draft.nodes = [...draft.nodes.filter((n) => !raise.includes(n.id)), ...lifted];
      }
      fitGroups(this.nodes, draft.nodes, deltas.keys(), { movedIds: deltas.keys() });
    });
  }
  /** @param {HTMLElement} el */
  arrangePanel(el) {
    /** @param {string} command */
    const run = (command) => {
      this.closePopover(true);
      if (["row", "column", "grid"].includes(command)) this.packSelection(command);
      else this.arrangeBy(command);
      return false;
    };
    /** @param {string} title @param {string[][]} list */
    const strip = (title, list) => optionStrip(el, {
      title, tiles: true, onChange: run,
      options: list.map(([value, label, text]) => ({ value, label, text, art: art.arrange(value) })),
    });
    strip("整理", [["row", "成行", "成行"], ["column", "成列", "成列"], ["grid", "按网格整理", "网格"]]);
    strip("排序", [["by-name", "按名称", "名称"], ["by-added", "按加入顺序", "顺序"], ["by-path", "按路径", "路径"],
      ["random", "随机", "随机"], ["stack", "堆叠", "堆叠"]]);
    strip("推齐", [["push-left", "向左推齐", "向左"], ["push-right", "向右推齐", "向右"],
      ["push-up", "向上推齐", "向上"], ["push-down", "向下推齐", "向下"]]);
    el.createDiv({ cls: "fc-option-note", text: "同一排序再点一次会倒序。" });
  }
  /** @param {string} direction */
  packSelection(direction) {
    const roots = this.selectionRoots().sort((a, b) => a.y - b.y || a.x - b.x);
    const bounds = extent(roots);
    if (!bounds || roots.length < 2) return;
    const gap = this.arrangeGap;
    let x = bounds.x, y = bounds.y, rowHeight = 0;
    const rowLimit = direction === "grid" ? Math.max(
      Math.max(...roots.map(n => n.width)), Math.sqrt(roots.reduce((area, n) => area + (n.width + gap) * (n.height + gap), 0)),
    ) : Infinity;
    /** @type {Map<string,Point>} */
    const deltas = new Map();
    for (const n of roots) {
      if (x > bounds.x && x + n.width - bounds.x > rowLimit) {
        y += rowHeight + gap;
        x = bounds.x;
        rowHeight = 0;
      }
      for (const id of this.expanded([n.id]))
        if (!deltas.has(id)) deltas.set(id, { x: x - n.x, y: y - n.y });
      if (direction === "column") y += n.height + gap;
      else x += n.width + gap;
      rowHeight = Math.max(rowHeight, n.height);
    }
    this.commitNodes(draft => {
      for (const n of draft.nodes) {
        const d = deltas.get(n.id);
        if (!d) continue;
        n.x += d.x;
        n.y += d.y;
      }
      fitGroups(this.nodes, draft.nodes, deltas.keys(), { movedIds: deltas.keys() });
    });
  }
  /** @param {HTMLElement} el */
  batchColors(el) {
    const ids = new Set(this.selected);
    const nodes = this.nodes.filter(n => ids.has(n.id) && n.folio?.kind !== "mindmap");
    if (!nodes.length) return;
    const sample = nodes[0];
    const same = nodes.every(n => n.color === sample.color && n.folio?.palette === sample.folio?.palette);
    if (!this.popover) return;
    this.popover.restore = cardColors(el, same ? sample : { color: "mixed" }, (color, palette) => {
      this.commitNodes(draft => {
        for (const n of draft.nodes)
          if (ids.has(n.id) && n.folio?.kind !== "mindmap") Object.assign(n, cardColorPatch(n, color, palette));
      });
    }, color => {
      for (const node of nodes) this.items.get(node.id)?.ctrl?.previewFill(color);
    });
  }
  /** @param {MouseEvent} origin */
  blankMenu(origin) {
    this.rightMenu(origin, { blank: true });
  }
  /**
   * Right-click menus hold what the toolbars do not: view, clipboard, layers, links between cards,
   * conversions. Grouped, each item with its shortcut; an item with › opens its panel in place.
   */
  /** @param {MouseEvent} origin @param {{blank?:boolean}} [options] */
  rightMenu(origin, { blank = false } = {}) {
    const at = this.point(origin);
    const edge = !blank && this.activeEdge && allEdges(this.data).find((item) => item.id === this.activeEdge);
    const ids = blank ? [] : [...this.selected].filter((id) => this.items.has(id));
    const label = edge ? "连线菜单" : ids.length > 1 ? "多选菜单" : ids.length ? "卡片菜单" : "画布菜单";
    const spot = { clientX: origin.clientX, clientY: origin.clientY };
    /** @type {MenuItem[][]} */
    const groups = edge ? this.edgeMenu(edge, spot)
      : ids.length > 1 ? this.selectionMenu(ids, spot)
        : ids.length ? this.cardMenu(ids[0], at)
          : this.canvasMenu(at, spot);
    this.showPopover(origin, label, (el) => {
      el.classList.add("fc-context-menu");
      groups.filter((group) => group.length).forEach((group, index) => {
        if (index) el.createDiv({ cls: "fc-menu-separator" });
        for (const item of group) {
          if (item.grid) {
            item.grid(el);
            continue;
          }
          if (!item.label || !item.run) continue;
          const button = this.menuChoice(el, item.label, item.run, item.icon || null);
          button.classList.add("fc-context-choice");
          if (!item.icon) button.classList.add("has-icon", "no-icon");
          if (item.danger) button.classList.add("is-danger");
          if (item.checked !== undefined) button.setAttribute("aria-checked", String(item.checked));
          if (item.disabled) button.disabled = true;
          const key = item.key && (item.key.includes("+") || item.key.length > 1 ? formatCombo(item.key) : item.key);
          if (key) button.createSpan({ cls: "fc-menu-key", text: key });
          else if (item.more) button.createSpan({ cls: "fc-menu-more", text: "›" });
        }
      });
    });
  }
  /** A shortcut as the menus show it: the user's own key for a command, or a fixed one. */
  /** @param {string} id */
  menuKey(id) {
    return this.shortcuts.get(id) || "";
  }
  /** A panel opened from a menu item, where the menu was. */
  /** @param {PointerLike} spot @param {string} label @param {BuildMenu} build */
  menuPanel(spot, label, build) {
    return () => this.showPopover(spot, label, build);
  }
  /** @param {Point} at @param {PointerLike} spot */
  canvasMenu(at, spot) {
    return [
      [{ label: "粘贴到此处", icon: "clipboard-paste", key: "Mod+V", run: () => this.pasteAt(at) }],
      [{ grid: (/** @type {HTMLElement} */ el) => {
        el.createDiv({ cls: "fc-popover-caption", text: "新建" });
        const grid = el.createDiv({ cls: "fc-menu-create" });
        for (const [kind, label, icon] of creationTools) {
          const button = grid.createEl("button", { type: "button", cls: "fc-menu-create-tool" });
          button.setAttribute("aria-label", "新建" + label);
          toolIcon(button, icon);
          button.onclick = () => {
            this.closePopover(true);
            this.add(kind, at);
          };
        }
      } }],
      [
        { label: "全选", icon: "fc-select-all", key: "Mod+A", run: () => this.select(this.nodes.map((n) => n.id)) },
        { label: "适应画布", icon: "fc-fit", key: this.menuKey("fit"), run: () => this.fit() },
        { label: "缩放至 100%", icon: "fc-zoom-reset", key: this.menuKey("zoom-reset"), run: () => this.zoomBy(1 / this.camera.z) },
      ],
      [
        { label: "背景与网格", icon: "fc-background", more: true, run: this.menuPanel(spot, "背景", (el) => this.gridMenu(el)) },
        { label: "搜索画布", icon: "search", key: this.menuKey("search"), run: () => this.openSearch() },
      ],
    ];
  }
  /** @param {string} id @param {Point} at */
  cardMenu(id, at) {
    const node = this.nodes.find((n) => n.id === id);
    if (!node) return [];
    const kind = node.type === "text" ? node.folio?.kind || "note" : node.type;
    const column = [...columnContents(this.nodes)].find(([, members]) => members.some((m) => m.id === id))?.[0];
    const file = node.type === "file" && node.file ? this.view.app?.vault?.getAbstractFileByPath?.(node.file) : null;
    const card = node.type !== "group";
    return [
      [
        { label: "缩放至此卡片", icon: "fc-fit-selection", key: this.menuKey("fit-selection"), run: () => this.fitSelection() },
        ...(card ? [{ label: "适应内容大小", icon: "fc-fit-content", key: this.menuKey("fit-content"), run: () => this.fitSelectedToContent() }] : []),
      ],
      [
        { label: "复制", icon: "copy", key: "Mod+C", run: () => this.menuCopy(false) },
        { label: "剪切", icon: "scissors", key: "Mod+X", run: () => this.menuCopy(true) },
        { label: "粘贴", icon: "clipboard-paste", key: "Mod+V", run: () => this.pasteAt(at) },
        { label: "建副本", icon: "fc-duplicate", key: this.menuKey("duplicate"), run: () => this.duplicate() },
        ...(this.plainTextOf([node]) ? [{ label: "复制为纯文本", icon: "fc-copy-text", run: () => this.copyPlainText([node]) }] : []),
      ],
      card ? [
        { label: "置于顶层", icon: "fc-bring-front", run: () => this.reorderCards([id], true) },
        { label: "置于底层", icon: "fc-send-back", run: () => this.reorderCards([id], false) },
      ] : [],
      [
        ...(card ? [{ label: "新建相连卡片", icon: "fc-connect", run: () => this.addConnected(id) }] : []),
        ...(column ? [{ label: "移出容器", icon: "fc-column-out", run: () => this.moveOutOfColumn(id, column) }] : []),
      ],
      [
        ...(isVaultFile(file) ? [
          { label: "在新标签页打开", icon: "file-plus", run: () => this.view.app.workspace.getLeaf("tab").openFile(file) },
          { label: "在文件列表中显示", icon: "folder-open", run: () => this.revealFile(file) },
        ] : []),
        ...(node.type === "link" && node.url ? [{ label: "在浏览器中打开", icon: "external-link", run: () => this.dom.defaultView.open(node.url) }] : []),
      ],
      [
        ...(["note", "text", "sticky", "callout"].includes(kind) && node.type === "text" ? [
          { label: "转换为表格", icon: "fc-table", run: () => this.convertCard(id, "table") },
          { label: "转换为脑图", icon: "fc-mindmap", run: () => this.convertCard(id, "mindmap") },
        ] : []),
        ...(kind === "table" ? [{ label: "转换为文本", icon: "fc-note", run: () => this.convertCard(id, "note") }] : []),
      ],
      [{ label: node.type === "group" ? "删除群组" : "删除卡片", icon: "trash-2", key: "Delete", danger: true, run: () => this.remove() }],
    ];
  }
  /** @param {string[]} ids @param {PointerLike} spot */
  selectionMenu(ids, spot) {
    const nodes = this.nodes.filter((n) => ids.includes(n.id));
    const count = this.selectionRoots().length;
    return [
      [
        { label: "缩放至选区", icon: "fc-fit-selection", key: this.menuKey("fit-selection"), run: () => this.fitSelection() },
        { label: "适应内容大小", icon: "fc-fit-content", key: this.menuKey("fit-content"), run: () => this.fitSelectedToContent() },
      ],
      [
        { label: "成组", icon: "fc-group", key: this.menuKey("group"), run: () => this.group() },
        { label: "对齐与排列", icon: "layout-grid", more: true, disabled: count < 2, run: this.menuPanel(spot, "排列", (el) => this.arrangePanel(el)) },
        { label: "统一尺寸", icon: "scaling", more: true, run: this.menuPanel(spot, "统一尺寸", (el) => this.geometryMenu(el, ids)) },
      ],
      [
        { label: "复制", icon: "copy", key: "Mod+C", run: () => this.menuCopy(false) },
        { label: "剪切", icon: "scissors", key: "Mod+X", run: () => this.menuCopy(true) },
        { label: "建副本", icon: "fc-duplicate", key: this.menuKey("duplicate"), run: () => this.duplicate() },
        ...(this.plainTextOf(nodes) ? [{ label: "复制为纯文本", icon: "fc-copy-text", run: () => this.copyPlainText(nodes) }] : []),
      ],
      [
        { label: "置于顶层", icon: "fc-bring-front", run: () => this.reorderCards(ids, true) },
        { label: "置于底层", icon: "fc-send-back", run: () => this.reorderCards(ids, false) },
      ],
      [{ label: "删除选中对象", icon: "trash-2", key: "Delete", danger: true, run: () => this.remove() }],
    ];
  }
  /** @param {CanvasEdge} edge @param {PointerLike} spot */
  edgeMenu(edge, spot) {
    const route = edge.folio?.route || "curve";
    /** @type {[EdgeRoute, string, string][]} */
    const routes = [["straight", "直线", "fc-route-straight"], ["curve", "曲线", "fc-route-curve"], ["elbow", "折线", "fc-route-elbow"]];
    return [
      [{ label: "反向", icon: "fc-reverse", run: () => this.reverseEdge() }],
      routes.map(([value, label, icon]) => ({
        label: "改为" + label, icon, checked: route === value,
        run: () => this.applyEdge((item) => {
          item.folio.route = value;
          delete item.folio.manualBend;
          delete item.folio.bend;
        }),
      })),
      [{ label: edge.label ? "编辑标签" : "添加标签", icon: "pencil", more: true, run: this.menuPanel(spot, "编辑标签", (el) => this.edgeLabelMenu(el, edge)) }],
      [{ label: "删除连线", icon: "trash-2", key: "Delete", danger: true, run: () => this.remove() }],
    ];
  }
  /** Cards on the clipboard as the canvas copies them, so a paste anywhere brings them back. */
  /** @param {boolean} cut */
  async menuCopy(cut) {
    if (!this.selected.size) return;
    const packet = this.session.doc.fragment(cut ? this.selected : this.expanded(this.selected));
    try {
      await this.dom.defaultView.navigator.clipboard.writeText(packet);
    } catch {
      new Notice("无法写入剪贴板，请使用系统复制快捷键。");
      return;
    }
    if (cut && !this.life.signal.aborted) this.remove();
  }
  /** @param {CanvasNode[]} nodes */
  plainTextOf(nodes) {
    return nodes.map((node) => {
      if (node.type === "file") return "[[" + node.file + "]]";
      if (node.type === "link") return node.url || "";
      if (node.type !== "text") return node.label || "";
      const mm = node.folio?.kind === "mindmap" && readMindmap(node.folio);
      if (mm) {
        /** @type {string[]} */
        const lines = [];
        /** @param {MindmapTopic} topic @param {number} depth */
        const walk = (topic, depth) => {
          lines.push("  ".repeat(depth) + (depth ? "- " : "") + topic.text);
          for (const child of topic.children) walk(child, depth + 1);
        };
        walk(mm.root, 0);
        return lines.join("\n");
      }
      return node.text || "";
    }).filter((text) => text.trim()).join("\n\n");
  }
  /** @param {CanvasNode[]} nodes */
  async copyPlainText(nodes) {
    try {
      await this.dom.defaultView.navigator.clipboard.writeText(this.plainTextOf(nodes));
    } catch {
      new Notice("无法写入剪贴板。");
    }
  }
  /** Several cards to the top (or bottom) of the stack in one step, keeping their order among themselves. */
  /** @param {string[]} ids @param {boolean} front */
  reorderCards(ids, front) {
    const picked = new Set(ids);
    this.commitNodes((d) => {
      const indexes = d.nodes.map((node, i) => node.type === "group" ? -1 : i).filter((i) => i >= 0);
      const cards = indexes.map((i) => d.nodes[i]);
      const moving = cards.filter((node) => picked.has(node.id));
      if (!moving.length) return;
      const rest = cards.filter((node) => !picked.has(node.id));
      const order = front ? [...rest, ...moving] : [...moving, ...rest];
      if (order.every((node, i) => node === cards[i])) return;
      indexes.forEach((index, i) => { d.nodes[index] = order[i]; });
    });
  }
  /** A new text to the right of a card, joined to it by a line, in one step. */
  /** @param {string} id */
  addConnected(id) {
    const node = this.nodes.find((n) => n.id === id);
    if (!node) return;
    const kind = TEXT_CREATE_KINDS.includes(this.prefs.doubleClick) ? this.prefs.doubleClick : "note";
    const fields = this.cardFields(kind);
    const card = {
      id: uid(), ...fields,
      x: this.snap(Math.round(node.x + node.width + 80)),
      y: this.snap(Math.round(node.y + node.height / 2 - fields.height / 2)),
    };
    const edge = this.connectionEdge(uid(), { id, side: "right", t: 0.5 }, { id: card.id, side: "left", t: 0.5 });
    if (isEdgeRoute(this.prefs.edgeRoute)) edge.folio.route = this.prefs.edgeRoute;
    this.commit((d) => {
      (d.nodes ??= []).push(card);
      (d.edges ??= []).push(edge);
    });
    this.select([card.id]);
    this.dom.defaultView.setTimeout(() => this.items.get(card.id)?.ctrl?.edit?.(), 0);
  }
  /** A card out of its container: beside it, the container closing the gap. */
  /** @param {string} id @param {string} columnId */
  moveOutOfColumn(id, columnId) {
    const column = this.nodes.find((n) => n.id === columnId);
    if (!column) return;
    this.commitNodes((d) => {
      const node = d.nodes.find((n) => n.id === id);
      if (!node) return;
      node.x = Math.round(column.x + column.width + 40);
    });
    this.select([id]);
  }
  /** @param {import("obsidian").TFile} file */
  revealFile(file) {
    const explorer = /** @type {ExplorerApp} */ (this.view.app)?.internalPlugins?.getEnabledPluginById?.("file-explorer");
    if (explorer?.revealInFolder) explorer.revealInFolder(file);
    else new Notice("文件列表未启用。");
  }
  /** A text card as a table or a mind map, or a table back to text: the same place, one step. */
  /** @param {string} id @param {string} to */
  convertCard(id, to) {
    const node = this.nodes.find((n) => n.id === id);
    if (!node || node.type !== "text") return;
    const text = node.text || "";
    /** @type {Partial<CanvasNode>} */
    let fields;
    if (to === "table") {
      const lines = text.split(/\r?\n/).filter((line) => line.trim());
      const pipe = lines.length >= 2 && /^\s*\|?\s*:?-{3,}/.test(lines[1]);
      fields = pipe ? { text, folio: { kind: "table" } } : tableFromGrid(lines.map((line) => line.includes("\t")
        ? line.split("\t") : [line.replace(/^\s*(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)/, "")]));
    } else if (to === "mindmap") fields = mindmapFromOutline(text);
    else fields = { text, folio: { kind: "note" } };
    if (to === "table") {
      Object.assign(fields, measureTable(this.world, { ...node, ...fields, width: node.width }));
    }
    this.commitNodes((d) => {
      const target = d.nodes.find((n) => n.id === id);
      if (!target) return;
      const { folio: _vc, ...rest } = fields;
      Object.assign(target, rest);
      const folio = { ...(target.folio || {}) };
      if (to !== "table") delete folio.cellBg;
      if (to !== "mindmap") for (const key of ["mm", "ox", "oy"]) delete folio[key];
      target.folio = { ...folio, ...fields.folio };
    });
    this.select([id]);
  }
  reverseEdge() {
    /** @template T @param {Record<string,T>} object @param {string} a @param {string} b */
    const swap = (object, a, b) => {
      if (!object) return;
      const hasA = a in object, hasB = b in object;
      const va = object[a], vb = object[b];
      delete object[a];
      delete object[b];
      if (hasB) object[a] = vb;
      if (hasA) object[b] = va;
    };
    this.applyEdge((edge) => {
      swap(edge, "fromNode", "toNode");
      swap(edge, "fromSide", "toSide");
      for (const [a, b] of [["from", "to"], ["fromT", "toT"], ["fromTopic", "toTopic"], ["fromFloat", "toFloat"]])
        swap(edge.folio, a, b);
      if (typeof edge.folio.labelT === "number") edge.folio.labelT = Math.round((1 - edge.folio.labelT) * 1000) / 1000;
    });
  }
  /** @param {Point} at */
  async pasteAt(at) {
    const win = this.dom.defaultView;
    const clipboard = win.navigator.clipboard;
    try {
      const data = new win.DataTransfer();
      try {
        for (const entry of await clipboard.read()) {
          for (const type of ["text/plain", "text/html"]) {
            if (entry.types.includes(type) && !data.types.includes(type))
              data.setData(type, await (await entry.getType(type)).text());
          }
          const image = entry.types.find((type) => type.startsWith("image/"));
          if (image) {
            const blob = await entry.getType(image);
            data.items.add(new win.File([blob], "image." + (image.split("/")[1] || "png"), { type: image }));
          }
        }
      } catch {
        data.setData("text/plain", await clipboard.readText());
      }
      if (!this.life.signal.aborted)
        this.clip("paste", new win.ClipboardEvent("paste", { clipboardData: data, cancelable: true }), at);
    } catch {
      if (!this.life.signal.aborted) new Notice("无法读取剪贴板，请使用系统粘贴快捷键。");
    }
  }
  /** @param {Origin} origin */
  menu(origin) {
    const context = !origin.getBoundingClientRect;
    const commands = this.contextCommands();
    this.showPopover(origin, context ? "选区工具" : "更多画布工具", (el) => {
      /** @param {string} label @param {()=>boolean|void|Promise<void>} run @param {string|null} [icon] */
      const act = (label, run, icon) => this.menuChoice(el, label, run, icon);
      if (context && commands.sections.length) {
        for (const command of commands.sections.flat()) {
          if (command.disabled) continue;
          const choice = act(command.label, () => {
            const anchor = this.toolAnchor(command.label);
            if (!anchor && command.openAt) return command.openAt(origin);
            return command.run(anchor || choice);
          });
        }
        return;
      }
      // The creation tools kept off the rail, in the order set in the settings.
      for (const [kind, label, icon] of this.orderedTools().filter(([kind]) => this.toolHidden(kind)))
        act(label, () => { void this.createFromTool(kind); }, icon);
    });
  }
  /** Asks for a web address and adds it as a link card. */
  askLink() {
    /** @param {string} url */
    const addLink = url => this.add({ type: "link", url });
    new (class extends Modal {
      onOpen() {
        this.modalEl.addClass("fc-link-modal");
        this.titleEl.setText("网页链接");
        const form = this.contentEl.createEl("form", { cls: "fc-link-form" });
        const field = form.createDiv({ cls: "fc-link-field" });
        setIcon(field.createSpan({ cls: "fc-link-field-icon" }), "globe");
        const input = field.createEl("input", { type: "text", cls: "fc-link-input", placeholder: "https://example.com" });
        input.setAttribute("aria-label", "网址");
        input.spellcheck = false;
        const hint = form.createDiv({ cls: "fc-link-hint", text: "粘贴或输入网址，省略 https:// 时会自动补上。" });
        const actions = form.createDiv({ cls: "fc-link-actions" });
        actions.createEl("button", { text: "取消", type: "button" }).onclick = () => this.close();
        actions.createEl("button", { text: "添加", type: "submit", cls: "mod-cta" });
        input.oninput = () => {
          input.removeAttribute("aria-invalid");
          field.removeClass("is-invalid");
          hint.removeClass("is-error");
          hint.setText("粘贴或输入网址，省略 https:// 时会自动补上。");
        };
        form.onsubmit = (event) => {
          event.preventDefault();
          const text = input.value.trim();
          try {
            const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : "https://" + text);
            if (!["https:", "http:"].includes(url.protocol) || !url.hostname.includes(".")) throw Error();
            addLink(url.href);
            this.close();
          } catch {
            input.setAttribute("aria-invalid", "true");
            field.addClass("is-invalid");
            hint.addClass("is-error");
            hint.setText("请输入完整的网址，例如 example.com 或 https://example.com");
            input.focus();
          }
        };
        input.focus();
      }
    })(this.view.app).open();
    }
  /** The creation tools in the order chosen in the settings; tools not listed keep their place after. */
  orderedTools() {
    const order = Array.isArray(this.prefs.toolOrder) ? this.prefs.toolOrder : [];
    /** @param {string} kind */
    const rank = (kind) => { const i = order.indexOf(kind); return i < 0 ? order.length + creationTools.findIndex(([k]) => k === kind) : i; };
    return [...creationTools].sort(([a], [b]) => rank(a) - rank(b));
  }
  /** @param {string} kind */
  toolHidden(kind) {
    return (Array.isArray(this.prefs.hiddenTools) ? this.prefs.hiddenTools : MORE_TOOLS).includes(kind);
  }
  /** A creation tool chosen from a menu: a card at the centre of the view, or the picker it needs. */
  /** @param {string} kind */
  createFromTool(kind) {
    if (kind === "file") return this.pickVaultFile().then((path) => path && this.add({ type: "file", file: path }));
    if (kind === "link") return this.askLink();
    this.add(kind);
  }
  /** @param {HTMLElement} parent @param {string} label @param {()=>boolean|void|Promise<void>} run @param {string|null} [icon] */
  menuChoice(parent, label, run, icon = null) {
    const button = parent.createEl("button", { type: "button", cls: "fc-menu-choice" });
    if (icon) {
      button.classList.add("has-icon");
      toolIcon(button, icon);
    }
    button.createSpan({ text: label });
    button.onclick = () => {
      this.closePopover(true);
      void run();
    };
    return button;
  }
  /** @param {string} label @param {string} icon @param {BuildMenu} build @param {boolean} [disabled] */
  popupTool(label, icon, build, disabled = false) {
    /** @param {Origin} anchor */
    const openAt = anchor => this.showPopover(anchor, label, build);
    return { label, icon, popup: true, disabled, run: openAt, openAt };
  }
  /** @returns {{ mode: string, sections: (ToolCommand & {openAt?:(anchor:Origin)=>void})[][] }} */
  contextCommands() {
    const createCopy = { label: "建副本", icon: "copy", run: () => this.duplicate() };
    /** @param {string} label */
    const erase = (label) => ({
      label, icon: "trash-2", run: () => this.remove(), compact: true, danger: true,
    });
    const connect = { label: "连线", icon: "fc-connect", run: () => this.connectSelection() };
    const edge = this.activeEdge && allEdges(this.data).find((item) => item.id === this.activeEdge);
    if (edge) {
      return {
        mode: "edge",
        sections: [[
          this.popupTool("连线路径", "spline", (el) => this.routeMenu(el)),
          this.popupTool("线条样式", "sliders-horizontal", (el) => this.styleMenu(el, edge)),
          this.popupTool("编辑标签", "pencil", (el) => this.edgeLabelMenu(el, edge)),
        ], [erase("删除连线")]],
      };
    }
    if (this.selected.size > 1) {
      const count = this.selectionRoots().length;
      return {
        mode: "multiple",
        sections: [[
          this.popupTool("对齐", "align-horizontal-justify-start", (el) => this.arrangeMenu(el, false), count < 2),
          this.popupTool("分布", "align-horizontal-distribute-center", (el) => this.arrangeMenu(el, true), count < 3),
          this.popupTool("排列", "layout-grid", el => this.arrangePanel(el), count < 2),
          { label: "群组", icon: "fc-group", run: () => this.group() },
        ], [
          this.popupTool("批量改色", "palette", el => this.batchColors(el)),
          ...(this.selected.size === 2 ? [connect] : []),
        ], [
          this.popupTool("统一尺寸", "scaling", (el) => this.geometryMenu(el, [...this.selected])),
          createCopy,
          erase("删除选中对象"),
        ]],
      };
    }
    const item = this.items.get([...this.selected][0]);
    if (!item) return { mode: "", sections: [] };
    /** @type {ToolCommand[]} */
    const tools = (item.ctrl?.getTools?.() ?? []).map((command) => ({
      ...command,
      run: (anchor) => {
        this.closePopover();
        void command.run(anchor);
      },
    }));
    // Every card's toolbar has the same three parts: its own tools; the shared look (text, colour,
    // border) and connecting; then layers and size, a copy and delete.
    return {
      mode: "single",
      sections: [
        tools.filter((command) => command.part !== "style"),
        [...tools.filter((command) => command.part === "style"), connect],
        [
          this.popupTool("图层与尺寸", "layers", (el) => this.geometryMenu(el, [item.node.id])),
          createCopy,
          erase("删除卡片"),
        ],
      ].filter((section) => section.length),
    };
  }
  /** @param {HTMLElement} el @param {boolean} distribute */
  arrangeMenu(el, distribute) {
    /** @type {[string,"x"|"y",number?][]} */
    const choices = distribute ? [
      ["水平分布", "x"], ["垂直分布", "y"],
    ] : [
      ["左对齐", "x", 0], ["水平居中", "x", 0.5], ["右对齐", "x", 1],
      ["顶端对齐", "y", 0], ["垂直居中", "y", 0.5], ["底端对齐", "y", 1],
    ];
    const rows = distribute ? [choices] : [choices.slice(0, 3), choices.slice(3)];
    rows.forEach((row, index) => optionStrip(el, {
      title: distribute ? "分布" : index ? "纵向" : "横向",
      options: row.map(([label, axis, fraction]) => ({
        value: label, label, art: distribute ? art.distribute(axis) : art.align(axis, fraction ?? 0),
      })),
      onChange: (label) => {
        const [, axis, fraction] = /** @type {[string,"x"|"y",number?]} */ (row.find(([name]) => name === label));
        this.closePopover(true);
        this.arrange(distribute, axis, fraction);
        return false;
      },
    }));
  }
  /** @param {(edge:EditableEdge)=>void} patch */
  applyEdge(patch) {
    this.commit((d) => {
      const edge = allEdges(d).find((item) => item.id === this.activeEdge);
      if (!edge) return;
      edge.folio = { ...edge.folio };
      patch(/** @type {EditableEdge} */ (edge));
    });
  }
  /** @param {HTMLElement} el */
  routeMenu(el) {
    /** @param {EditableEdge} edge */
    const reset = (edge) => {
      delete edge.folio.manualBend;
      delete edge.folio.bend;
    };
    const edge = allEdges(this.data).find((item) => item.id === this.activeEdge);
    optionStrip(el, {
      title: "路径", field: "route", value: edge?.folio?.route || "", tiles: true,
      options: [["straight", "直线"], ["curve", "曲线"], ["elbow", "折线"]]
        .map(([value, label]) => ({ value, label, art: art.route(value), text: label })),
      onChange: (route) => this.applyEdge((item) => {
        if (!isEdgeRoute(route)) return;
        item.folio.route = route;
        reset(item);
      }),
    });
    optionStrip(el, {
      options: [{ value: "reset", label: "复位弯折", art: art.resetBend(), text: "复位弯折" }],
      onChange: () => { this.applyEdge(reset); return false; },
    });
  }
  /** @param {HTMLElement} el @param {CanvasEdge} edge */
  styleMenu(el, edge) {
    /** @param {string} label */
    const part = (label) => {
      const section = el.createDiv({ cls: "fc-popover-part" });
      section.createDiv({ cls: "fc-popover-caption", text: label });
      return section;
    };
    const colors = part("颜色").createDiv({ cls: "fc-edge-swatches" });
    /** @type {[HTMLButtonElement,string][]} */
    const swatches = [];
    /** @param {string} color @param {string} [palette] */
    const colorKey = (color, palette) => (color || "") + "|" + (palette === "light" && /^[1-6]$/.test(color) ? "light" : "");
    /** @param {string} key */
    const markColor = (key) => {
      for (const [button, value] of swatches) button.setAttribute("aria-pressed", String(value === key));
    };
    /** @param {string} palette @param {string[]} names @param {string[]} values */
    const addColors = (palette, names, values) => {
      for (const [i, name] of names.entries()) {
        const color = i === 6 ? "#595959" : String(i + 1);
        const key = colorKey(color, palette);
        const button = colors.createEl("button", { cls: "fc-menu-choice", type: "button" });
        button.setAttribute("aria-label", name);
        button.style.setProperty("--fc-line-swatch", values[i]);
        button.onclick = () => {
          this.applyEdge((item) => {
            item.color = color;
            if (palette === "light") item.folio.palette = "light";
            else delete item.folio.palette;
          });
          markColor(key);
        };
        swatches.push([button, key]);
      }
    };
    addColors("light", ["白", "灰", "雾蓝", "鼠尾草绿", "灰紫", "暖沙", "石墨灰"], inks);
    addColors("classic", ["红", "橙", "黄", "绿", "青", "紫"], classic);
    markColor(colorKey(edge.color ?? "", edge.folio?.palette));
    const line = part("线条");
    optionStrip(line, {
      title: "粗细", field: "edgeWidth", value: edge.folio?.width ?? 2,
      options: [1, 2, 3, 4, 6].map((width) => ({ value: width, label: width + " px", art: art.weight(width) })),
      onChange: (width) => this.applyEdge((item) => { item.folio.width = width; }),
    });
    optionStrip(line, {
      title: "线型", field: "edgeDash", value: edge.folio?.dash ? "dashed" : "solid",
      options: [["solid", "实线"], ["dashed", "虚线"]].map(([value, label]) => ({ value, label, art: art.dash(value === "dashed") })),
      onChange: (value) => this.applyEdge((item) => {
        if (value === "dashed") item.folio.dash = true;
        else delete item.folio.dash;
      }),
    });
    const arrows = `${(edge.fromEnd ?? "none") === "arrow" ? 1 : 0}${(edge.toEnd ?? "arrow") === "arrow" ? 1 : 0}`;
    optionStrip(line, {
      title: "箭头", field: "edgeArrows", value: arrows,
      options: [["00", "无箭头"], ["01", "终点箭头"], ["10", "起点箭头"], ["11", "双向箭头"]]
        .map(([value, label]) => ({ value, label, art: art.arrows(value[0] === "1", value[1] === "1") })),
      onChange: (value) => this.applyEdge((item) => {
        item.fromEnd = value[0] === "1" ? "arrow" : "none";
        item.toEnd = value[1] === "1" ? "arrow" : "none";
      }),
    });
  }
  /** @param {HTMLElement} el @param {CanvasEdge} selected */
  edgeLabelMenu(el, selected) {
    const form = el.createEl("form", { cls: "fc-tool-form" });
    const label = form.createEl("label", { text: "连线标签" });
    const input = label.createEl("input", { type: "text" });
    input.value = selected.label || "";
    form.createEl("button", { type: "submit", text: "应用" });
    form.onsubmit = (e) => {
      e.preventDefault();
      this.closePopover(true);
      if (input.value === (selected.label || "")) return;
      this.commit((d) => {
        const edge = allEdges(d).find((item) => item.id === selected.id);
        if (edge && input.value) edge.label = input.value;
        else if (edge) delete edge.label;
      });
    };
  }
  /** @param {HTMLElement} el @param {string[]} ids */
  geometryMenu(el, ids) {
    const selected = new Set(ids);
    const nodes = this.nodes.filter((node) => selected.has(node.id));
    if (!nodes.length) return;
    const [node] = nodes;
    const single = nodes.length === 1;
    const form = el.createEl("form", { cls: "fc-tool-form fc-dimension-form" });
    /** @param {string} caption @param {keyof Rect} key @param {number} min */
    const inputFor = (caption, key, min) => {
      const label = form.createEl("label", { text: caption });
      const field = label.createEl("input", { type: "number" });
      if (nodes.every((item) => item[key] === node[key])) field.value = String(node[key]);
      else field.placeholder = "保持各自尺寸";
      field.min = String(min);
      field.step = "any";
      field.required = single;
      return field;
    };
    const width = inputFor("宽度", "width", 45);
    const height = inputFor("高度", "height", 30);
    form.createEl("button", { type: "submit", text: "应用" });
    const fit = this.menuChoice(el, "适应内容大小", () => this.fitSelectedToContent(ids), "fc-fit-content");
    fit.classList.add("fc-fit-content-choice");
    const combo = this.shortcuts.get("fit-content");
    if (combo) fit.createSpan({ cls: "fc-menu-key", text: formatCombo(combo) });
    form.onsubmit = (e) => {
      e.preventDefault();
      if (!form.reportValidity()) return;
      /** @type {Partial<CanvasNode>} */
      const fields = {};
      if (width.value !== "") fields.width = width.valueAsNumber;
      if (height.value !== "") fields.height = height.valueAsNumber;
      this.closePopover(true);
      if (!Object.keys(fields).length) return;
      if (single) this.patch(node.id, fields);
      else this.commitNodes((d) => {
        const resized = new Set();
        for (const item of d.nodes) {
          if (!selected.has(item.id) || Object.entries(fields).every(([k, value]) => item[k] === value)) continue;
          Object.assign(item, fields);
          resized.add(item.id);
        }
        fitGroups(this.nodes, d.nodes, layoutColumns(this.nodes, d.nodes, resized));
      });
    };
    // Top-level node order controls stacking for cards. Columns use order for ownership.
    if (single && node.type !== "group") {
      optionStrip(el, {
        title: "图层", tiles: true,
        options: [["front", "置顶"], ["back", "置底"]].map(([value, label]) => ({ value, label, art: art.layer(value === "front"), text: label })),
        onChange: (value) => {
          this.closePopover(true);
          this.reorderCard(node.id, value === "front");
          return false;
        },
      });
    }
  }
  /** @param {string} id @param {boolean} front */
  reorderCard(id, front) {
    this.commitNodes((d) => {
      const indexes = d.nodes.map((node, i) => node.type === "group" ? -1 : i).filter((i) => i >= 0);
      const cards = indexes.map((i) => d.nodes[i]);
      const at = cards.findIndex((node) => node.id === id);
      if (at < 0 || at === (front ? cards.length - 1 : 0)) return;
      const [card] = cards.splice(at, 1);
      if (front) cards.push(card);
      else cards.unshift(card);
      indexes.forEach((index, i) => { d.nodes[index] = cards[i]; });
    });
  }
  hasEditor() {
    return [...this.items.values()].some(
      (v) =>
        v.ctrl?.isEditing?.() ||
        v.body.querySelector(
          "textarea:focus,input:focus,[contenteditable=true]:focus",
        ),
    );
  }
  finishEditors() {
    for (const v of this.items.values()) v.ctrl?.finish?.();
    if (
      isInput(this.dom.activeElement) &&
      this.host.contains(this.dom.activeElement)
    )
      /** @type {HTMLElement} */ (this.dom.activeElement).blur();
  }
  destroy() {
    this.hideTooltip?.();
    this.finishCrop(false);
    this.closeViewer();
    window.clearTimeout(this.zoomTimer);
    window.clearTimeout(this.zoomLinesTimer);
    this.life.abort();
    this.closeToolMenus();
    this.endGesture?.();
    this.resizeObs.disconnect();
    this.map.destroy();
    for (const v of this.items.values()) v.ctrl?.dispose?.();
    this.host.replaceChildren();
  }
}
export { Board, arrangeCommands, backgroundStrip, boardShortcuts, DEFAULT_PREFERENCES, MORE_TOOLS, TEXT_CREATE_KINDS, creationTools, toolIcon };
