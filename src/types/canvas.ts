export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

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
  endDate?: string;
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

type AppearanceData = {
  palette?: string;
  fontFamily?: string;
  fontSize?: number;
  fontColor?: string;
  textAlign?: "left" | "center" | "right";
  border?: "solid" | "dashed" | "dotted" | "none";
  borderColor?: string;
  borderWidth?: number;
  radius?: number;
  shadow?: "soft" | "lifted" | "none" | "small" | "medium" | "large";
};

export type GroupData = {
  groupExclusions?: string[];
};

export type ColumnData = {
  description?: string;
  descriptionHeight?: number;
};

/** What a link card's page said about itself. It holds only while `url` is the card's address. */
export type LinkPreview = {
  url: string;
  title?: string;
  description?: string;
  /** The page's picture, saved in the vault. */
  cover?: string;
};

export type FileData = {
  preview?: LinkPreview;
  noteView?: "body" | "title";
  newTab?: boolean;
  fileOnly?: boolean;
  captionArea?: boolean;
  showTitle?: boolean;
  showDomain?: boolean;
  address?: "full" | "none";
  crop?: Crop | null;
  flipH?: boolean;
  flipV?: boolean;
  lockRatio?: boolean;
  showName?: boolean;
  link?: string;
  caption?: string;
  captionHeight?: number;
};

export type DrawingData = {
  strokes?: DrawingStroke[];
  vw?: number;
  vh?: number;
};

export type MindmapFields = {
  mm?: MindmapData;
  ox?: number;
  oy?: number;
  /** The edges set by hand, from the middle of the central topic: the card reaches at least there. */
  mapFrame?: Partial<Record<Side, number>>;
};

export type CalendarData = {
  collectTasks?: boolean;
  showDone?: boolean;
  notes?: CalendarNote[];
  days?: Record<string, CalendarDayStyle>;
  title?: string;
  anchor?: string;
  mode?: "month" | "week";
  locked?: boolean;
};

type KanbanData = { laneWidth?: number };

export type TableData = {
  tableColumnWidth?: number;
  /** The table is as wide as its card and its cells wrap (set when fitting hits the width limit). */
  tableWrap?: boolean;
  cellBg?: Array<Array<string | null>>;
};

type SwatchData = {
  color?: string;
  name?: string;
};

export type TextKind = "note" | "text" | "sticky" | "callout" | "checklist";
type TextData = {
  markdown?: boolean;
  /** The width came from pasted text, not from the user: fitting may change it. A width set by hand drops it. */
  autoWidth?: boolean;
  /** The look (card or frameless text) whose space around the text the card keeps, when it has changed its look. */
  inset?: "note" | "text";
};

// Storage accepts additional fields. Only use validated fields when creating a new card.
export interface FolioNodeData extends AppearanceData, GroupData, ColumnData, FileData,
  DrawingData, MindmapFields, CalendarData, KanbanData, TableData, SwatchData, TextData {
  kind?: CardKind;
  [key: string]: unknown;
}

type CardPayloads = Record<TextKind, TextData> & {
  table: TableData;
  mindmap: Required<MindmapFields>;
  kanban: KanbanData;
  calendar: CalendarData;
  swatch: SwatchData & { color: string };
  drawing: Required<DrawingData>;
  column: ColumnData & GroupData;
};

// Unlike the disk envelope, constructors cannot mix fields from unrelated card kinds.
export type CardData<K extends CardKind = CardKind> = {
  [P in K]: AppearanceData & { kind: P } & CardPayloads[P]
}[K];

export type TextCardFields<K extends Exclude<CardKind, "column">> = {
  type: "text";
  text: string;
  folio: CardData<K>;
};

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
  schemaVersion?: number;
  lines?: CanvasEdge[];
  [key: string]: unknown;
}

export interface CanvasData {
  nodes?: CanvasNode[];
  edges?: CanvasEdge[];
  folio?: FolioCanvasData;
  [key: string]: unknown;
}

/** First stroke of a new card, before the board allocates an id. */
export interface DrawingCard extends Rect {
  type: "text";
  text: string;
  folio: CardData<"drawing">;
}

/** Stroke being drawn, before it has a position in the saved list. */
export type PenStroke = Omit<RenderedStroke, "index">;
