export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
/** Mounted views always belong to an Obsidian window, including pop-outs. */
export type ViewWindow = NonNullable<Document["defaultView"]>;
export type ViewDocument = Document & { defaultView: ViewWindow };

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Crop = Box;

export interface Flip {
  h: boolean;
  v: boolean;
}

export type Side = "left" | "right" | "top" | "bottom";
export type EdgeRoute = "straight" | "curve" | "elbow";
export type CanvasNodeType = "text" | "file" | "link" | "group";
export type CardKind =
  | "note"
  | "text"
  | "sticky"
  | "callout"
  | "checklist"
  | "table"
  | "mindmap"
  | "kanban"
  | "calendar"
  | "swatch"
  | "drawing"
  | "column";

export interface DrawingStroke {
  p: number[];
  s: number;
  c?: string;
  h?: boolean;
  [key: string]: unknown;
}

export interface DrawingPoint extends Point {
  pressure: number;
}

export interface RenderedStroke {
  index: number;
  points: DrawingPoint[];
  width: number;
  color: string;
  highlight: boolean;
}

export interface CalendarNote {
  id: string;
  date: string;
  text: string;
  color?: string;
  importance?: "low" | "medium" | "high";
  done?: boolean;
  [key: string]: unknown;
}

export interface CalendarDayStyle {
  color?: string;
  importance?: "low" | "medium" | "high";
  image?: string;
  [key: string]: unknown;
}

export interface MindmapTopicStyle {
  shape?: "rect" | "rounded-sm" | "rounded" | "pill" | "underline";
  fontSize?: number;
  fill?: string;
  fillOpacity?: number;
  textColor?: string;
  border?: boolean;
  borderColor?: string;
  borderOpacity?: number;
  borderWidth?: number;
  borderDash?: "solid" | "dashed" | "dotted";
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  [key: string]: unknown;
}

export interface MindmapTopic {
  id: string;
  text: string;
  children: MindmapTopic[];
  side?: "left" | "right";
  collapsed?: boolean;
  branchColor?: string;
  line?: string;
  style?: MindmapTopicStyle;
  [key: string]: unknown;
}

export interface MindmapExtra {
  id: string;
  parent: string;
  from: string;
  to: string;
  label?: string;
  dash?: "solid" | "dashed" | "dotted";
  width?: number;
  fill?: string;
  tint?: boolean;
  [key: string]: unknown;
}

export interface MindmapSummary extends MindmapExtra {
  topic: MindmapTopic;
}

export interface MindmapData {
  root: MindmapTopic;
  layout?: "left" | "right" | "both" | "down" | "up" | "list" | "timeline";
  theme?: string;
  size?: "compact" | "normal" | "large";
  align?: boolean;
  line?: string;
  branchColor?: string;
  boundaries?: MindmapExtra[];
  // Old summaries may lack a readable topic. Narrow with validSummary before rendering.
  summaries?: MindmapExtra[];
  [key: string]: unknown;
}

export interface FolioNodeData {
  kind?: CardKind;
  palette?: string;
  color?: string;
  name?: string;
  markdown?: boolean;
  fontFamily?: string;
  fontSize?: number;
  fontColor?: string;
  textAlign?: "left" | "center" | "right";
  border?: "solid" | "dashed" | "dotted" | "none";
  borderColor?: string;
  borderWidth?: number;
  radius?: number;
  shadow?: "none" | "small" | "medium" | "large";
  description?: string;
  descriptionHeight?: number;
  crop?: Crop | null;
  flipH?: boolean;
  flipV?: boolean;
  lockRatio?: boolean;
  showName?: boolean;
  link?: string;
  desc?: string;
  descH?: number;
  strokes?: DrawingStroke[];
  vw?: number;
  vh?: number;
  mm?: MindmapData;
  ox?: number;
  oy?: number;
  notes?: CalendarNote[];
  days?: Record<string, CalendarDayStyle>;
  title?: string;
  anchor?: string;
  mode?: "month" | "week";
  locked?: boolean;
  cellBg?: Array<Array<string | null>>;
  [key: string]: unknown;
}

export interface FolioEdgeData {
  from?: Point;
  to?: Point;
  fromT?: number;
  toT?: number;
  fromFloat?: boolean;
  toFloat?: boolean;
  fromTopic?: string;
  toTopic?: string;
  route?: EdgeRoute;
  bend?: number;
  manualBend?: boolean;
  autoRoute?: boolean;
  labelT?: number;
  palette?: string;
  width?: number;
  dash?: boolean;
  [key: string]: unknown;
}

export interface CanvasNode extends Rect {
  id: string;
  type: CanvasNodeType;
  color?: string;
  text?: string;
  file?: string;
  subpath?: string;
  url?: string;
  label?: string;
  background?: string;
  backgroundStyle?: "cover" | "repeat" | "contain";
  folio?: FolioNodeData;
  folioGroupExclusions?: string[];
  [key: string]: unknown;
}

export interface CanvasEdge {
  id: string;
  fromNode: string;
  toNode: string;
  fromSide?: Side;
  toSide?: Side;
  fromEnd?: "none" | "arrow";
  toEnd?: "none" | "arrow";
  color?: string;
  label?: string;
  folio?: FolioEdgeData;
  [key: string]: unknown;
}

export interface FolioCanvasData {
  lines?: CanvasEdge[];
  [key: string]: unknown;
}

export interface CanvasData {
  nodes?: CanvasNode[];
  edges?: CanvasEdge[];
  folio?: FolioCanvasData;
  [key: string]: unknown;
}

export interface CardUiState {
  editing?: boolean;
  renameColumn?: number | null;
  openDay?: string | null;
  [key: string]: unknown;
}

export interface CardUi {
  state: CardUiState;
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

// ---- Board and card wiring (shared by board.js, cards.js, table.js and calendar.js) ----

export interface PatchOptions {
  base?: string;
  /** false: fold the change into the current undo step instead of adding one. */
  history?: boolean;
  /** Re-run container layout after the change. */
  layout?: boolean;
  /** A folio field to copy onto every text card of the patched container. */
  columnFont?: string;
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

/** The view a Board lives in (CanvasView in plugin.js). */
export interface BoardView {
  app: import("obsidian").App;
  preferences?: Preferences;
  savePreferences?(): void;
  markdown(text: string, element: HTMLElement, path?: string): Promise<void>;
  scheduleSave(): void;
}

/** What a card renderer may ask of the board it sits on. Optional members may be missing in tests. */
export interface CardContext {
  app?: import("obsidian").App;
  file?: import("obsidian").TFile;
  selected: boolean;
  editing?: boolean;
  patch: (fields: Partial<CanvasNode>, options?: PatchOptions) => boolean | void;
  patchNode?: (id: string, fields: Partial<CanvasNode>) => void;
  isSelected: () => boolean;
  select: () => void;
  move: (event: PointerEvent) => void;
  icon?: (element: Element, name: string) => void;
  markdown?: (text: string, element: HTMLElement, path?: string, options?: { inline?: boolean }) => Promise<void>;
  renderTable: (host: HTMLElement, node: CanvasNode, context: CardContext) => ReturnType<typeof import("./table").renderTable>;
  nodes?: () => CanvasNode[];
  zoom?: () => number;
  grow?: (height: number) => void;
  reveal?: (id: string) => void;
  onEdit?: (editing?: boolean) => void;
  onToolsChange?: () => void;
  boardOwnsPointer?: () => boolean;
  pressGoesOuter?: () => boolean;
  previewColumnInk?: (color: string | null) => void;
  historyMark?: () => HistoryMark;
  restoreMark?: (mark: HistoryMark | null) => boolean;
  removeIfBlank?: () => void;
  trackTopic?: (
    event: PointerEvent,
    move: (pointer: PointerEvent) => void,
    finish: (pointer: PointerEvent) => void,
    cancel?: () => void,
  ) => void;
  dropTopic?: (sourceId: string, topicId: string, pointer: PointerLike, target: HTMLElement | null) => void;
  paragraphHint?: (event: PointerEvent | null) => "merge" | "new";
  dropParagraph?: (event: PointerEvent, block: string, rest: string) => void;
  startCrop?: () => void;
  keepDrawing?: () => void;
  replaceFile?: () => Promise<void>;
  viewImage?: (image: { src: string; alt: string }) => void;
  toolAnchor?: (label: string) => HTMLButtonElement | null;
}

/** What renderCard hands back to the board. */
export type CardController = ReturnType<typeof import("./cards").renderCard>;

/** One rendered node on the board. */
export interface BoardItem {
  el: HTMLDivElement;
  body: HTMLDivElement;
  node: CanvasNode;
  ctrl: CardController | null;
  key: string | null;
  order?: number;
  marqueeTopic?: string[];
}

export interface Preferences {
  grid: string;
  snap: boolean;
  gridSize: number;
  background: string;
  doubleClick: string;
  pasteText: string;
  blankDrag: string;
  hiddenTools: string[] | null;
  fontSize: number;
  edgeRoute: string;
  arrangeGap: number;
  toolbarSide: string;
  toolbarSize: string;
  toolOrder: string[];
  shortcuts: Record<string, string>;
  folders: string[];
  connectHover: boolean;
  dropEmptyText: boolean;
  textMerged?: boolean;
  toolsInMore?: boolean;
}

interface CalendarEntry {
  key: string;
  date: string;
  label: string;
  color?: string;
  importance?: CalendarNote["importance"];
  done: boolean;
}

export type CalendarItem = CalendarEntry & (
  | { note: CalendarNote; task?: never }
  | { task: { nodeId: string; line: number }; note?: never }
);

export interface CalendarUi extends CardUi {
  change(edit: (data: FolioNodeData) => void): void;
  view: (edit: (data: FolioNodeData) => void) => void;
  nodes(): CanvasNode[];
  select(): void;
  patchNode(id: string, fields: Partial<CanvasNode>): void;
  reveal(id: string): void;
  presetColor(color: string): string;
  optionStrip: typeof import("./options").optionStrip;
  imageUrl?(path: string): string;
  pickImage?(choose: (path: string) => void): void;
}

export interface ToolCommand {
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

/** First stroke of a new card, before the board allocates an id. */
export interface DrawingCard extends Rect {
  type: "text";
  text: string;
  folio: FolioNodeData & { kind: "drawing"; strokes: DrawingStroke[] };
}

/** Stroke being drawn, before it has a position in the saved list. */
export type PenStroke = Omit<RenderedStroke, "index">;
