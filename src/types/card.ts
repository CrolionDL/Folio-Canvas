import type { App, TFile } from "obsidian";
import type { EditOptions } from "../core/document.ts";
import type { CanvasNode, CalendarNote, FolioNodeData } from "./canvas.ts";

export interface CardUiState {
  editing?: boolean;
  renameColumn?: number | null;
  openDay?: string | null;
  [key: string]: unknown;
}

export interface CardUi {
  state: CardUiState;
  interactionSignal(): AbortSignal;
  el<K extends keyof HTMLElementTagNameMap>(
    parent: Node,
    tag: K,
    className?: string | null,
    text?: string,
  ): HTMLElementTagNameMap[K];
  control<T extends HTMLElement>(element: T): T;
  icon(element: Element, name: string): void;
  armOnPress(element: HTMLElement, action: () => void): void;
  selected(): boolean;
  setText(text: string): void;
  redraw(): void;
  markdown(host: HTMLElement, text: string): void;
  panel(
    type: string,
    label: string,
    anchor: HTMLElement,
    render: (drawer: HTMLElement) => HTMLElement | void,
  ): void;
  closePanel(): void;
}

// ---- Board and card wiring (shared by the board and card controllers) ----

export interface PatchOptions extends EditOptions {
  /** Re-run container layout after the change. */
  layout?: boolean;
  /** A folio field to copy onto every text card of the patched container. */
  columnFont?: string;
  /** Fit groups around the change even when it adds no undo step. */
  groups?: boolean;
  /** The change comes from outside the card (another card, a command): redraw the card. */
  redraw?: boolean;
}

/** A pointer position in client and canvas coordinates, as Board.point gives it. */
export interface PointerLike {
  clientX: number;
  clientY: number;
}

export interface HistoryMark {
  source: string;
  depth: number;
}

/** What a card renderer may ask of the board it sits on. Optional members may be missing in tests. */
export interface CardContext {
  /** Synthetic content for inert settings previews. Never resolved through a vault. */
  sampleFile?: { name: string; extension: string; content: string };
  app?: App;
  file?: TFile;
  selected: boolean;
  editing?: boolean;
  patch: (fields: Partial<CanvasNode>, options?: PatchOptions) => boolean | void;
  patchNode?: (id: string, fields: Partial<CanvasNode>) => void;
  isSelected: () => boolean;
  /** How many cards are selected, this one among them or not. */
  selectionSize?: () => number;
  select: () => void;
  move: (event: PointerEvent) => void;
  /** 缩放至此卡片 and 适应内容大小, for menus a card draws itself. */
  zoomToCard?: () => void;
  /** The part of the canvas in view and not under the tool rail, in canvas units. */
  viewport?: () => { x: number, y: number, width: number, height: number };
  fitToContent?: () => void;
  /** Presses the button of the card's toolbar with this name. */
  openTool?: (label: string) => void;
  /** Opens the card's right-click menu there. */
  cardMenu?: (at: PointerLike) => void;
  removeCard?: () => void;
  icon?: (element: Element, name: string) => void;
  markdown?: (text: string, element: HTMLElement, path?: string, options?: { inline?: boolean }) => Promise<void>;
  renderTable: (host: HTMLElement, node: CanvasNode, context: CardContext) => ReturnType<typeof import("../cards/table/editor.ts").renderTable>;
  nodes?: () => CanvasNode[];
  /** The canvas's lines, native and Folio's own: which cards are connected to which. */
  links?: () => Array<Pick<import("./canvas.ts").CanvasEdge, "fromNode" | "toNode">>;
  zoom?: () => number;
  grow?: (height: number) => void;
  /** Whether a text card is as tall as its rendered text (no blank kept under it). */
  textFits?: () => boolean;
  /** After an edit: fit a text card's height to its rendered text; `shrink` false only lets it grow. */
  settleText?: (shrink: boolean, grew?: boolean) => void;
  reveal?: (id: string) => void;
  onEdit?: (editing?: boolean) => void;
  onToolsChange?: () => void;
  boardOwnsPointer?: () => boolean;
  pressGoesOuter?: () => boolean;
  previewColumnInk?: (color: string | null) => void;
  /** An old container's body becomes its first text card (`edit`: and starts editing it). */
  columnBodyToCard?: (edit?: boolean) => void;
  historyMark?: () => HistoryMark;
  restoreMark?: (mark: HistoryMark | null) => boolean;
  removeIfBlank?: () => void;
  trackTopic?: (
    event: PointerEvent,
    move: (pointer: PointerEvent) => void,
    finish: (pointer: PointerEvent) => void,
    cancel?: () => void,
  ) => void;
  /** Lines from topics of this map to another of its topics, as one undo step. */
  convergeTopics?: (from: string[], to: string) => void;
  /** The step of the grid the map's edges keep to; 0 with snapping off, or in a container. */
  mapGrid?: () => number;
  topicJoins?: () => import("../cards/mindmap/joins.ts").TopicJoin[];
  dropTopic?: (sourceId: string, topicId: string, pointer: PointerLike, target: HTMLElement | null) => void;
  paragraphHint?: (event: PointerEvent | null) => "merge" | "new";
  dropParagraph?: (event: PointerEvent, block: string, rest: string) => void;
  startCrop?: () => void;
  keepDrawing?: () => void;
  canSplitDrawing?: () => boolean;
  /** Takes the stroke at `picked` out of the drawing, or every stroke apart. */
  splitDrawing?: (picked: number | null) => void;
  replaceFile?: () => Promise<void>;
  /** A link card has a new address. */
  linkChanged?: () => void;
  viewImage?: (image: { src: string; alt: string }) => void;
  toolAnchor?: (action: string) => HTMLButtonElement | null;
}

/** What renderCard hands back to the board. */
export type CardController = ReturnType<typeof import("../cards/render.ts").renderCard>;

/** One rendered node on the board. */
export interface BoardItem {
  el: HTMLDivElement;
  previewRequest?: { resume?: () => void };
  body: HTMLDivElement;
  node: CanvasNode;
  ctrl: CardController | null;
  key: string | null;
  order?: number;
  marqueeTopic?: string[];
}

export type TaskDateFormat = "folio" | "tasks";

export interface FolioTask {
  id: string;
  nodeId: string;
  line: number;
  text: string;
  done: boolean;
  mark: string;
  start?: string;
  end?: string;
  format?: TaskDateFormat;
  color?: string;
  importance?: CalendarNote["importance"];
}

interface CalendarEntry {
  key: string;
  date: string;
  endDate?: string;
  label: string;
  color?: string;
  importance?: CalendarNote["importance"];
  done: boolean;
}

export type CalendarItem = CalendarEntry & (
  | { note: CalendarNote; task?: never }
  | { task: { nodeId: string; line: number; color?: string }; note?: never }
);

export interface CalendarUi extends CardUi {
  change(edit: (data: FolioNodeData) => void): void;
  view: (edit: (data: FolioNodeData) => void) => void;
  nodes(): CanvasNode[];
  links(): Array<Pick<import("./canvas.ts").CanvasEdge, "fromNode" | "toNode">>;
  select(): void;
  patchNode(id: string, fields: Partial<CanvasNode>): void;
  reveal(id: string): void;
  presetColor(color: string): string;
  optionStrip: typeof import("../ui/controls.ts").optionStrip;
  imageUrl?(path: string): string;
  pickImage?(choose: (path: string) => void): void;
}

export interface ToolCommand {
  action?: string;
  label: string;
  part?: string;
  icon?: string;
  run: (button: HTMLButtonElement, event?: MouseEvent) => void | boolean | Promise<void>;
  compact?: boolean;
  danger?: boolean;
  popup?: boolean;
  pressed?: boolean;
  disabled?: boolean;
  paint?: string;
  nightPaint?: string;
  line?: string;
}
