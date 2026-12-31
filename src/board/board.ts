import { t } from "../i18n/index.ts";
import { Notice } from "obsidian";
import { isBlankText } from "../cards/appearance.ts";
import { renderCard } from "../cards/render.ts";
import { renderTable } from "../cards/table/editor.ts";
import { columnContents, columnHeader, layoutColumns } from "../layout/columns.ts";
import { topicJoins } from "../cards/mindmap/joins.ts";
import { spanOut } from "../layout/geometry.ts";
import { fitGroups, groupMembers, titleRoom } from "../layout/groups.ts";
import { type ShapeGeometry as Route, routeEdges } from "../layout/routing.ts";
import { isVaultFile, fitSize, measureMedia, mediaKind } from "../media/attachments.ts";
import type { Box, CardData, TextKind, CanvasData, CanvasEdge, CanvasNode, Flip, Point, Rect } from "../types/canvas.ts";
import type { PatchOptions, PointerLike, ToolCommand } from "../types/card.ts";
import type { EditOptions } from "../core/document.ts";
import type { ViewDocument } from "../types/host.ts";
import type { Preferences } from "../types/preferences.ts";
import * as arrangement from "./arrangement.ts";
import * as camera from "./camera.ts";
import * as clipboard from "./clipboard.ts";
import {
  type BuildMenu, type CanvasWithNodes, type CardConnection, type CardFields, type CardSeed,
  type Connection, type DragApp, type EditableEdge, type ExplorerApp, type FragmentParser, type Origin,
  type PinnedConnection, type Popover, type TrackPointer, type Viewport, DEFAULT_PREFERENCES,
  LIVE_ZOOM, TEXT_CREATE_KINDS, TEXT_FIT_KINDS, allEdges, canScrollWithin, scrollsAlong, clamp,
  creationTools, extent, hasNodeList, isInput, matchesSearch, noteAt, placementType, svg, toolIcon, toolLayout,
  toolLabels, uid,
} from "./common.ts";
import * as creation from "./creation.ts";
import * as drawing from "./drawing.ts";
import * as edgesModule from "./edges.ts";
import * as filesModule from "./files.ts";
import * as links from "./links.ts";
import * as gestures from "./gestures.ts";
import * as menus from "./menus.ts";
import { mountMinimap } from "./minimap.ts";
import { applyCanvasTheme, clearCanvasTheme } from "./theme-scope.ts";
import { mountTooltips } from "../ui/tooltip.ts";
import * as selection from "./selection.ts";
import { formatCombo, resolveShortcuts } from "./shortcuts.ts";
import * as grid from "./grid.ts";
import * as sizing from "./sizing.ts";
import * as toolbarModule from "./toolbar.ts";

type CropState = {
  id: string;
  node: CanvasNode;
  box: {
    x: number;
    y: number;
    w: number;
    h: number;
  };
  flip: Flip;
  whole: Box;
  frame: Box;
  start: Box;
  ratio: number;
  cleanup?: (() => void) | undefined;
  layer?: HTMLElement;
  seen?: {
    shown: Box;
    crop: Box;
  };
};

// Keep method entry points on Board so callbacks and host integrations share one owner.
// Feature modules borrow this instance and use its existing commit and cleanup paths.
class Board {
  declare toolKeyButtons?: Map<string, { button: HTMLButtonElement, label: string }>;
  declare localPrefs?: Preferences;
  declare edgeDom?: Map<string, { look: string, g: SVGGElement }>;
  declare arrangeSeed?: number;
  declare cropping?: CropState | null;
  /** The last wheel turn landed on a picked card at the end of its content: the board stays put. */
  wheelHeld = false;
  declare viewer?: { layer: HTMLDivElement; zoom: (factor: number) => void; fit: () => void; } | null;
  declare lastArrange?: { command: string; key: string; reversed: boolean; };
  declare host: HTMLElement;
  declare session: import("../core/session.ts").FileSession;
  declare view: import("../types/host.ts").BoardView;
  declare dom: ViewDocument;
  declare items: Map<string, import("../types/card.ts").BoardItem>;
  declare camera: { x: number; y: number; z: number; };
  declare routes: ReturnType<typeof routeEdges>;
  declare life: AbortController;
  /** The connection picked last: with several picked, the one the toolbar goes by. */
  declare activeEdge: string | null;
  /** Every picked connection. */
  declare pickedEdges: Set<string>;
  declare penMode: boolean;
  declare connecting: boolean;
  declare pen: { mode: string; color: string; width: number; };
  declare stage: HTMLDivElement;
  declare toolbar: HTMLDivElement;
  declare world: HTMLDivElement;
  declare edgeLayer: SVGSVGElement;
  declare handles: SVGSVGElement;
  declare connectionLayer: SVGSVGElement;
  declare connectionPreview: SVGPathElement;
  declare connectionPin: SVGCircleElement;
  declare columnDropMark: HTMLDivElement;
  declare columnHint: HTMLDivElement;
  declare columnPlus: HTMLButtonElement;
  declare resizeFrame: HTMLDivElement;
  declare connectDots: HTMLDivElement;
  declare connectDot: HTMLDivElement;
  declare placePreview: HTMLDivElement;
  declare contextToolbar: HTMLDivElement;
  declare creationButtons: Map<string, HTMLButtonElement>;
  declare penButton: HTMLButtonElement;
  declare groupButton: HTMLButtonElement;
  declare connectButton: HTMLButtonElement;
  declare moreButton: HTMLButtonElement;
  declare mapPanel: HTMLDivElement;
  declare viewTools: HTMLDivElement;
  declare zoomValue: HTMLSpanElement;
  declare status: HTMLSpanElement;
  declare penDock: HTMLDivElement;
  declare searchPanel: HTMLDivElement;
  declare searchInput: HTMLInputElement;
  declare searchCounter: HTMLSpanElement;
  declare searchResults: CanvasNode[];
  declare connectionPress: { id: number; x: number; y: number } | null;
  declare space: boolean;
  declare map: ReturnType<typeof mountMinimap>;
  declare resizeObs: ResizeObserver;
  /** Follows Obsidian switching between light and dark. */
  declare themeObs: MutationObserver;
  declare hideTooltip?: (() => void);
  declare resolvedFor?: Record<string, string>;
  declare resolvedShortcuts?: Map<string, string>;
  declare searchActive?: string | null;
  declare popover?: Popover | null;
  declare pendingViewport?: Viewport | null;
  /** The stage's last usable size: a hidden tab has none, and its view is still worth saving. */
  stageSize = { width: 0, height: 0 };
  /** The view the board opened with, until it is used: the pane may still be taking its final size. */
  opening: { view: Viewport | null; x: number; y: number; z: number } | null = null;
  declare fitted?: boolean;
  declare groundPainted?: string;
  declare gridPainted?: { size: string; position: string; };
  declare zoomTimer?: number;
  declare lastZoomAt?: number;
  declare liveZoomed?: boolean;
  declare appliedZoom?: number;
  declare transientText?: { id: string; depth: number } | null;
  declare routedKey?: string | null;
  declare routedNodes?: CanvasNode[];
  declare routedData?: CanvasData;
  declare routedDuringGesture?: boolean;
  declare gesture?: boolean;
  cardDraggedInClickSeries = false;
  declare endGesture?: (() => void) | null;
  declare hoverPort?: Connection | null;
  declare placement?: { kind: string; anchor: HTMLElement; fields: CardFields; } | null;
  declare columnPlusSlot?: { index: number; y: number; preceding: number; column: CanvasNode; } | null;
  declare connectionStart?: Connection | null;
  declare penSketch?: string | null;
  declare penTarget?: string | null;
  declare connectionClick?: boolean;
  declare selected: Set<string>;

  constructor(host: HTMLElement, session: import("../core/session.ts").FileSession, view: import("../types/host.ts").BoardView) {
    this.host = host;
    this.session = session;
    this.view = view;
    this.dom = (host.ownerDocument as ViewDocument);
    this.items = new Map();
    this.selected = new Set();
    this.camera = { x: 0, y: 0, z: 1 };
    this.routes = new Map();
    this.life = new this.dom.defaultView.AbortController();
    this.activeEdge = null;
    this.pickedEdges = new Set();
    this.penMode = false;
    this.connecting = false;
    this.pen = { mode: "pen", color: this.prefs.cardDefaults?.drawing?.ink ?? "", width: 4 };
    this.stage = host.createDiv({ cls: "fc-stage" });
    this.stage.tabIndex = 0;
    this.toolbar = this.stage.createDiv({ cls: "fc-tools" });
    this.toolbar.setAttribute("role", "toolbar");
    this.toolbar.setAttribute("aria-label", t("board.canvasTools"));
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
    // A picked container offers to add text: resting on a gap between its cards, above the first,
    // or below the last shows an insertion line with a round + kept inside the container frame.
    this.columnHint = this.world.createDiv({ cls: "fc-column-hint" });
    this.columnHint.hidden = true;
    this.columnPlus = this.world.createEl("button", { cls: "fc-column-plus", attr: { type: "button", "aria-label": t("board.addTextHere"), "data-canvas-control": "true" } });
    toolIcon(this.columnPlus, "plus");
    this.columnPlus.hidden = true;
    this.columnPlus.addEventListener("pointerdown", (e) => { e.stopPropagation(); e.preventDefault(); });
    this.columnPlus.addEventListener("dblclick", (e) => e.stopPropagation());
    this.columnPlus.addEventListener("click", (e) => {
      e.stopPropagation();
      const slot = this.columnPlusSlot;
      this.hideColumnHint();
      if (!slot) return;
      this.insertColumnText(slot.column.id, slot.index);
    });
    this.bind(this.stage, "pointermove", (e) => this.paintColumnHint(e));
    this.bind(this.stage, "pointerdown", (e) => { if (!this.columnPlus.contains((e.target as Node | null))) this.hideColumnHint(); }, { capture: true });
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
    this.contextToolbar.setAttribute("aria-label", t("board.selectionTools"));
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
    this.searchResults = [];
    this.hideTooltip = mountTooltips(host, {
      signal: this.life.signal,
      menu: () => this.popover?.el,
      busy: () => this.penMode || this.connecting || !!this.placement,
    });
    this.applyPreferences();
    for (const toolbar of [this.toolbar, this.viewTools, this.contextToolbar]) {
      this.bind(toolbar, "keydown", (e) => this.toolbarKeys(toolbar, e));
      this.bind(toolbar, "scroll", () => this.closeToolMenus());
    }
    this.bind(this.dom, "pointerdown", (e) => {
      const p = this.popover;
      if (p && !p.el.contains((e.target as Node | null)) && !p.anchor?.contains((e.target as Node | null)))
        this.closePopover();
    }, { capture: true });
    this.bind(this.dom, "keydown", (e) => {
      if (e.key !== "Escape" || !this.popover) return;
      const { el } = this.popover;
      if (!this.host.contains((e.target as Node | null)) && !el.contains((e.target as Node | null))) return;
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
      if (e.defaultPrevented || this.isCanvasTool((e.target)) || (e.target as Element).closest(".fc-frame,.fc-edges")) return;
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
    this.bind(this.stage, "mousedown", (e) => {
      // MouseEvent.detail identifies the start of a new native click series.
      if (e.button === 0 && e.detail === 1) this.cardDraggedInClickSeries = false;
    }, { capture: true });
    this.bind(this.stage, "dblclick", (e) => {
      if (this.cardDraggedInClickSeries || this.connecting || this.connectionClick || this.penMode || this.placement) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (this.columnDoubleClick(e)) return;
      this.pickOnDoubleClick(e);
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
      if (!this.stage.contains((e.relatedTarget as Node | null))) this.placePreview.hidden = true;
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
      const drag = (this.view.app as DragApp)?.dragManager?.draggable;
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
        void this.addFileReference(file.path, this.point(e), link[2]);
      } else if (/^https?:\/\//i.test(uri)) {
        e.preventDefault();
        links.addLink(this, uri.split(/\r?\n/)[0], this.point(e));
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
        if (!zooming && this.wheelStaysInside(e.target as Element | null, dx, dy)) return;
        e.preventDefault();
        if (!zooming && this.wheelHeld) return;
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
    for (const name of (["copy", "cut", "paste"] as const))
      this.bind(this.stage, name, (e) => this.clip(name, e));
    this.map = mountMinimap(this.mapPanel, {
      getNodes: () => this.nodes,
      getView: () => this.viewport(),
      setCenter: (x, y) => this.center(x, y),
    });
    this.resizeObs = new ResizeObserver(() => {
      const { clientWidth: width, clientHeight: height } = this.stage;
      const resized = width !== this.stageSize.width || height !== this.stageSize.height;
      if (!this.fitted) this.openView();
      else if (width >= 50 && height >= 50) {
        if (resized) this.settleOpening();
        this.stageSize = { width, height };
        if (!this.mapPanel.hidden) this.map.update();
        this.positionContext();
        this.positionPopover();
        this.positionPenDock();
      }
    });
    this.resizeObs.observe(this.stage);
    this.themeObs = new MutationObserver(() => applyCanvasTheme(this.host, this.prefs.canvasTheme));
    this.themeObs.observe(this.dom.body, { attributes: true, attributeFilter: ["class"] });
    for (const name of (["pointerdown", "wheel", "keydown"] as const))
      this.bind(this.host, name, () => { this.opening = null; }, { capture: true, passive: true });
    this.refresh();
    this.openView();
  }
  bind<K extends keyof HTMLElementEventMap>(el: EventTarget, type: K, fn: (event:HTMLElementEventMap[K])=>void, opts: AddEventListenerOptions = {}) {
    el.addEventListener(type, (fn as EventListener), { ...opts, signal: this.life.signal });
  }
  mountToolbar() {
    return toolbarModule.mountToolbar(this);
  }
  addTool(parent: HTMLElement, command: ToolCommand) {
    return toolbarModule.addTool(this, parent, command);
  }
  /** The tooltip names the tool's key; the accessible name stays the plain label. */
  showToolKey(button: HTMLButtonElement, label: string, tool: string) {
    (this.toolKeyButtons ??= new Map<string, { button: HTMLButtonElement, label: string }>()).set(tool, { button, label });
    this.paintToolKey(tool);
  }
  paintToolKey(tool: string) {
    const entry = this.toolKeyButtons?.get(tool);
    if (!entry) return;
    const combo = this.shortcuts.get("tool-" + tool);
    // The key shows in the button's tooltip (see ui/tooltip.ts).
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
      this.resolvedFor = own;
      this.resolvedShortcuts = resolveShortcuts(own);
    }
    return this.resolvedShortcuts;
  }
  runShortcut(id: string) {
    return toolbarModule.runShortcut(this, id);
  }
  /** A tool's letter key: the same as pressing its toolbar button. */
  useToolKey(tool: string) {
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
    if (anchor) this.startPlacement(tool, toolLabels()[tool], anchor);
  }
  bindTool(button: HTMLButtonElement, options: ToolCommand) {
    return toolbarModule.bindTool(this, button, options);
  }
  toolbarKeys(toolbar: HTMLElement, e: KeyboardEvent) {
    const arrows = toolbar === this.toolbar ? ["ArrowUp", "ArrowDown"] : ["ArrowLeft", "ArrowRight"];
    if (![...arrows, "Home", "End"].includes(e.key) || e.altKey || e.metaKey || e.ctrlKey) return;
    const buttons = ([...toolbar.querySelectorAll("button:not(:disabled)")] as HTMLButtonElement[]);
    const current = (buttons as readonly (EventTarget | null)[]).indexOf(e.target);
    if (current < 0) return;
    const next = e.key === "Home" ? 0 : e.key === "End" ? buttons.length - 1
      : (current + buttons.length + (e.key === arrows[0] ? -1 : 1)) % buttons.length;
    e.preventDefault();
    e.stopPropagation();
    buttons[next].focus();
  }
  zoomBy(factor: number) {
    const { x, y, width, height } = this.viewport();
    this.camera.z = clamp(this.camera.z * factor, 0.04, 8);
    this.center(x + width / 2, y + height / 2);
  }
  mountSearch(corner: HTMLElement, viewTools: HTMLElement) {
    return toolbarModule.mountSearch(this, corner, viewTools);
  }
  openSearch() {
    this.searchPanel.hidden = false;
    this.updateSearch();
    this.searchInput.focus({ preventScroll: true });
    this.searchInput.select();
  }
  closeSearch() {
    this.searchPanel.hidden = true;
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
  navigateSearch(delta: number) {
    const matches = this.searchResults;
    if (!matches.length) return;
    const index = matches.findIndex(n => n.id === this.searchActive);
    const n = matches[(matches.length + (index < 0 && delta < 0 ? 0 : index) + delta) % matches.length];
    this.searchActive = n.id;
    this.updateSearch();
    this.center(n.x + n.width / 2, n.y + n.height / 2);
  }
  toolAnchor(action: string) {
    if (this.contextToolbar.hidden) return null;
    return [...this.contextToolbar.querySelectorAll("button")]
      .find((button) => button.dataset.action === action) || null;
  }
  renderContext() {
    return toolbarModule.renderContext(this);
  }
  positionContext() {
    return toolbarModule.positionContext(this);
  }
  edgeToolbarPosition(nominal: Point, alternatives: Point[], width: number, height: number, route: Route | null = null, place: (x:number,y:number)=>Point = (a, b) => ({ x: a, y: b })) {
    return toolbarModule.edgeToolbarPosition(this, nominal, alternatives, width, height, route, place);
  }
  closePopover(restoreFocus = false) {
    if (!this.popover) return;
    const { el, anchor } = this.popover;
    this.popover.restore?.();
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
  showPopover(origin: Origin, label: string, build: BuildMenu) {
    return toolbarModule.showPopover(this, origin, label, build);
  }
  positionPopover() {
    return toolbarModule.positionPopover(this);
  }
  get data() {
    return this.session.doc.data;
  }
  get nodes(): import("../types/canvas.ts").CanvasNode[] {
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
  /** The strip of the stage the tool rail covers on its side, in screen pixels. */
  railInsets() {
    const insets = { left: 0, right: 0, top: 0, bottom: 0 };
    const bar = this.toolbar;
    if (!bar || bar.hidden || !bar.offsetWidth || !bar.offsetHeight) return insets;
    const stage = this.stage.getBoundingClientRect(), rail = bar.getBoundingClientRect();
    const side = bar.dataset.side || "right";
    if (side === "right") insets.right = Math.max(0, stage.right - rail.left);
    else if (side === "bottom") insets.bottom = Math.max(0, stage.bottom - rail.top);
    else if (side === "left") insets.left = Math.max(0, rail.right - stage.left);
    else if (side === "top") insets.top = Math.max(0, rail.bottom - stage.top);
    return insets;
  }
  /** The view less the strip under the tool rail: where content can be seen whole. */
  openViewport() {
    const view = this.viewport(), z = this.camera.z;
    const { left, right, top, bottom } = this.railInsets();
    return { x: view.x + left / z, y: view.y + top / z, width: view.width - (left + right) / z, height: view.height - (top + bottom) / z };
  }
  /** The centre and zoom on screen, or last on screen while the tab is hidden. */
  viewState(): Viewport | null {
    if (this.pendingViewport) return this.pendingViewport;
    const { width, height } = this.stageSize;
    if (!this.fitted || !width || !height) return null;
    const { x, y, z } = this.camera;
    return { centerX: (width / 2 - x) / z, centerY: (height / 2 - y) / z, zoom: z };
  }
  /** Opens on `view`, or on every card. */
  openView(view: Viewport | null = this.pendingViewport ?? null) {
    if (view) this.restoreViewport(view);
    else this.fit();
    this.opening = this.fitted ? { view, ...this.camera } : null;
  }
  /** A pane that changes size before the board is used opens again in its new size. */
  settleOpening() {
    const opening = this.opening;
    if (!opening) return;
    const { x, y, z } = this.camera;
    if (opening.x === x && opening.y === y && opening.z === z) this.openView(opening.view);
    else this.opening = null;
  }
  center(x: number, y: number) {
    this.camera.x = this.stage.clientWidth / 2 - x * this.camera.z;
    this.camera.y = this.stage.clientHeight / 2 - y * this.camera.z;
    this.transform();
  }
  restoreViewport(view: Viewport) {
    if (this.stage.clientWidth < 50 || this.stage.clientHeight < 50) {
      this.pendingViewport = view;
      this.fitted = false;
      return;
    }
    this.pendingViewport = null;
    this.stageSize = { width: this.stage.clientWidth, height: this.stage.clientHeight };
    this.camera.z = view.zoom;
    this.center(view.centerX, view.centerY);
    this.fitted = true;
  }
  fit(nodes: CanvasNode[] = this.nodes) {
    return camera.fit(this, nodes);
  }
  fitSelection() {
    if (this.selected.size) this.fit(this.nodes.filter(node => this.selected.has(node.id)));
  }
  get prefs(): Preferences {
    return this.view.preferences || (this.localPrefs ??= { ...DEFAULT_PREFERENCES });
  }
  setPreference<K extends keyof Preferences>(key: K, value: Preferences[K]) {
    if (this.prefs[key] === value) return;
    this.prefs[key] = value;
    this.view.savePreferences?.();
    this.applyPreferences();
  }
  applyPreferences() {
    return camera.applyPreferences(this);
  }
  get gridSize() {
    const size = Number(this.prefs.gridSize);
    return size >= 4 && size <= 200 ? size : DEFAULT_PREFERENCES.gridSize;
  }
  /** The step cards snap to: 0 with snapping off. */
  get gridStep() {
    return this.prefs.snap ? this.gridSize : 0;
  }
  /** Lays out the containers the changed cards are in; with snapping on their edges keep to the grid. */
  layoutColumns(before: CanvasNode[], after: CanvasNode[], ids: Iterable<string>, options: Parameters<typeof layoutColumns>[3] = {}) {
    return layoutColumns(before, after, ids, { grid: this.gridStep, ...options });
  }
  /** Fits the groups around the changed cards; with snapping on their edges keep to the grid. */
  fitGroups(before: CanvasNode[], after: CanvasNode[], ids: Iterable<string>, options: Parameters<typeof fitGroups>[3] = {}) {
    return fitGroups(before, after, ids, { grid: this.gridStep, ...options });
  }
  /** A board coordinate on the grid when snapping is on: the grid that is set, whatever the zoom shows of it. */
  snap(value: number) {
    return this.prefs.snap ? Math.round(value / this.gridSize) * this.gridSize : value;
  }
  /** With snapping on, a size from `at` that takes the far edge out to the grid. */
  snapSpan(at: number, size: number) {
    return spanOut(at, size, this.gridStep);
  }
  /**
   * How far something at `from` goes when it is moved by `by`: to the nearest grid point. From a place off
   * the grid the first step goes the way it is moved (`leading`), never back.
   */
  snapMove(from: number, by: number, leading: boolean) {
    if (!this.prefs.snap) return by;
    const step = this.snap(from + by) - from;
    return leading && step * by <= 0 ? 0 : step;
  }
  paintGrid() {
    return camera.paintGrid(this);
  }
  gridMenu(el: HTMLElement) {
    return camera.gridMenu(this, el);
  }
  transform() {
    return camera.transform(this);
  }
  /**
   * `--fc-zoom` is inherited by every card, so changing it restyles the whole board.
   * During a wheel or pinch burst, most elements wait until the zoom settles.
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
    for (const el of this.world.querySelectorAll(LIVE_ZOOM)) (el as HTMLElement).style.setProperty("--fc-zoom", String(z));
    this.liveZoomed = true;
  }
  applyZoomStyles() {
    return camera.applyZoomStyles(this);
  }
  point(e: PointerLike) {
    const r = this.stage.getBoundingClientRect(),
      c = this.camera;
    return {
      x: (e.clientX - r.left - c.x) / c.z,
      y: (e.clientY - r.top - c.y) / c.z,
    };
  }
  commit(fn: (data:CanvasData)=>void|boolean, options: EditOptions = {}, keep?: string) {
    const before = this.data;
    const changed = this.session.doc.edit(draft => fn(draft) === false ? false : sizing.settleJoinedMaps(this, before, draft), options);
    if (changed) {
      this.refresh(keep);
      this.view.scheduleSave();
    }
    return changed;
  }
  /**
 * Existing-node edits must not materialize a missing list on a legacy canvas.
   * Insertions and free-end lines use commit directly.
 */
  commitNodes(fn: (data:CanvasWithNodes)=>void|boolean, options?: EditOptions, keep?: string) {
    return this.commit(draft => hasNodeList(draft) ? fn(draft) : false, options, keep);
  }
  columnTextMembers(id: string) {
    return (columnContents(this.nodes).get(id) || []).filter(n =>
      n.type === "text" && (n.folio?.kind === "table" || TEXT_FIT_KINDS.has(n.folio?.kind || "note")));
  }
  patch(id: string, fields: Partial<CanvasNode>, options: PatchOptions = {}) {
    const field = options.columnFont;
    const members = (field && new Set(this.columnTextMembers(id).map(n => n.id))) as Set<string> | undefined;
    const applied = this.commitNodes(
      (d) => {
        const before = this.nodes;
        const node = d.nodes.find((n) => n.id === id);
        if (!node) return;
        if (fields.folio?.mm) sizing.dropDeadTopicLines(d, node.id, fields.folio);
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
            : this.layoutColumns(before, d.nodes, new Set([id]));
        this.fitGroups(before, d.nodes, changed, {
          quiet: options.history === false && !options.groups,
        });
      },
      options,
      options.redraw ? undefined : id,
    );
    if (applied && members?.size && field !== "fontColor") this.growColumnText(id, members);
  }
  select(ids: Iterable<string>, edge: string|null = null, edges: Iterable<string> = edge ? [edge] : []) {
    return selection.select(this, ids, edge, edges);
  }
  /** Picks connections, and nothing else; the last one leads. */
  selectEdges(edges: Iterable<string>) {
    const picked = [...edges];
    this.select([], picked.at(-1) ?? null, picked);
  }
  /** The picked connections the canvas has, the leading one first. */
  edgesPicked() {
    return allEdges(this.data).filter(edge => this.pickedEdges.has(edge.id))
      .sort((a, b) => Number(b.id === this.activeEdge) - Number(a.id === this.activeEdge));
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
  pressCard(id: string, e: PointerEvent) {
    const outer = this.outerPick(id, e);
    const wasPicked = this.selected.size === 1 && this.selected.has(outer);
    if (!this.selectClick(outer, e)) return false;
    const next = outer !== id && wasPicked ? this.nextPick(id, outer) : null;
    // ⌥ click picks the card alone, out of several picked ones too; ⌥ drag copies all that is picked.
    const alone = e.altKey && !e.shiftKey && !e.metaKey && !e.ctrlKey && this.selected.size > 1 ? id : null;
    const pick = alone ?? next;
    this.move(outer, e, pick ? { onClick: () => this.select([pick]) } : {});
    return true;
  }
  /** The plain groups (not containers) a card belongs to, outermost first. */
  groupChain(id: string) {
    const card = this.items.get(id)?.node;
    if (!card) return [];
    return this.nodes.filter((group) => group.type === "group" && group.folio?.kind !== "column"
      && group.id !== id && group.x < card.x + card.width && card.x < group.x + group.width
      && group.y < card.y + card.height && card.y < group.y + group.height)
      .filter((group) => groupMembers(this.nodes, group.id).includes(id))
      .sort((a, b) => b.width * b.height - a.width * a.height)
      .map((group) => group.id);
  }
  /**
   * What a press on a card picks. In a container: the container, until one of its cards is picked.
   * In groups: the outermost group until a group around the card is picked; a picked group keeps
   * answering presses (dragging it whole) and a click that does not move goes one level in
   * (see nextPick). A modifier key, or the card already picked, reaches the card itself.
   */
  outerPick(id: string, e: Partial<Pick<MouseEvent,"ctrlKey"|"shiftKey"|"altKey"|"metaKey">>) {
    if (e.shiftKey || e.metaKey || e.ctrlKey || e.altKey || this.selected.has(id)) return id;
    for (const [columnId, members] of columnContents(this.nodes)) {
      if (!members.some((member) => member.id === id)) continue;
      // A card of this container already picked: the press is for its cards.
      return members.some((member) => this.selected.has(member.id)) ? id : columnId;
    }
    const chain = this.groupChain(id);
    if (!chain.length) return id;
    for (let i = chain.length - 1; i >= 0; i--) if (this.selected.has(chain[i])) return chain[i];
    return chain[0];
  }
  /** The level a click on card `id` goes to from `outer`, the picked container or group around it. */
  nextPick(id: string, outer: string) {
    const chain = this.groupChain(id);
    const at = chain.indexOf(outer);
    return at >= 0 && at + 1 < chain.length ? chain[at + 1] : id;
  }
  /**
   * With a modifier key: adds the card to the selection, or takes it out. A picked group or
   * container around the card, none of whose cards are picked, gives way to it: the click goes
   * straight in instead of picking both.
   */
  selectClick(id: string, e: PointerEvent) {
    if (e.shiftKey || e.metaKey || e.ctrlKey) {
      const set = new Set(this.selected);
      if (set.has(id)) set.delete(id);
      else {
        const columns = columnContents(this.nodes);
        const inside = (outer: string) => columns.get(outer)?.map((member) => member.id) ?? groupMembers(this.nodes, outer);
        const around = [...this.selected].filter((outer) => this.items.get(outer)?.node.type === "group" && inside(outer).includes(id));
        for (const outer of around) if (!inside(outer).some((member) => this.selected.has(member) && !around.includes(member))) set.delete(outer);
        set.add(id);
      }
      this.select(set);
    } else if (!this.selected.has(id)) this.select([id]);
    return this.selected.has(id);
  }
  refresh(keep?: string) {
    const alive = new Set();
    for (const [index, n] of this.nodes.entries()) {
      alive.add(n.id);
      let item = this.items.get(n.id);
      if (!item) {
        const el = this.world.createDiv({ cls: "fc-frame" });
        el.dataset.label = t("board.releaseToMergeIntoNote");
        el.dataset.id = n.id;
        const body = el.createDiv({ cls: "fc-card" });
        if (n.type !== "group" || n.folio?.kind === "column") this.mountResizeHandles(el, n.id);
        item = { el, body, node: { ...n }, ctrl: null, key: null };
        this.items.set(n.id, item);
        el.addEventListener("pointerdown", (e) => {
          if (
            e.defaultPrevented ||
            isInput(e.target) ||
            (e.target as Element).closest("[data-canvas-control]") ||
            e.button !== 0
          )
            return;
          if (this.space) return;
          if (this.pressCard(n.id, e)) e.stopPropagation();
        });
        // A right click picks what a left press would: inside groups or a container, the outermost
        // one not yet entered. Caught on the way down, so a card's own menu (a table's, a calendar
        // day's) waits until the card itself is picked.
        el.addEventListener("contextmenu", (e) => {
          if (e.defaultPrevented || isInput(e.target) || this.selected.has(n.id)) return;
          const pick = this.outerPick(n.id, {});
          if (pick === n.id) return;
          e.preventDefault();
          e.stopPropagation();
          if (!this.selected.has(pick)) this.select([pick]);
          this.rightMenu(e);
        }, { capture: true });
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
      this.paintFrameBounds(item.el, n);
      // DOM order within each layer follows file order, including undo and reorder.
      if (item.order !== index) {
        this.world.append(item.el);
        item.order = index;
      }
      item.el.classList.toggle("is-picked", this.selected.has(n.id));
      item.el.classList.toggle("fc-group", n.type === "group");
      // The frame classes let group outlines and titles paint above their contents.
      item.el.classList.toggle("fc-column-frame", n.type === "group" && n.folio?.kind === "column");
      item.el.classList.toggle("fc-mindmap-frame", n.folio?.kind === "mindmap");
      item.el.style.removeProperty("translate");
      if (item.previewRequest && (n.type !== "link" || item.node.url !== n.url)) links.cancelPreview(item);
      for (const k of Object.keys(item.node))
        if (!(k in n)) delete item.node[k];
      Object.assign(item.node, n);
      if (item.key !== key && !(keep === n.id && item.key !== null)) {
        item.ctrl?.dispose?.();
        item.body.replaceChildren();
        // eslint-disable-next-line @typescript-eslint/no-this-alias -- the card context methods below need the board
        const board = this;
        const ctx: import("../types/card.ts").CardContext = {
          app: this.view.app,
          file: this.session.file,
          patch: (fields, opts) => this.patch(n.id, fields, opts),
          previewColumnInk: color => {
            for (const child of this.columnTextMembers(n.id)) this.items.get(child.id)?.ctrl?.previewInk(color);
          },
          // Quiet edits (no undo step) can be folded into the next step, or taken back entirely.
          columnBodyToCard: (edit) => this.columnBodyToCard(n.id, edit),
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
          topicJoins: () => topicJoins(this.data, n.id),
          mapGrid: () => grid.mapGrid(this, n.id),
          convergeTopics: (from, to) => edgesModule.convergeTopics(this, n.id, from, to),
          dropTopic: (...args) => this.dropTopic(...args),
          icon: toolIcon,
          move: (e) => board.pressCard(n.id, e),
          pressGoesOuter: () => board.outerPick(n.id, {}) !== n.id,
          select: () => {
            if (!board.selected.has(n.id)) board.select([n.id]);
          },
          isSelected: () => this.selected.has(n.id),
          selectionSize: () => this.selected.size,
          zoomToCard: () => {
            if (!board.selected.has(n.id)) board.select([n.id]);
            board.fitSelection();
          },
          fitToContent: () => board.fitSelectedToContent([n.id]),
          openTool: (label) => {
            if (this.contextToolbar.hidden) return;
            [...this.contextToolbar.querySelectorAll("button")].find((button) => button.getAttribute("aria-label") === label)?.click();
          },
          cardMenu: (at) => {
            board.select([n.id]);
            board.rightMenu(at);
          },
          removeCard: () => {
            board.select([n.id]);
            board.remove();
            board.stage.focus({ preventScroll: true });
          },
          viewport: () => board.openViewport(),
          get selected() {
            return board.selected.has(n.id);
          },
          markdown: (text, el, path) => this.view.markdown(text, el, path),
          nodes: () => this.nodes,
          links: () => [...(this.data.edges || []), ...(this.data.folio?.lines || [])],
          patchNode: (id, fields) => this.patch(id, fields, { redraw: true }),
          grow: (height) => {
            const current = this.nodes.find((node) => node.id === n.id);
            // In a container the cards below move down with it, and the container grows.
            if (current && height > current.height)
              this.patch(n.id, { height: Math.ceil(height) }, { history: false, layout: grid.inColumn(this, n.id) });
          },
          textFits: () => this.textFits(n.id),
          settleText: (shrink, grew) => this.settleText(n.id, shrink, grew),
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
          onEdit: editing => {
            this.renderContext();
            if (!editing) item.previewRequest?.resume?.();
          },
          onToolsChange: () => this.renderContext(),
          startCrop: () => this.startCrop(n.id),
          keepDrawing: () => this.keepDrawing(n.id),
          canSplitDrawing: () => drawing.canSplitDrawing(this, n.id),
          splitDrawing: (picked) => drawing.splitDrawing(this, n.id, picked),
          replaceFile: () => this.replaceFile(n.id),
          linkChanged: () => { if (this.prefs.linkPreview) void links.loadPreview(this, n.id); },
          viewImage: (image) => this.viewImage(n.id, image),
          toolAnchor: (action) => this.selected.size === 1 && this.selected.has(n.id)
            ? this.toolAnchor(action) : null,
        };
        try {
          item.ctrl = renderCard(item.body, item.node, ctx);
        } catch (error) {
          item.body.textContent = t("board.thisCardIsTemporarilyReadOnly");
          console.error("Folio Canvas card", error);
        }
      }
      item.key = key;
      item.ctrl?.update?.(item.node, this.selected.has(n.id));
    }
    for (const [id, item] of this.items)
      if (!alive.has(id)) {
        if (item.previewRequest) links.cancelPreview(item);
        item.ctrl?.dispose?.();
        item.el.remove();
        this.items.delete(id);
        this.selected.delete(id);
      }
    this.paintTitleRooms();
    if (this.connectionStart && !this.connectionStart.free && !alive.has(this.connectionStart.id)) this.setConnectionMode(false);
    else if (this.connecting) this.clearConnectionPreview();
    this.stage.classList.toggle("has-multi-selection", this.selected.size > 1);
    this.lines();
    if (!this.mapPanel.hidden) this.map.update();
    this.renderContext();
    if (!this.searchPanel.hidden) this.updateSearch();
  }
  /**
   * Zoomed out, a group's title grows to stay readable (.folio-group-title in cards.css), but no
   * further than the room over it: it stops short of a card above and of the group around it.
   */
  paintTitleRooms() {
    for (const item of this.items.values()) {
      const n = item.node;
      if (n.type !== "group" || n.folio?.kind === "column") continue;
      const room = titleRoom(this.nodes, n, () => this.labelEm(item.el));
      const value = Number.isFinite(room) ? Math.max(0, Math.floor(room)) + "px" : "";
      if (item.el.style.getPropertyValue("--fc-title-max") === value) continue;
      if (value) item.el.style.setProperty("--fc-title-max", value);
      else item.el.style.removeProperty("--fc-title-max");
    }
  }
  /** How wide a group's label is, in ems of its own font. */
  labelEm(frame: HTMLElement) {
    const label = frame.querySelector<HTMLElement>(".folio-group-label");
    if (!label?.textContent || !label.offsetWidth) return 0;
    const font = parseFloat(label.ownerDocument.defaultView?.getComputedStyle(label).fontSize ?? "");
    // The label is a block as wide as the group: measure its text, and undo the camera's scale.
    const range = label.ownerDocument.createRange();
    range.selectNodeContents(label);
    const scale = label.getBoundingClientRect().width / label.offsetWidth;
    return font > 0 && scale > 0 ? range.getBoundingClientRect().width / scale / font : 0;
  }
  lines(nodes: CanvasNode[] = this.nodes, moved: Set<string>|null = null) {
    return edgesModule.lines(this, nodes, moved);
  }
  drawEdgeHandles(e: CanvasEdge, r: Route) {
    return edgesModule.drawEdgeHandles(this, e, r);
  }
  paintEdges(edges: CanvasEdge[]) {
    return edgesModule.paintEdges(this, edges);
  }
  bindEdgeEvents() {
    return edgesModule.bindEdgeEvents(this);
  }
  track(e: PointerEvent, move: TrackPointer, finish: TrackPointer, cancel?: ()=>void) {
    return gestures.track(this, e, move, finish, cancel);
  }
  move(id: string, e: PointerEvent, options: {onClick?:()=>void} = {}) {
    return gestures.move(this, id, e, options);
  }
  paintMergeTarget(target: CanvasNode|null) {
    for (const [id, item] of this.items) item.el.classList.toggle("fc-merge-target", id === target?.id);
  }
  mergeIntoNote(sourceId: string, targetId: string) {
    return gestures.mergeIntoNote(this, sourceId, targetId);
  }
  dropParagraph(sourceId: string, p: Point, block: string, rest: string) {
    return gestures.dropParagraph(this, sourceId, p, block, rest);
  }
  growColumnText(columnId: string, members: Set<string>) {
    return sizing.growColumnText(this, columnId, members);
  }
  fitColumnText(id: string) {
    return sizing.fitColumnText(this, id);
  }
  growToText(id: string) {
    return sizing.growToText(this, id);
  }
  textFits(id: string) {
    return sizing.textFits(this, id);
  }
  settleText(id: string, shrink: boolean, grew: boolean = false) {
    return sizing.settleText(this, id, shrink, grew);
  }
  mountResizeHandles(parent: HTMLElement, id?: string) {
    return sizing.mountResizeHandles(this, parent, id);
  }
  dropTopic(sourceId: string, topicId: string, pointer: PointerLike, targetEl: HTMLElement|null) {
    return sizing.dropTopic(this, sourceId, topicId, pointer, targetEl);
  }
  mapTargetAt(sourceId: string, pointer: PointerLike) {
    return sizing.mapTargetAt(this, sourceId, pointer);
  }
  mergeMap(sourceId: string, targetEl: HTMLElement) {
    return sizing.mergeMap(this, sourceId, targetEl);
  }
  fitToContent(id: string, side: string) {
    return sizing.fitToContent(this, id, side);
  }
  /**
   * Fits each selected card (or `ids`) to its content, as one undo step. A text card keeps its width
   * (the width it was made with, or the one it was given since) and takes its wrapped text's height;
   * one made from pasted text, whose width nobody has set, fits its width too.
   * A double click on a resize handle does the same.
   */
  fitSelectedToContent(ids: string[] = [...this.selected]) {
    const targets = ids.filter((id) => this.items.has(id));
    if (!targets.length) return false;
    const depth = this.session.doc.undoStack.length;
    for (const id of targets) {
      const node = this.items.get(id)?.node;
      const text = node?.type === "text" && TEXT_FIT_KINDS.has(node.folio?.kind || "note");
      const keepWidth = text && (node.folio?.autoWidth !== true || grid.inColumn(this, id));
      this.fitToContent(id, keepWidth ? "s" : "se");
    }
    // Several cards fitted undo together: keep only the step taken before the first.
    const stack = this.session.doc.undoStack;
    if (stack.length > depth + 1) stack.splice(depth + 1);
    return true;
  }
  settlePastedText(id: string, center: Point) {
    return sizing.settlePastedText(this, id, center);
  }
  measureContent(id: string, side: string) {
    return sizing.measureContent(this, id, side);
  }
  /** Patch a fitted size, keeping the edge opposite `side` where it was. */
  applyFit(node: CanvasNode, fields: (Partial<CanvasNode> & Pick<Rect,"width"|"height">) | null, side: string = "se") {
    if (!fields) return false;
    const next = { ...fields };
    if (!grid.inColumn(this, node.id)) Object.assign(next, grid.snapSize(this, node, {
      width: Math.round(next.width), height: Math.round(next.height),
    }, { x: side.includes("w") ? 0 : next.x ?? node.x, y: side.includes("n") ? 0 : next.y ?? node.y }));
    if (next.x === undefined) next.x = side.includes("w") ? node.x + node.width - next.width : node.x;
    if (next.y === undefined) next.y = side.includes("n") ? node.y + node.height - next.height : node.y;
    next.width = Math.round(next.width);
    next.height = Math.round(next.height);
    if (Object.entries(next).every(([key, value]) => key === "folio" ? JSON.stringify(value) === JSON.stringify(node.folio) : node[key] === value)) return false;
    // Content placed by the card's fields (a map's topics) must follow them: redraw it.
    this.patch(node.id, next, next.folio ? { redraw: true } : {});
    return true;
  }
  fitToText(id: string, side: string) {
    return sizing.fitToText(this, id, side);
  }
  pickedGroup() {
    if (this.selected.size !== 1) return undefined;
    const node = this.items.get([...this.selected][0])?.node;
    return node?.type === "group" && node.folio?.kind !== "column" ? node : undefined;
  }
  positionResizeFrame() {
    const group = this.pickedGroup();
    const bounds = group ? extent([group]) : this.selected.size > 1 && extent(this.selectionRoots());
    this.resizeFrame.hidden = !bounds || this.gesture || this.penMode || this.connecting;
    if (bounds) this.paintBounds(this.resizeFrame, { x: bounds.x, y: bounds.y, width: bounds.w, height: bounds.h });
    this.positionConnectDots();
  }
  /** The container picked on its own, if that is the selection. */
  pickedColumn() {
    if (this.selected.size !== 1) return null;
    return this.nodes.find((n) => this.selected.has(n.id) && n.type === "group" && n.folio?.kind === "column") || null;
  }
  mountConnectDots() {
    return edgesModule.mountConnectDots(this);
  }
  hoverPortAt(e: PointerEvent, pressing: boolean = false): PinnedConnection | null {
    return edgesModule.hoverPortAt(this, e, pressing);
  }
  showHoverPort(port: PinnedConnection|null) {
    this.hoverPort = port;
    this.connectDots.hidden = !port;
    this.stage.classList.toggle("is-connect-hover", !!port);
    if (port) Object.assign(this.connectDot.style, { left: port.anchor.x + "px", top: port.anchor.y + "px" });
  }
  positionConnectDots() {
    if (this.hoverPort && (this.gesture || this.penMode || this.connecting || this.placement)) this.showHoverPort(null);
  }
  paintFrameBounds(el: HTMLElement, { x, y, width, height }: Rect) {
    Object.assign(el.style, { left: x + "px", top: y + "px" });
    // Keep previews and refreshes overridable by the frame's measuring classes.
    el.style.setProperty("--fc-frame-w", width + "px");
    el.style.setProperty("--fc-frame-h", height + "px");
  }
  paintBounds(el: HTMLElement, { x, y, width, height }: Rect) {
    Object.assign(el.style, { left: x + "px", top: y + "px", width: width + "px", height: height + "px" });
  }
  resize(id: string | undefined, side: string, e: PointerEvent) {
    return gestures.resize(this, id, side, e);
  }
  background(e: PointerEvent) {
    return gestures.background(this, e);
  }
  expanded(ids: Iterable<string>) {
    const out = new Set(ids);
    for (const id of ids) {
      const n = this.nodes.find((n) => n.id === id);
      if (n?.type === "group")
        for (const m of groupMembers(this.nodes, id)) out.add(m);
    }
    return out;
  }
  cardFields(kind: string | CardSeed): CardFields {
    return creation.cardFields(this, kind);
  }
  /** A new text card's `folio`: its kind, plus the default font size when the settings change it. */
  createTextFolio(kind: TextKind): CardData<TextKind> {
    const size = Number(this.prefs.fontSize);
    return size >= 8 && size <= 144 && size !== 16 ? { kind, fontSize: size } : { kind };
  }
  startPlacement(kind: string, label: string, anchor: HTMLElement, drag: boolean = false) {
    const same = this.placement?.kind === kind;
    this.stopPlacement();
    if (same && !drag) return;
    if (this.connecting) this.setConnectionMode(false);
    if (this.penMode) this.setPenMode(false);
    const fields = this.cardFields(kind);
    this.placement = { kind, anchor, fields: { ...fields, ...grid.snapSize(this, fields, fields) } };
    this.paintPlacePreview(kind, label);
    anchor?.setAttribute("aria-pressed", "true");
    this.stage.classList.add("is-placing");
    this.status.textContent = label + t("board.placement");
    if (!drag) this.stage.focus({ preventScroll: true });
  }
  paintPlacePreview(kind: string|Partial<CanvasNode>, label: string) {
    return creation.paintPlacePreview(this, kind, label);
  }
  stopPlacement() {
    if (!this.placement) return;
    this.placement.anchor?.setAttribute("aria-pressed", "false");
    this.placement = null;
    this.stage.classList.remove("is-placing");
    this.status.textContent = "";
    this.placePreview.hidden = true;
  }
  previewPlacement(e: MouseEvent) {
    const fields = this.placement?.fields;
    if (!fields || this.isCanvasTool(e.target)) {
      this.placePreview.hidden = true;
      return;
    }
    const corner = creation.placementCorner(this, this.point(e), fields);
    this.paintBounds(this.placePreview, { ...fields, ...corner });
    this.placePreview.hidden = false;
  }
  columnSlot(e: MouseEvent) {
    return creation.columnSlot(this, e);
  }
  hideColumnHint() {
    this.columnHint.hidden = this.columnPlus.hidden = true;
    this.columnPlusSlot = null;
  }
  paintColumnHint(e: PointerEvent) {
    // Over the + (or the icon inside it) the line stays as it is.
    if (this.columnPlus.contains((e.target as Node | null))) return;
    const slot = this.columnSlot(e);
    // Drawn at canvas scale, the line goes when too far out to read.
    if (!slot || this.camera.z < 0.35) return this.hideColumnHint();
    const width = Math.max(8, slot.column.width - 24);
    const radius = 11 / this.camera.z;
    const minY = slot.column.y + columnHeader(slot.column);
    const maxY = Math.max(minY, slot.column.y + slot.column.height - radius);
    const y = Math.min(slot.y, maxY);
    Object.assign(this.columnHint.style, { left: slot.column.x + 12 + "px", top: y + "px", width: width + "px" });
    Object.assign(this.columnPlus.style, { left: slot.column.x + slot.column.width / 2 + "px", top: y + "px" });
    this.columnPlusSlot = slot;
    this.columnHint.hidden = this.columnPlus.hidden = false;
  }
  /**
   * A double click picks what is under the pointer at once, however deep in groups or a container:
   * the topmost card there (or the group whose body it is). Caught before the card's own double
   * click, which goes on as before (a text card or a table starts editing).
   */
  pickOnDoubleClick(e: MouseEvent) {
    const target = e.target as Element | null;
    if (e.shiftKey || e.metaKey || e.ctrlKey || e.altKey || isInput(target)
      || target?.closest?.("[data-canvas-control], .fc-resize")) return;
    const id = target?.closest?.<HTMLElement>(".fc-frame")?.dataset.id;
    if (!id || !this.items.has(id) || (this.selected.size === 1 && this.selected.has(id))) return;
    this.select([id]);
  }
  columnDoubleClick(e: MouseEvent) {
    const slot = this.columnSlot(e);
    if (!slot) return false;
    e.preventDefault();
    e.stopPropagation();
    this.hideColumnHint();
    this.insertColumnText(slot.column.id, slot.index);
    return true;
  }
  insertColumnText(columnId: string, index: number) {
    return creation.insertColumnText(this, columnId, index);
  }
  /** Turns an old container body into the container's first text card; `edit` starts editing it. */
  columnBodyToCard(columnId: string, edit: boolean = false) {
    const id = creation.columnBodyToCard(this, columnId);
    if (!id) return this.select([columnId]);
    this.select([id]);
    if (edit) this.items.get(id)?.ctrl?.edit?.();
  }
  add(kind: string | CardSeed, p?: Point, fields: CardFields = this.cardFields(kind)) {
    const port = this.viewport();
    p ??= { x: port.x + port.width / 2, y: port.y + port.height / 2 };
    return this.insertCard({ id: uid(), ...fields, x: 0, y: 0 }, true, p);
  }
  insertCard(n: CanvasNode, select: boolean = true, center?: Point, options?: { maxWidth?: number }) {
    return creation.insertCard(this, n, select, center, options);
  }
  group() {
    return creation.group(this);
  }
  topicRect(node: CanvasNode, topicId: string) {
    const rect = this.items.get(node.id)?.ctrl?.topicRect?.(topicId);
    if (!rect) return null;
    // While a map is resized its topics stay put in a card whose corner moves.
    const drawn = this.items.get(node.id)?.node.folio;
    const shift = (at: "ox" | "oy") => {
      const from = drawn?.[at], to = node.folio?.[at];
      return typeof from === "number" && typeof to === "number" ? to - from : 0;
    };
    return { ...rect, x: node.x + rect.x + shift("ox"), y: node.y + rect.y + shift("oy") };
  }
  connectionEdge(id: string, from: Connection, to: Connection): EditableEdge {
    const edge: EditableEdge = { id, fromNode: "", toNode: "", folio: {} };
    for (const [name, anchor] of ([["from", from], ["to", to]] as [string,Connection][])) {
      if (anchor?.free) edge.folio[name] = { x: Math.round(anchor.point.x), y: Math.round(anchor.point.y) };
      else if (anchor) this.writeConnectionAnchor(edge, name, anchor);
    }
    return edge;
  }
  writeConnectionAnchor(edge: CanvasEdge, name: string, anchor: CardConnection) {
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
  makeEdge(from: Connection, to: Connection) {
    return edgesModule.makeEdge(this, from, to);
  }
  duplicateEdge(from: Connection, to: Connection) {
    return edgesModule.duplicateEdge(this, from, to);
  }
  connectSelection() {
    const [from, to] = [...this.selected].map((id) => ({ id }));
    if (to) this.makeEdge(from, to);
    else if (from) this.setConnectionMode(true, from);
    this.stage.focus({ preventScroll: true });
  }
  setConnectionMode(active: boolean, start: Connection|null = null) {
    this.connecting = active;
    this.connectionStart = start;
    this.connectionPress = null;
    this.clearConnectionPreview();
    if (active) this.closeToolMenus();
    this.stage.classList.toggle("is-connecting", active);
    this.status.textContent = active ? (start ? t("board.selectEndCard") : t("board.selectStartCard")) : "";
    this.connectButton.setAttribute("aria-pressed", String(active));
    this.positionContext();
  }
  /**
   * A wheel turn over a card scrolls the card's own content only while the card is selected or being
   * edited; over any other card it pans the board. A picked card that scrolls along the turn's main
   * axis keeps the turn even at the end of its content, so the board does not start moving under it
   * (`wheelHeld`), and so does one whose content scrolls on the other axis: a trackpad stroke drifts
   * sideways now and then, and the board must not pan under text being scrolled. Outside cards
   * (panels on the stage), content that can scroll keeps the turn.
   */
  wheelStaysInside(target: Element | null, dx: number, dy: number) {
    this.wheelHeld = false;
    const frame = target?.closest<HTMLElement>(".fc-frame");
    const item = frame && this.stage.contains(frame) ? this.items.get(frame.dataset.id ?? "") : undefined;
    if (!frame || !item) return canScrollWithin(target, this.stage, dx, dy);
    const focused = this.dom.activeElement;
    const owns = this.selected.has(item.node.id) || Boolean(item.ctrl?.isEditing?.()) ||
      Boolean(focused && frame.contains(focused) && focused.matches("input,textarea,[contenteditable=true],[contenteditable=true] *"));
    if (!owns) return false;
    const [ax, ay] = Math.abs(dx) >= Math.abs(dy) ? [dx, 0] : [0, dy];
    if (canScrollWithin(target, frame, ax, ay)) return true;
    this.wheelHeld = scrollsAlong(target, frame, dx, dy) || scrollsAlong(target, frame, dy, dx);
    return false;
  }
  isCanvasTool(target: EventTarget | null) {
    return Boolean((target as Element | null)?.closest(".fc-tools,.fc-view-controls,.fc-context-tools,.fc-pen-dock"));
  }
  mountPenDock() {
    return drawing.mountPenDock(this);
  }
  positionPenDock() {
    return drawing.positionPenDock(this);
  }
  setPenMode(active: boolean) {
    return drawing.setPenMode(this, active);
  }
  canSplitDrawing(id: string) {
    return drawing.canSplitDrawing(this, id);
  }
  mergeableDrawings() {
    return drawing.mergeableDrawings(this);
  }
  mergeDrawings() {
    return drawing.mergeDrawings(this);
  }
  splitDrawing(id: string, picked: number | null) {
    return drawing.splitDrawing(this, id, picked);
  }
  /** Pen mode drawing into one drawing card ("Continue drawing"), even when it was resized. */
  keepDrawing(id: string) {
    const node = this.nodes.find((n) => n.id === id);
    if (node?.folio?.kind !== "drawing") return false;
    this.setPenMode(true);
    // Keep drawing means the pen, not the highlighter or eraser.
    if (this.pen.mode !== "pen") (this.penDock.querySelector('[data-pen-mode="pen"]') as HTMLButtonElement)?.click();
    this.penTarget = id;
    this.penSketch = id;
    this.items.get(id)?.el.classList.add("is-pen-target");
    this.status.textContent = t("board.continueDrawing");
    return true;
  }
  drawPointerDown(e: PointerEvent) {
    return drawing.drawPointerDown(this, e);
  }
  eraseDrawings(e: PointerEvent) {
    return drawing.eraseDrawings(this, e);
  }
  clearConnectionPreview() {
    this.connectionPin.removeAttribute("r");
    this.connectionPreview.removeAttribute("d");
  }
  connectionTarget(e: PointerEvent, surface: Element|null = e.target instanceof this.dom.defaultView.Element ? e.target : null): CardConnection | null {
    return edgesModule.connectionTarget(this, e, surface);
  }
  canConnectTo(target: Connection|null) {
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
  connectionPointerDown(e: PointerEvent) {
    return edgesModule.connectionPointerDown(this, e);
  }
  finishConnection(target: Connection|null, e: PointerEvent|null = null) {
    return edgesModule.finishConnection(this, target, e);
  }
  updateConnection(e: PointerEvent) {
    return edgesModule.updateConnection(this, e);
  }
  showConnectionPin(target: Connection|null) {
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
    const ids = new Set(this.selected), edges = new Set(this.pickedEdges);
    if (!ids.size && !edges.size) return;
    this.commit((d) => this.deleteObjects(d, ids, edges));
    this.select([]);
  }
  deleteObjects(d: CanvasData, ids: Set<string>, edges: Set<string> = new Set()) {
    if (!ids.size && !edges.size) return;
    if (d.nodes) d.nodes = d.nodes.filter(n => !ids.has(n.id));
    const keep = (e: CanvasEdge) => !edges.has(e.id) && !ids.has(e.fromNode) && !ids.has(e.toNode);
    if (d.edges) d.edges = d.edges.filter(keep);
    if (d.folio?.lines) d.folio.lines = d.folio.lines.filter(keep);
    if (d.nodes) this.fitGroups(this.nodes, d.nodes, this.layoutColumns(this.nodes, d.nodes, ids));
  }
  history(redo: boolean) {
    this.finishCrop(false);
    this.closeViewer();
    if (this.session.doc.history(redo)) {
      this.refresh();
      this.view.scheduleSave();
    }
  }
  editFocusedTopic(target: Element) {
    const id = (target.closest?.(".fc-frame") as HTMLElement)?.dataset.id;
    if (!id) return;
    return this.items.get(id)?.ctrl?.editFocusedTopic?.(target);
  }
  keys(e: KeyboardEvent) {
    return selection.keys(this, e);
  }
  nudge([dx, dy]: number[], step: number) {
    const ids = this.expanded(this.selected);
    this.commitNodes((draft) => {
      for (const n of draft.nodes) if (ids.has(n.id)) {
        n.x += dx * step;
        n.y += dy * step;
      }
      this.fitGroups(this.nodes, draft.nodes, ids, { movedIds: ids, growMovedGroups: true });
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
  clip(type: string, e: ClipboardEvent, at?: Point) {
    return clipboard.clip(this, type, e, at);
  }
  viewCenter() {
    const vp = this.viewport();
    return { x: vp.x + vp.width / 2, y: vp.y + vp.height / 2 };
  }
  importFiles(files: File[], at: Point, options?: { reuse?: boolean }) {
    return filesModule.importFiles(this, files, at, options);
  }
  async addFileReference(path: string, at?: Point, subpath?: string) {
    const seed = { type: "file" as const, file: path, ...(subpath && { subpath }) };
    const bounds = this.prefs.cardDefaults?.image?.initial;
    if (mediaKind(path) === "image" && (bounds?.width || bounds?.height)) {
      const vault = this.view.app?.vault;
      const file = vault?.getAbstractFileByPath?.(path);
      const url = isVaultFile(file) && vault?.getResourcePath?.(file);
      const size = url && await measureMedia(this.dom.defaultView, "image", url);
      if (this.life.signal.aborted) return;
      if (size) return this.add({ ...seed, ...fitSize("image", size.width, size.height, bounds) }, at);
    }
    return this.add(seed, at);
  }
  /** Notes and attachments already in the vault, laid out in a row. */
  async addVaultFiles(files: import("obsidian").TFile[], at: Point) {
    const win = this.dom.defaultView;
    const resource = (file: import("obsidian").TFile) => this.view.app?.vault?.getResourcePath?.(file);
    const entries = await Promise.all(files.map(async (file) => {
      const kind = mediaKind(file.path);
      const url = resource(file);
      const natural = url ? await measureMedia(win, kind, url) : null;
      return { path: file.path, size: fitSize(kind, natural?.width, natural?.height, this.prefs.cardDefaults?.image?.initial) };
    }));
    if (!this.life.signal.aborted) this.placeFiles(entries, at);
  }
  placeFiles(entries: {path:string,size:ReturnType<typeof fitSize>}[], at: Point) {
    return filesModule.placeFiles(this, entries, at);
  }
  duplicate() {
    if (!this.selected.size) return;
    this.insertFragment(this.session.doc.fragment(this.expanded(this.selected)));
    this.stage.focus({ preventScroll: true });
  }
  insertFragment(bundle: string, at?: Point) {
    // Keep large integers inside foreign extensions on the copy/paste path.
    const payload = (JSON.parse as FragmentParser)(bundle, (_key, v, context) =>
      typeof v === "number" && Number.isInteger(v) && !Number.isSafeInteger(v) &&
      context?.source && (JSON as JSON & {rawJSON?:(source:string)=>{rawJSON:string}}).rawJSON ? (JSON as JSON & {rawJSON:(source:string)=>{rawJSON:string}}).rawJSON(context.source) : v,
    );
    this.insertBundle(payload, at);
  }
  insertBundle(payload: CanvasData, at?: Point) {
    return clipboard.insertBundle(this, payload, at);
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
  arrange(distribute: boolean, axis: "x" | "y" = distribute ? "x" : "y", fraction: number = 0) {
    return arrangement.arrange(this, distribute, axis, fraction);
  }
  get arrangeGap() {
    const gap = Number(this.prefs.arrangeGap);
    return gap >= 0 && gap <= 200 ? gap : DEFAULT_PREFERENCES.arrangeGap;
  }
  startCrop(id: string) {
    return filesModule.startCrop(this, id);
  }
  async pickFile(accept: string): Promise<File | null> {
    return (await this.pickFiles(accept, false))[0] ?? null;
  }
  pickFiles(accept?: string, multiple?: boolean): Promise<File[]> {
    return filesModule.pickFiles(this, accept, multiple);
  }
  vaultPathOf(file: File) {
    return filesModule.vaultPathOf(this, file);
  }
  replaceFile(id: string) {
    return filesModule.replaceFile(this, id);
  }
  pickVaultFile(current = "", notesOnly = false): Promise<string | null> {
    return filesModule.pickVaultFile(this, current, notesOnly);
  }
  applyReplacement(id: string, path: string, natural: {width:number,height:number}|null) {
    return filesModule.applyReplacement(this, id, path, natural);
  }
  viewImage(id: string, image: {src:string,alt:string}) {
    return filesModule.viewImage(this, id, image);
  }
  closeViewer() {
    if (!this.viewer) return;
    this.viewer.layer.remove();
    this.viewer = null;
    this.stage.classList.remove("is-viewing");
    this.stage.focus({ preventScroll: true });
  }
  finishCrop(apply = true) {
    return filesModule.finishCrop(this, apply);
  }
  offGrid() {
    return arrangement.offGrid(this);
  }
  alignToGrid() {
    return arrangement.alignToGrid(this);
  }
  arrangeBy(command: string) {
    return arrangement.arrangeBy(this, command);
  }
  arrangePanel(el: HTMLElement) {
    return arrangement.arrangePanel(this, el);
  }
  packSelection(direction: string) {
    return arrangement.packSelection(this, direction);
  }
  batchColors(el: HTMLElement) {
    return menus.batchColors(this, el);
  }
  blankMenu(origin: MouseEvent) {
    this.rightMenu(origin, { blank: true });
  }
  rightMenu(origin: PointerLike, options: {blank?:boolean} = {}) {
    return menus.rightMenu(this, origin, options);
  }
  /** A shortcut as the menus show it: the user's own key for a command, or a fixed one. */
  menuKey(id: string) {
    return this.shortcuts.get(id) || "";
  }
  /** A panel opened from a menu item, where the menu was. */
  menuPanel(spot: PointerLike, label: string, build: BuildMenu) {
    return () => this.showPopover(spot, label, build);
  }
  canvasMenu(at: Point, spot: PointerLike) {
    return menus.canvasMenu(this, at, spot);
  }
  cardMenu(id: string, at: Point) {
    return menus.cardMenu(this, id, at);
  }
  selectionMenu(ids: string[], spot: PointerLike) {
    return menus.selectionMenu(this, ids, spot);
  }
  edgeMenu(edge: CanvasEdge, spot: PointerLike) {
    return menus.edgeMenu(this, edge, spot);
  }
  /** Cards on the clipboard as the canvas copies them, so a paste anywhere brings them back. */
  async menuCopy(cut: boolean) {
    if (!this.selected.size) return;
    const { doc } = this.session;
    const ids = cut ? new Set(this.selected) : this.expanded(this.selected);
    const packet = doc.fragment(ids);
    const originals = cut ? [...ids].map(id => this.items.get(id)) : [];
    // Incident lines going outside the selection are deleted too, but are not part of the packet.
    const outside = () => JSON.stringify(allEdges(doc.data).filter(e => ids.has(e.fromNode) !== ids.has(e.toNode)));
    const connections = cut ? outside() : "";
    try {
      await this.dom.defaultView.navigator.clipboard.writeText(packet);
    } catch {
      new Notice(t("board.copyFailed"));
      return;
    }
    if (!cut || this.life.signal.aborted || this.session.doc !== doc) return;
    // The clipboard may have waited for permission. Never cut a later selection or an edited original.
    if (doc.issue || doc.fragment(ids) !== packet || outside() !== connections ||
        originals.some(item => !item || this.items.get(item.node.id) !== item || item.ctrl?.isEditing())) {
      new Notice(t("board.cutChanged"));
      return;
    }
    this.commit(d => this.deleteObjects(d, ids));
  }
  plainTextOf(nodes: CanvasNode[]) {
    return menus.plainTextOf(nodes);
  }
  async copyPlainText(nodes: CanvasNode[]) {
    try {
      await this.dom.defaultView.navigator.clipboard.writeText(this.plainTextOf(nodes));
    } catch {
      new Notice(t("board.clipboardError"));
    }
  }
  /** Several cards to the top (or bottom) of the stack in one step, keeping their order among themselves. */
  reorderCards(ids: string[], front: boolean) {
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
  addConnected(id: string) {
    return menus.addConnected(this, id);
  }
  /** A card out of its container: beside it, the container closing the gap. */
  moveOutOfColumn(id: string, columnId: string) {
    const column = this.nodes.find((n) => n.id === columnId);
    if (!column) return;
    this.commitNodes((d) => {
      const node = d.nodes.find((n) => n.id === id);
      if (!node) return;
      node.x = Math.round(column.x + column.width + 40);
    });
    this.select([id]);
  }
  revealFile(file: import("obsidian").TFile) {
    const explorer = (this.view.app as ExplorerApp)?.internalPlugins?.getEnabledPluginById?.("file-explorer");
    if (explorer?.revealInFolder) explorer.revealInFolder(file);
    else new Notice(t("board.fileExplorerIsDisabled"));
  }
  convertCard(id: string, to: string) {
    return menus.convertCard(this, id, to);
  }
  reverseEdge() {
    return menus.reverseEdge(this);
  }
  pasteAt(at: Point) {
    return menus.pasteAt(this, at);
  }
  menu(origin: Origin) {
    return menus.menu(this, origin);
  }
  askLink(at?: Point) {
    return menus.askLink(this, at);
  }
  /** The creation tools in the order chosen in the settings; tools not listed keep their place after. */
  orderedTools() {
    const { order } = toolLayout(this.prefs);
    return [...creationTools()].sort(([a], [b]) => order.indexOf(a) - order.indexOf(b));
  }
  toolHidden(kind: string) {
    return toolLayout(this.prefs).hidden.has(kind);
  }
  /**
   * Run a creation tool from the rail, its More menu or the right-click menu. The note, file and link
   * tools ask first; `at` is where the card goes.
   */
  createFromTool(kind: string, placement?: { label: string; anchor: HTMLElement }, at?: Point) {
    if (kind === "vault-note") return filesModule.addVaultNote(this, at);
    if (kind === "file") return filesModule.addFiles(this, at);
    if (kind === "link") return this.askLink(at);
    if (at) this.add(kind, at);
    else if (placement) this.startPlacement(kind, placement.label, placement.anchor);
    else this.add(kind);
  }
  menuChoice(parent: HTMLElement, label: string, run: (event: MouseEvent)=>boolean|void|Promise<void>, icon: string|null = null) {
    const button = parent.createEl("button", { attr: { type: "button" }, cls: "fc-menu-choice" });
    if (icon) {
      button.classList.add("has-icon");
      toolIcon(button, icon);
    }
    button.createSpan({ text: label });
    button.onclick = (event) => {
      this.closePopover(true);
      void run(event);
    };
    return button;
  }
  popupTool(label: string, icon: string, build: BuildMenu, disabled: boolean = false) {
    const openAt = (anchor: Origin) => this.showPopover(anchor, label, build);
    return { label, icon, popup: true, disabled, run: openAt, openAt };
  }
  contextCommands(): { mode: string, sections: (ToolCommand & {openAt?:(anchor:Origin)=>void})[][] } {
    return menus.contextCommands(this);
  }
  arrangeMenu(el: HTMLElement, distribute: boolean) {
    return menus.arrangeMenu(this, el, distribute);
  }
  applyEdge(patch: (edge:EditableEdge)=>void) {
    this.commit((d) => {
      for (const edge of allEdges(d)) {
        if (!this.pickedEdges.has(edge.id)) continue;
        edge.folio = { ...edge.folio };
        patch((edge as EditableEdge));
      }
    });
  }
  routeMenu(el: HTMLElement) {
    return menus.routeMenu(this, el);
  }
  styleMenu(el: HTMLElement, edge: CanvasEdge) {
    return menus.styleMenu(this, el, edge);
  }
  edgeLabelMenu(el: HTMLElement, selected: CanvasEdge) {
    return menus.edgeLabelMenu(this, el, selected);
  }
  geometryMenu(el: HTMLElement, ids: string[]) {
    return menus.geometryMenu(this, el, ids);
  }
  reorderCard(id: string, front: boolean) {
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
      (this.dom.activeElement as HTMLElement).blur();
  }
  destroy() {
    this.hideTooltip?.();
    this.finishCrop(false);
    this.closeViewer();
    window.clearTimeout(this.zoomTimer);
    this.life.abort();
    this.closeToolMenus();
    this.endGesture?.();
    this.resizeObs.disconnect();
    this.themeObs.disconnect();
    clearCanvasTheme(this.host);
    this.map.destroy();
    for (const v of this.items.values()) {
      if (v.previewRequest) links.cancelPreview(v);
      v.ctrl?.dispose?.();
    }
    this.items.clear();
    this.host.replaceChildren();
  }
}

export { Board };
