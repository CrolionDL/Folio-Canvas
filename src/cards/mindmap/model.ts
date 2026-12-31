import { t } from "../../i18n/index.ts";
import { readMindmap } from "../../core/schema.ts";
import type {
  CanvasNode, MindmapData, MindmapExtra, MindmapSummary, MindmapTopic,
  MindmapTopicStyle, Point, Rect, Side,
} from "../../types/canvas.ts";
import { boxOut } from "../../layout/geometry.ts";
import type { BranchLook } from "../../layout/routing.ts";
import { joinedTopics, placeJoined, rootSide, type TopicJoin } from "./joins.ts";
import { CLASSIC, classicColor } from "../../ui/color-controls.ts";

type MindmapFields = { type: "text", text: string, folio: { kind: "mindmap", mm: MindmapData, ox: number, oy: number } } & Pick<Rect, "width" | "height">;
type MapLevel = {
  fill: string;
  border: boolean;
  borderColor: string;
  borderWidth: number;
  shape: string;
  size: number;
  bold: boolean;
};
type TopicMatch = {
  topic: MindmapTopic;
  parent: MindmapTopic | null;
  index: number;
  summary?: MindmapSummary;
};
type ExtraField = "summaries" | "boundaries";
type Extras = Pick<MindmapData, ExtraField>;
type ExtraEdit = string | Partial<MindmapSummary>;
type TopicValue = string | MindmapTopicStyle;
type TopicBox = Rect & {
  topic: MindmapTopic;
  parent: TopicBox | null;
  children: TopicBox[];
  depth: number;
  branch: number;
  span: number;
  fontSize: number;
  side?: string;
  via?: string;
  /** At the end of a timeline, on its axis: a topic that others join. */
  tip?: boolean;
  summary?: MindmapSummary;
  first?: TopicBox;
  branchColor?: string;
  lineStyle?: string;
  underline?: boolean;
};
type Brace = {
  vertical: boolean;
  base: number;
  tip: number;
  from: number;
  to: number;
};
type LayoutExtras = {
  boundaries: (Rect & {
    entry: MindmapExtra;
    first: TopicBox;
    tab: number;
  })[];
  summaries: {
    entry: MindmapSummary;
    first: TopicBox;
    side: string;
    brace: Brace;
    box: TopicBox;
  }[];
};
/** How a line leaving a topic looks when it follows its map: see `BranchLook` in the router. */
type TopicLine = BranchLook & { color: string; width: number; tip?: boolean; past: number | null };
type TopicRects = Map<string, Rect & {
  path?: SVGElement;
  line: TopicLine;
  topic: MindmapTopic;
  contents: HTMLElement;
  el: HTMLElement;
  toggle?: HTMLElement;
  summary?: MindmapSummary;
}>;
const MAP_THEME_ACCENTS: Record<string,string> = {
  blue: '#427BAF', business: '#405D73', soft: '#9380A9', indigo: '#5B62B6',
  outline: '#687380', sky: '#409DCA', minimal: '#6E7882', mono: '#777777', navy: '#304B73', brace: '#6A6682',
};
// `left` and `up` are Folio additions; readers that do not know them may show them as `right`.
const MAP_LAYOUTS = (): [NonNullable<MindmapData["layout"]>,string][] => [['right', t("widget.right")], ['left', t("widget.left")], ['both', t("widget.bothSides")], ['down', t("widget.down")], ['up', t("widget.up")], ['timeline', t("widget.timeline")], ['list', t("widget.outline")]];
const MAP_THEMES = ['classic', 'vivid', ...Object.keys(MAP_THEME_ACCENTS)];
const VIVID_BRANCHES = ['#C34755', '#C47C22', '#83A337', '#278878', '#4084B5', '#825FBA'];
/**
 * Each theme styles three levels (root, first level, deeper) on its own: fill, border, shape,
 * size and weight, plus its line shape, branch colours and line widths. `fill` names a recipe
 * (see mapFill); `size` is the unscaled font size. Topic styles still override all of it.
 */
const mapLevel = (look: Partial<MapLevel>): MapLevel => ({ fill: 'none', border: false, borderColor: 'branch', borderWidth: 1.5, shape: 'rounded', size: 14, bold: false, ...look });
const CLASSIC_BRANCHES = CLASSIC().map((_, i) => classicColor(i + 1));
const MAP_THEME_STYLES: Record<string,{root:MapLevel,l1:MapLevel,l2:MapLevel,rootColor?:string,palette?:string[],line?:string,widths:number[]}> = {
  classic: {
    root: mapLevel({ fill: 'tint', border: true, borderWidth: 2, size: 18, bold: true }),
    l1: mapLevel({ fill: 'paper', border: true, borderWidth: 1 }),
    l2: mapLevel({ fill: 'paper', border: true, borderWidth: 1 }),
    rootColor: '#6B8CF7', palette: CLASSIC_BRANCHES, widths: [2, 1.25],
  },
  vivid: {
    root: mapLevel({ fill: 'solid', shape: 'rounded', size: 18, bold: true }),
    l1: mapLevel({ fill: 'solid', size: 15, bold: true }),
    l2: mapLevel({ shape: 'underline', borderWidth: 2, size: 13 }),
    rootColor: '#5E55D6', palette: VIVID_BRANCHES, widths: [2.5, 1.75],
  },
  blue: {
    root: mapLevel({ fill: 'solid', shape: 'pill', size: 18, bold: true }),
    l1: mapLevel({ fill: 'soft', size: 15 }),
    l2: mapLevel({ shape: 'underline', borderWidth: 1.5, size: 13 }),
    widths: [2.25, 1.5],
  },
  business: {
    root: mapLevel({ fill: 'solid', shape: 'rect', size: 18, bold: true }),
    l1: mapLevel({ fill: 'paper', border: true, borderWidth: 1.5, shape: 'rounded-sm', size: 14 }),
    l2: mapLevel({ fill: 'paper', border: true, borderWidth: 1, shape: 'rounded-sm', size: 13 }),
    line: 'elbow', widths: [1.75, 1.25],
  },
  soft: {
    root: mapLevel({ fill: 'paper', border: true, borderColor: 'var(--background-modifier-border)', shape: 'rounded', size: 18, bold: true }),
    l1: mapLevel({ shape: 'underline', borderWidth: 2.5, size: 15 }),
    l2: mapLevel({ shape: 'underline', borderWidth: 2, size: 13 }),
    rootColor: '#A898C8', palette: ['#B9A7E8', '#93B8E6', '#8FCFA6', '#E5BE62', '#EE9F9F', '#E8A3C8'], widths: [3, 2],
  },
  indigo: {
    root: mapLevel({ fill: 'solid', shape: 'pill', size: 18, bold: true }),
    l1: mapLevel({ fill: 'tint', border: true, shape: 'pill', size: 15 }),
    l2: mapLevel({ shape: 'underline', size: 13 }),
    widths: [2.25, 1.5],
  },
  outline: {
    root: mapLevel({ fill: 'paper', border: true, borderWidth: 2.5, shape: 'pill', size: 18, bold: true }),
    l1: mapLevel({ fill: 'paper', border: true, borderWidth: 2, shape: 'pill', size: 15 }),
    l2: mapLevel({ shape: 'underline', borderWidth: 1.5, size: 13 }),
    rootColor: '#7C5CD6', palette: CLASSIC_BRANCHES, widths: [2.25, 1.5],
  },
  sky: {
    root: mapLevel({ fill: 'tint', border: true, borderWidth: 2, shape: 'rect', size: 18, bold: true }),
    l1: mapLevel({ shape: 'underline', size: 15 }),
    l2: mapLevel({ shape: 'underline', borderWidth: 1, size: 13 }),
    line: 'straight', widths: [1.75, 1.25],
  },
  minimal: {
    root: mapLevel({ shape: 'underline', borderWidth: 3, size: 18, bold: true }),
    l1: mapLevel({ shape: 'underline', size: 15 }),
    l2: mapLevel({ shape: 'underline', borderWidth: 1, size: 13 }),
    line: 'arc', rootColor: '#5B62B6', palette: ['#5B62B6', '#9866D9', '#D0679A', '#45A66A'], widths: [2, 1.25],
  },
  mono: {
    root: mapLevel({ fill: 'paper', border: true, borderColor: 'var(--text-normal)', borderWidth: 2, shape: 'rounded-sm', size: 18, bold: true }),
    l1: mapLevel({ shape: 'underline', size: 15 }),
    l2: mapLevel({ shape: 'underline', borderWidth: 1, size: 13 }),
    line: 'rounded', widths: [1.75, 1.25],
  },
  navy: {
    root: mapLevel({ fill: 'solid', shape: 'rounded', size: 18, bold: true }),
    l1: mapLevel({ fill: 'strong', size: 15 }),
    l2: mapLevel({ fill: 'tint', shape: 'rounded-sm', size: 13 }),
    line: 'elbow', widths: [2, 1.5],
  },
  brace: {
    root: mapLevel({ fill: 'paper', border: true, borderColor: 'var(--text-normal)', shape: 'rect', size: 18, bold: true }),
    l1: mapLevel({ shape: 'rect', size: 15 }),
    l2: mapLevel({ shape: 'rect', size: 13 }),
    line: 'brace', widths: [1.5, 1.25],
  },
};

function mapTheme(mm: MindmapData) {
  return MAP_THEME_STYLES[typeof mm?.theme === 'string' && Object.hasOwn(MAP_THEME_STYLES, mm.theme) ? mm.theme : 'classic'];
}

function mapLook(mm: MindmapData, depth: number) {
  const theme = mapTheme(mm);
  return depth === 0 ? theme.root : depth === 1 ? theme.l1 : theme.l2;
}

/** The CSS colour for a level's fill recipe over its branch colour. */
function mapFill(fill: string, branch: string) {
  if (fill === 'paper') return 'var(--background-primary)';
  if (fill === 'soft') return 'var(--background-secondary)';
  if (fill === 'tint') return `color-mix(in srgb, ${branch} 21%, var(--background-primary))`;
  if (fill === 'solid') return branch;
  if (fill === 'strong') return `color-mix(in srgb, ${branch} 74%, #ffffff)`;
  return 'transparent';
}

function plainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function topicId() {
  return (typeof crypto === 'object' && crypto.randomUUID?.().replaceAll('-', '').slice(0, 16))
    || `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

function newTopic(text: string, side?: MindmapTopic["side"]): MindmapTopic {
  return { id: topicId(), text, children: [], ...(side ? { side } : {}) };
}

function newMindmapFields(options: import("../initial.ts").Initial = {}, example = false): MindmapFields {
  const root = newTopic(t("widget.centralTopic"));
  root.children = Array.from({ length: example ? 3 : options.branches ?? 0 }, (_, index) => {
    const child = newTopic(t("defaults.branch") + " " + (index + 1));
    if (example && index < 2) child.children.push(newTopic(index ? t("defaults.review") : t("defaults.sampleItem")));
    return child;
  });
  const mm: MindmapData = { root, layout: options.layout ?? 'right', theme: options.theme ?? 'classic',
    size: options.size ?? 'normal', align: options.align ?? false };
  const { bounds } = layoutMindmap(mm);
  const ox = Math.ceil(14 - bounds.left);
  const oy = Math.ceil(14 - bounds.top);
  return {
    type: 'text', text: root.text, width: Math.ceil(bounds.right + ox + 14), height: Math.ceil(bounds.bottom + oy + 14),
    folio: { kind: 'mindmap', mm, ox, oy },
  };
}

/**
 * A mind map from text: the first line is the central topic; the lines after it are its branches,
 * nested by indentation, list markers dropped.
 */
function mindmapFromOutline(text: string): MindmapFields {
  const lines = String(text).split(/\r?\n/).filter((line) => line.trim()).map((line) => ({
    depth: (line.replace(/\t/g, '  ').match(/^ */) as RegExpMatchArray)[0].length,
    text: topicLines(line)[0] || line.trim(),
  }));
  const root = newTopic((lines.shift()?.text || t("widget.centralTopic")).replace(/^#+\s*/, ''));
  const stack = [{ depth: -1, topic: root }];
  for (const line of lines) {
    while (stack.length > 1 && (stack.at(-1) as typeof stack[number]).depth >= line.depth) stack.pop();
    const topic = newTopic(line.text);
    (stack.at(-1) as typeof stack[number]).topic.children.push(topic);
    stack.push({ depth: line.depth, topic });
  }
  const mm: MindmapData = { root, layout: 'right', theme: 'classic', size: 'normal', align: false };
  const { bounds } = layoutMindmap(mm);
  const ox = Math.ceil(14 - bounds.left);
  const oy = Math.ceil(14 - bounds.top);
  return {
    type: 'text', text: root.text, width: Math.ceil(bounds.right + ox + 14), height: Math.ceil(bounds.bottom + oy + 14),
    folio: { kind: 'mindmap', mm, ox, oy },
  };
}

function updateTree(root: MindmapTopic, id: string, change: (topic:MindmapTopic)=>MindmapTopic|null): MindmapTopic | null {
  if (root.id === id) return change(root);
  const children: MindmapTopic[] = [];
  let changed = false;
  for (const child of root.children) {
    const next = updateTree(child, id, change);
    if (next !== child) changed = true;
    if (next) children.push(next);
  }
  return changed ? { ...root, children } : root;
}

function findTopic(root: MindmapTopic, id: string): TopicMatch | null {
  const pending: TopicMatch[] = [{ topic: root, parent: null, index: -1 }];
  while (pending.length) {
    const current = (pending.pop() as TopicMatch);
    if (current.topic.id === id) return current;
    for (const [index, topic] of current.topic.children.entries()) pending.push({ topic, parent: current.topic, index });
  }
  return null;
}

function topicMove(mm: MindmapData, id: string, destination: string) {
  const source = findTopic(mm.root, id);
  if (!source?.parent || source.parent.id === destination || findTopic(source.topic, destination)) return mm;
  if (!findTopic(mm.root, destination)) return mm;
  const withoutSource = updateTree(mm.root, id, () => null);
  if (!withoutSource) return mm;
  const root = updateTree(withoutSource, destination, (target) => ({
    ...target, collapsed: false, children: [...target.children, source.topic],
  }));
  if (!root) return mm;
  return readMindmap({ mm: { ...mm, root } }) || mm;
}

/** Put a branch right before or after another topic, among that topic's siblings. */
function topicReorder(mm: MindmapData, id: string, anchorId: string, after: boolean) {
  const source = findTopic(mm.root, id);
  const anchor = findTopic(mm.root, anchorId);
  if (!source?.parent || !anchor?.parent || id === anchorId || findTopic(source.topic, anchorId)) return mm;
  const parentId = anchor.parent.id;
  let base = mm.root;
  let moved = source.topic;
  if (mm.layout === 'both' && (parentId === base.id || source.parent.id === base.id)) {
    // Sides not chosen alternate by position: fix them first, so only the moved branch can change side.
    base = { ...base, children: base.children.map((child, i) => ({ ...child, side: rootSide(child, i) })) };
    if (parentId === base.id) moved = { ...moved, side: rootSide(anchor.topic, anchor.index) };
  }
  const siblings = (parent: MindmapTopic) => parent.children.filter((child, i) =>
    mm.layout !== 'both' || parent.id !== base.id || rootSide(child, i) === moved.side).map((child) => child.id).join();
  const without = updateTree(base, id, () => null);
  const root = without && updateTree(without, parentId, (parent) => {
    const children = [...parent.children];
    children.splice(children.findIndex((child) => child.id === anchorId) + (after ? 1 : 0), 0, moved);
    return { ...parent, children };
  });
  if (!root) return mm;
  const landed = findTopic(root, id)?.parent;
  if (source.parent.id === parentId && landed && siblings(source.parent) === siblings(landed)) return mm;
  const next = readMindmap({ mm: { ...mm, root } });
  return next ? reanchorExtras(pruneExtras(next, new Set(), mm), mm, id) : mm;
}

/** A boundary or summary keeps its topics when one of them moves within it, and lets go of one moved away. */
function reanchorExtras(mm: MindmapData, before: MindmapData, id: string) {
  const next = { ...mm };
  for (const field of EXTRA_FIELDS) {
    if (!Array.isArray(mm[field])) continue;
    next[field] = mm[field].map((entry) => {
      const old = validExtra(entry) && before[field]?.find((item) => validExtra(item) && item.id === entry.id);
      const run = old && extraRun(before, old);
      const children = run && findTopic(mm.root, run.parent.id)?.topic.children;
      if (!run || !children || !run.topics.some((topic) => topic.id === id)) return entry;
      const places = (ids: string[]) => ids.map((item) => children.findIndex((child) => child.id === item)).filter((i) => i >= 0).sort((a, b) => a - b);
      const all = places(run.topics.map((topic) => topic.id));
      const rest = places(run.topics.map((topic) => topic.id).filter((item) => item !== id));
      const kept = !rest.length || all[all.length - 1] - all[0] === all.length - 1 ? all : rest;
      return kept.length ? { ...entry, from: children[kept[0]].id, to: children[kept[kept.length - 1]].id } : entry;
    });
  }
  return next;
}

/** The sibling a branch trades places with, one step earlier or later; on a two-sided map, on its own side. */
function topicNeighbour(mm: MindmapData, id: string, later: boolean) {
  const match = locateTopic(mm, id);
  if (!match?.parent) return null;
  const sided = mm.layout === 'both' && match.parent.id === mm.root.id;
  const siblings = match.parent.children.filter((child, i) => !sided || rootSide(child, i) === rootSide(match.topic, match.index));
  return siblings[siblings.findIndex((child) => child.id === id) + (later ? 1 : -1)]?.id ?? null;
}

function topicChange(mm: MindmapData, id: string, action: string, value?: TopicValue): MindmapData {
  if (action === 'delete' && mm.root.id === id) return mm;
  const summary = summaryOfTopic(mm, id);
  if (summary && (action === 'delete' || action === 'sibling')) return action === 'delete' ? summaryTopicChange(mm, summary, action, value) : mm;
  // A summary's topic and its subtopics change as a little tree of their own.
  const holder = summary || (!findTopic(mm.root, id) && locateTopic(mm, id)?.summary);
  if (holder) {
    const tree = summaryTree(holder);
    if (!tree || action === 'move') return summary ? summaryTopicChange(mm, summary, action, value) : mm;
    const inner = topicChange({ root: tree, layout: 'right' }, id, action, value);
    return inner.root === tree ? mm : extraChange(mm, 'summaries', holder.id, { topic: inner.root });
  }
  if (action === 'move') {
    if (typeof value !== 'string') return mm;
    const moved = topicMove(mm, id, value);
    return moved === mm ? mm : pruneExtras(moved, new Set(), mm);
  }
  if (action === 'before' || action === 'after') {
    return typeof value === 'string' ? topicReorder(mm, id, value, action === 'after') : mm;
  }
  if (action === 'sibling') {
    if (typeof value !== 'string') return mm;
    const match = findTopic(mm.root, id);
    if (!match) return mm;
    if (!match.parent) return topicChange(mm, id, 'add', value);
    const side = mm.layout === 'both' && match.parent.id === mm.root.id ? rootSide(match.topic, match.index) : undefined;
    const children = [...match.parent.children];
    children.splice(match.index + 1, 0, newTopic(value, side));
    const root = updateTree(mm.root, match.parent.id, (parent) => ({ ...parent, children }));
    return root ? { ...mm, root } : mm;
  }
  const removed: Set<string> = new Set();
  const root = updateTree(mm.root, id, (topic) => {
    if (action === 'text' && typeof value === 'string') return topic.text === value ? topic : { ...topic, text: value };
    if (action === 'style') return { ...topic, style: { ...topic.style, ...(value as MindmapTopicStyle) } };
    if (action === 'branchColor' && (value === undefined || typeof value === 'string')) return { ...topic, branchColor: value || undefined };
    if (action === 'collapse') return { ...topic, collapsed: !topic.collapsed };
    if (action === 'add' && typeof value === 'string') {
      const side = mm.layout === 'both' && id === mm.root.id ? rootSide({}, topic.children.length) : undefined;
      return { ...topic, collapsed: false, children: [...topic.children, newTopic(value, side)] };
    }
    if (action === 'delete') {
      const pending = [topic];
      while (pending.length) {
        const next = (pending.pop() as MindmapTopic);
        removed.add(next.id);
        pending.push(...next.children);
      }
      return null;
    }
    return topic;
  });
  if (!root || root === mm.root) return mm;
  const next = { ...mm, root };
  // A valid branch can become too deep when attached to another tree.
  if (action === 'add' && !readMindmap({ mm: next })) return mm;
  return removed.size ? pruneExtras(next, removed, mm) : next;
}

// ── Boundaries (Boundary) and summaries (Summary) ─────────────────────────
// Stored as { id, parent, from, to } over a run of sibling topics, where
// parent '' stands for the whole map (a run of just the central topic). A summary also has a
// topic of its own; a boundary may have a label, a dash ('solid' or 'dashed') and a fill ('none').

const WHOLE_MAP = '';
const EXTRA_FIELDS: ExtraField[] = ['summaries', 'boundaries'];
// The board's own clipboard type: cards copied on a Folio board.
const CANVAS_CLIPBOARD = 'application/x-folio-canvas';

function validExtra(entry: MindmapExtra) {
  return plainObject(entry) && typeof entry.id === 'string' && typeof entry.parent === 'string'
    && typeof entry.from === 'string' && typeof entry.to === 'string';
}

function validSummary(entry: MindmapExtra): entry is MindmapSummary {
  return validExtra(entry) && plainObject(entry.topic) && typeof entry.topic.id === 'string' && !!entry.topic.id
    && typeof entry.topic.text === 'string';
}

function summaryOfTopic(mm: MindmapData, id: string) {
  return Array.isArray(mm.summaries) ? mm.summaries.find((entry): entry is MindmapSummary => validSummary(entry) && entry.topic.id === id) : undefined;
}

/** A summary's own topic when it and everything under it can be read (it can have subtopics). */
function summaryTree(entry: MindmapExtra) {
  if (!validSummary(entry)) return null;
  const pending: [MindmapTopic, number][] = [[entry.topic, 0]];
  const ids = new Set();
  while (pending.length) {
    const [topic, depth] = (pending.pop() as [MindmapTopic, number]);
    if (!plainObject(topic) || typeof topic.id !== 'string' || !topic.id || ids.has(topic.id)
      || typeof topic.text !== 'string' || !Array.isArray(topic.children) || depth > 200) return null;
    ids.add(topic.id);
    for (const child of topic.children) pending.push([child, depth + 1]);
  }
  return entry.topic;
}

/** Where a topic is: in the map's tree, or under a summary (then `summary` names that summary). */
function locateTopic(mm: MindmapData, id: string): TopicMatch | null {
  const found = findTopic(mm.root, id);
  if (found) return found;
  for (const entry of Array.isArray(mm.summaries) ? mm.summaries : []) {
    const tree = summaryTree(entry);
    const match = tree && findTopic(tree, id);
    if (match && validSummary(entry)) return { ...match, summary: entry };
  }
  return null;
}

/** The topics from the root down to a topic of the tree. */
function topicPath(root: MindmapTopic, id: string) {
  const trail: MindmapTopic[] = [];
  const walk = (topic: MindmapTopic): boolean => {
    trail.push(topic);
    if (topic.id === id) return true;
    for (const child of topic.children) if (walk(child)) return true;
    trail.pop();
    return false;
  };
  return walk(root) ? trail : null;
}

/** Text pasted onto a topic: one topic per line, without blank lines or list markers. */
function topicLines(text: string) {
  return String(text).split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[-*+•]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)/, '').trim())
    .filter((line) => line.length > 0);
}

/** A branch as a Markdown outline (the plain text of copied topics). */
function topicOutline(topic: MindmapTopic, depth: number = 0): string[] {
  return [`${'  '.repeat(depth)}- ${topic.text.replace(/\s*\n\s*/g, ' ')}`, ...topic.children.flatMap((child) => topicOutline(child, depth + 1))];
}

/** The picked topics without those inside another picked one's branch. */
function outermostTopics(mm: MindmapData, ids: string[]) {
  const present = ids.map(id => findTopic(mm.root, id)?.topic).filter(topic => topic !== undefined);
  return present.filter(topic => !present.some(other => other !== topic && findTopic(other, topic.id)));
}

/** The sibling run of an entry: its parent's children from `from` to `to`, or null when gone. */
function extraRun(mm: MindmapData, entry: MindmapExtra) {
  if (!validExtra(entry)) return null;
  const parent = entry.parent === WHOLE_MAP ? { id: WHOLE_MAP, children: [mm.root] } : findTopic(mm.root, entry.parent)?.topic;
  if (!parent) return null;
  const a = parent.children.findIndex((child) => child.id === entry.from);
  const b = parent.children.findIndex((child) => child.id === entry.to);
  const found = [a, b].filter((index) => index >= 0);
  if (found.length === 0) return null;
  const lo = Math.min(...found);
  const hi = Math.max(...found);
  return { parent, lo, hi, topics: parent.children.slice(lo, hi + 1) };
}

/**
 * Drop entries whose run is gone and re-anchor the rest on their run's ends. Entries Folio cannot
 * read are kept as they are, unless they name a topic in `removed`.
 */
function pruneExtras(mm: MindmapData, removed: Set<string> = new Set(), before: MindmapData | null = null) {
  if (!EXTRA_FIELDS.some((field) => Array.isArray(mm[field]))) return mm;
  const next = { ...mm };
  for (const field of EXTRA_FIELDS) {
    if (!Array.isArray(mm[field])) continue;
    const kept = [];
    for (const entry of mm[field]) {
      if (!validExtra(entry)) {
        if (!plainObject(entry) || !['parent', 'from', 'to'].some((key) => typeof entry[key] === 'string' && removed.has(entry[key]))) kept.push(entry);
        continue;
      }
      // A run that lost its first or last topic keeps the topics of it that are still there.
      const old = before && extraRun(before, entry);
      const parent = entry.parent === WHOLE_MAP ? { children: [mm.root] } : findTopic(mm.root, entry.parent)?.topic;
      const survivors = old && parent ? old.topics.filter((topic) => parent.children.some((child) => child.id === topic.id)) : [];
      const run = survivors.length ? { topics: survivors } : extraRun(mm, entry);
      if (!run) continue;
      const from = run.topics[0].id;
      const to = (run.topics.at(-1) as MindmapTopic).id;
      kept.push(entry.from === from && entry.to === to ? entry : { ...entry, from, to });
    }
    next[field] = kept;
  }
  return next;
}

/**
 * Add a boundary or a summary around one topic, or around several: then the run is the stretch of
 * siblings (under the topics' closest common parent) that holds them all. Returns { mm, id } (id:
 * the entry's, or the summary topic's).
 */
function addExtra(mm: MindmapData, ids: string|string[], kind: string) {
  const existing = kind === 'summary' ? mm.summaries : mm.boundaries;
  if (existing !== undefined && !Array.isArray(existing)) return null;
  const paths = ((Array.isArray(ids) ? ids : [ids]).map((id) => topicPath(mm.root, id)).filter(Boolean) as MindmapTopic[][]);
  if (!paths.length) return null;
  let shared = 0;
  while (paths.every((path) => path.length > shared + 1 && path[shared + 1].id === paths[0][shared + 1].id)) shared += 1;
  // paths[*][shared] is the closest topic they all sit under (or are).
  let parent = paths[0][shared - 1] || null;
  let from = paths[0][shared];
  let to = from;
  if (!paths.some((path) => path.length === shared + 1)) {
    parent = paths[0][shared];
    const children = parent.children;
    const indices = paths.map((path) => children.indexOf(path[shared + 1]));
    let lo = Math.min(...indices), hi = Math.max(...indices);
    // Beside the central topic of a two-sided map a run keeps to one side.
    if (mm.layout === 'both' && parent.id === mm.root.id) {
      const side = rootSide(children[lo], lo);
      for (let i = lo; i <= hi; i++) if (rootSide(children[i], i) !== side) { lo = hi = indices[0]; break; }
    }
    from = children[lo];
    to = children[hi];
  }
  const entry: MindmapExtra & {topic?:MindmapTopic} = { id: topicId(), parent: parent ? parent.id : WHOLE_MAP, from: from.id, to: to.id };
  if (kind === 'summary') {
    entry.topic = newTopic(t("widget.summary"));
    return { mm: { ...mm, summaries: [...(mm.summaries || []), (entry as MindmapSummary)] }, id: entry.topic.id };
  }
  return { mm: { ...mm, boundaries: [...(mm.boundaries || []), entry] }, id: entry.id };
}

/** Change one boundary or summary: 'grow-start', 'grow-end', 'shrink-start', 'shrink-end', 'delete', or fields. */
function extraChange(mm: MindmapData, field: ExtraField, id: string, change: ExtraEdit) {
  const list = Array.isArray(mm[field]) ? mm[field] : [];
  const index = list.findIndex((entry) => validExtra(entry) && entry.id === id);
  if (index < 0) return mm;
  const entry = list[index];
  let next: MindmapExtra | null = entry;
  if (change === 'delete') next = null;
  else if (typeof change === 'string') {
    const run = extraRun(mm, entry);
    if (!run) return mm;
    let { lo, hi } = run;
    if (change === 'grow-start') lo -= 1;
    if (change === 'grow-end') hi += 1;
    if (change === 'shrink-start') lo += 1;
    if (change === 'shrink-end') hi -= 1;
    const children = run.parent.children;
    if (lo < 0 || hi >= children.length || lo > hi) return mm;
    // A run beside the central topic of a two-sided map stays on one side.
    if (mm.layout === 'both' && run.parent.id === mm.root.id) {
      const side = rootSide(children[lo], lo);
      for (let i = lo; i <= hi; i++) if (rootSide(children[i], i) !== side) return mm;
    }
    next = { ...entry, from: children[lo].id, to: children[hi].id };
  } else {
    next = { ...entry, ...change };
    for (const [key, value] of Object.entries(change)) if (value === undefined) delete next[key];
  }
  const entries = list.flatMap((item, i) => i === index ? (next ? [next] : []) : [item]);
  const result = { ...mm, [field]: entries };
  if (!entries.length) delete result[field];
  return result;
}

function summaryTopicChange(mm: MindmapData, summary: MindmapSummary, action: string, value?: TopicValue) {
  if (action === 'delete') return extraChange(mm, 'summaries', summary.id, 'delete');
  const topic = summary.topic;
  let changed = topic;
  if (action === 'text' && typeof value === 'string' && topic.text !== value) changed = { ...topic, text: value };
  if (action === 'style') changed = { ...topic, style: { ...topic.style, ...(value as MindmapTopicStyle) } };
  if (changed === topic) return mm;
  return extraChange(mm, 'summaries', summary.id, { topic: changed });
}

/** Every topic id in a subtree. */
function subtreeIds(topic: MindmapTopic, ids: Set<string> = new Set()) {
  const pending = [topic];
  while (pending.length) {
    const next = (pending.pop() as MindmapTopic);
    ids.add(next.id);
    pending.push(...next.children);
  }
  return ids;
}

/**
 * Take a topic and its branch out of a map. Returns { mm, topic, extras }: the map without it,
 * the branch (as a new central topic), and the boundaries and summaries that lay inside it.
 */
function extractTopic(mm: MindmapData, id: string) {
  const match = findTopic(mm.root, id);
  if (!match?.parent) return null;
  const inside = subtreeIds(match.topic);
  const extras: Extras = {};
  const root = updateTree(mm.root, id, () => null);
  if (!root) return null;
  const rest = { ...mm, root };
  for (const field of EXTRA_FIELDS) {
    if (!Array.isArray(mm[field])) continue;
    const moved = mm[field].filter((entry) => validExtra(entry) && entry.parent !== WHOLE_MAP && inside.has(entry.parent));
    if (moved.length) extras[field] = moved;
    rest[field] = mm[field].filter((entry) => !moved.includes(entry));
  }
  const { side, ...topic } = match.topic;
  return { mm: pruneExtras(rest, inside, mm), topic, extras };
}

/** Give a branch fresh ids where they clash with a map's, and follow them in its extras. */
function freshBranch(mm: MindmapData, topic: MindmapTopic, extras: Extras) {
  const taken = subtreeIds(mm.root);
  for (const entry of Array.isArray(mm.summaries) ? mm.summaries : []) {
    const tree = summaryTree(entry);
    if (tree) subtreeIds(tree, taken);
    else if (validSummary(entry)) taken.add(entry.topic.id);
  }
  const renamed: Map<string,string> = new Map();
  const copy = (item: MindmapTopic): MindmapTopic => {
    const id = taken.has(item.id) || renamed.has(item.id) ? topicId() : item.id;
    if (id !== item.id) renamed.set(item.id, id);
    return { ...item, id, children: item.children.map(copy) };
  };
  const branch = copy(topic);
  if (!renamed.size) return { topic: branch, extras };
  const map = (value: string) => renamed.get(value) ?? value;
  const moved: Extras = {};
  for (const field of EXTRA_FIELDS) {
    if (extras[field]) moved[field] = extras[field].map((entry) => ({
      ...entry, parent: map(entry.parent), from: map(entry.from), to: map(entry.to),
    }));
  }
  return { topic: branch, extras: moved };
}

/** Attach a branch (from extractTopic) under a topic of another map. */
function graftTopic(mm: MindmapData, targetId: string, topic: MindmapTopic, extras: Extras = {}) {
  if (!findTopic(mm.root, targetId)) return null;
  // Never replace opaque extension data with a new list or discard incoming extras.
  if (EXTRA_FIELDS.some(field => extras[field]?.length && mm[field] !== undefined && !Array.isArray(mm[field]))) return null;
  const fresh = freshBranch(mm, topic, extras);
  const root = updateTree(mm.root, targetId, (target) => {
    const side = mm.layout === 'both' && target.id === mm.root.id ? rootSide({}, target.children.length) : undefined;
    return { ...target, collapsed: false, children: [...target.children, { ...fresh.topic, ...(side ? { side } : {}) }] };
  });
  if (!root) return null;
  const next = readMindmap({ mm: { ...mm, root } });
  if (!next) return null;
  for (const field of EXTRA_FIELDS) {
    if (fresh.extras[field]?.length) next[field] = [...(mm[field] || []), ...fresh.extras[field]];
  }
  return next;
}

/** A new mind map card around a branch, in the look of the map it came from. */
function mindmapFromTopic(topic: MindmapTopic, base: MindmapData, extras: Extras = {}): MindmapFields {
  const mm: MindmapData = { root: topic, layout: base.layout || 'right', theme: base.theme || 'classic', size: base.size || 'normal', align: !!base.align };
  for (const key of ['line', 'branchColor']) if (base[key] !== undefined) mm[key] = base[key];
  for (const field of EXTRA_FIELDS) if (extras[field]?.length) mm[field] = extras[field];
  const { bounds } = layoutMindmap(mm);
  const ox = Math.ceil(14 - bounds.left);
  const oy = Math.ceil(14 - bounds.top);
  return {
    type: 'text', text: topic.text, width: Math.ceil(bounds.right + ox + 14), height: Math.ceil(bounds.bottom + oy + 14),
    folio: { kind: 'mindmap', mm, ox, oy },
  };
}

// Older IMEs send 229 before isComposing becomes true.
function mapKeyboardAction(event: Pick<KeyboardEvent, "isComposing" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey" | "key"> & { keyCode?: number }) {
  if (event.isComposing || event.keyCode === 229 || event.ctrlKey || event.metaKey || event.shiftKey) return '';
  const key = event.key;
  if (event.altKey) return key === 'ArrowUp' ? 'earlier' : key === 'ArrowDown' ? 'later' : '';
  if (key === 'Tab') return 'add';
  if (key === 'Enter') return 'sibling';
  if (key === 'Delete' || key === 'Backspace') return 'delete';
  if (key === 'F2') return 'edit';
  if (key === 'F10') return 'actions';
  if (key === 'Escape') return 'board';
  return ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(key) ? key : '';
}

function nextVisibleTopic(topicRects: TopicRects, id: string, direction: string) {
  const origin = topicRects.get(id);
  if (!origin) return null;
  const horizontal = direction === 'ArrowLeft' || direction === 'ArrowRight';
  const sign = direction === 'ArrowLeft' || direction === 'ArrowUp' ? -1 : 1;
  const center = (box: Rect) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
  const start = center(origin);
  let closest: string|null = null;
  let bestScore = Infinity;
  for (const [other, rect] of topicRects) {
    const target = center(rect);
    const dx = target.x - start.x;
    const dy = target.y - start.y;
    const primary = sign * (horizontal ? dx : dy);
    if (primary < 1) continue;
    const across = horizontal ? dy : dx;
    const score = Math.hypot(primary, across * 2.5);
    if (score < bestScore) {
      closest = other;
      bestScore = score;
    }
  }
  return closest;
}

const TOPIC_SHAPES = ['rect', 'rounded-sm', 'rounded', 'pill', 'underline'];

/** A topic's shape and the width of its border: its level's look under its own style. */
function topicEdge(topic: MindmapTopic, look: MapLevel) {
  const style: MindmapTopicStyle = plainObject(topic.style) ? topic.style : {};
  const shape = style.shape && TOPIC_SHAPES.includes(style.shape) ? style.shape : look.shape;
  let width = shape === 'underline' || look.border ? look.borderWidth : style.border === true || style.borderColor ? 1.5 : 0;
  if (typeof style.borderWidth === 'number' && style.borderWidth >= 0 && style.borderWidth <= 10) width = style.borderWidth;
  return { shape, width };
}

/** How text wraps for real: the box `text` takes when no wider than `maxWidth`. */
type TopicMeasure = (text: string, font: { size: number; bold: boolean; italic: boolean; family?: string }, maxWidth: number) => { width: number; height: number } | null;
type OpenTopicMeasure = () => { measure: TopicMeasure; close: () => void };
let openMeasure: OpenTopicMeasure | null = null;
/** The view supplies the measurer; without one (no page to measure in) sizes are estimated. */
function setTopicMeasure(open: OpenTopicMeasure | null) {
  openMeasure = open;
}

function topicSize(topic: MindmapTopic, scale: number, root: boolean, look: MapLevel, measure?: TopicMeasure, family?: string) {
  const base = look.size;
  const requested = topic.style?.fontSize;
  const fontSize = (typeof requested === 'number' && Number.isFinite(requested) && requested >= 8 && requested <= 72 ? requested : base) * scale;
  const maxUnits = root ? 19 : 22;
  let measured = 0;
  let lineCount = 0;
  for (const line of topic.text.split('\n')) {
    const units = Array.from(line).reduce((sum, char) => sum + (/^[\u0020-\u024f]$/.test(char) ? 0.59 : 1), 0);
    measured = Math.max(measured, Math.min(units, maxUnits));
    lineCount += Math.max(1, Math.ceil(units / maxUnits));
  }
  const edge = topicEdge(topic, look);
  const sides = edge.shape === 'underline' ? 0 : edge.width * 2;
  const ends = edge.shape === 'underline' ? edge.width : edge.width * 2;
  // The estimate allows for a border of up to 2 a side; a wider one adds to the box, not to the text's cost.
  const extra = Math.max(0, sides - 4);
  const smallest = { width: (root ? 64 : 40) + extra, height: root ? 42 : 31 };
  // As wide as its longest line up to this, then the text wraps.
  const maxInner = Math.ceil(maxUnits * fontSize + 38) + extra - sides - 20;
  let width = Math.ceil(Math.max(smallest.width, measured * fontSize + 38 + extra));
  let height = Math.ceil(Math.max(smallest.height, lineCount * fontSize * 1.42 + 12 + Math.max(0, ends - 4)));
  const style: MindmapTopicStyle = plainObject(topic.style) ? topic.style : {};
  const box = topic.text && measure?.(topic.text, {
    size: fontSize, bold: typeof style.bold === 'boolean' ? style.bold : look.bold, italic: Boolean(style.italic), family,
  }, maxInner);
  if (box) {
    width = Math.max(smallest.width, Math.ceil(box.width + sides + 20));
    height = Math.max(smallest.height, Math.ceil(box.height + ends + 8));
  }
  return { fontSize, width, height };
}

/** `joins` are the lines of the map that lead topics into others: those stand midway between what leads into them. */
function layoutMindmap(mm: MindmapData, family?: string, joins: TopicJoin[] = []) {
  const probe = openMeasure?.();
  try {
    return arrangeMindmap(mm, probe?.measure, family, joins);
  } finally {
    probe?.close();
  }
}

function arrangeMindmap(mm: MindmapData, measure?: TopicMeasure, family?: string, joins: TopicJoin[] = []) {
  const layout = mm.layout && ['left', 'both', 'down', 'up', 'list', 'timeline'].includes(mm.layout) ? mm.layout : 'right';
  const timeline = layout === 'timeline';
  const vertical = layout === 'down' || layout === 'up' || timeline;
  const scale = mm.size === 'compact' ? 0.85 : mm.size === 'large' ? 1.22 : 1;
  const gap = (layout === 'timeline' ? 78 : 58) * scale;
  const spread = 13 * scale;
  const levels: number[] = [];
  const rects: TopicBox[] = [];
  const make = (topic: MindmapTopic, parent: TopicBox|null, depth: number, branch: number): TopicBox => {
    const box: TopicBox = { topic, parent, depth, branch, x: 0, y: 0, span: 0, children: [], ...topicSize(topic, scale, depth === 0, mapLook(mm, depth), measure, family) };
    rects.push(box);
    levels[depth] = Math.max(levels[depth] || 0, vertical ? box.height : box.width);
    box.children = topic.collapsed ? [] : topic.children.map((child, i) => make(child, box, depth + 1, depth ? branch : i));
    return box;
  };
  const root = make(mm.root, null, 0, 0);
  const joined = joinedTopics(rects, mm, layout, joins);
  const rows = (box: TopicBox) => box.children.filter((child) => !joined.has(child));
  const measureSpan = (box: TopicBox) => {
    box.children.forEach(measureSpan);
    box.span = Math.max((box.via ? box.via === 'down' : vertical) ? box.width : box.height, rows(box).reduce((sum, child) => sum + child.span + spread, -spread));
  };
  measureSpan(root);
  root.x = -root.width / 2;
  root.y = -root.height / 2;

  const placeBranch = (all: TopicBox[], center: number, side: string) => {
    const children = all.filter((child) => !joined.has(child));
    const total = children.reduce((sum, child) => sum + child.span + spread, -spread);
    let position = center - total / 2;
    for (const child of children) {
      const axisCenter = position + child.span / 2;
      const parent = (child.parent as TopicBox);
      if (side === 'up' || side === 'down') {
        child.x = axisCenter - child.width / 2;
        const extent = mm.align && !parent.summary ? levels[parent.depth] : parent.height;
        child.y = side === 'up' ? parent.y + parent.height - extent - gap - child.height : parent.y + extent + gap;
      } else {
        const extent = mm.align && !parent.summary && !vertical ? levels[parent.depth] : parent.width;
        child.x = side === 'left' ? parent.x + parent.width - extent - gap - child.width : parent.x + extent + gap;
        child.y = axisCenter - child.height / 2;
      }
      placeBranch(child.children, axisCenter, side);
      position += child.span + spread;
    }
  };

  if (timeline) {
    let x = root.x + root.width + gap;
    for (const [i, child] of rows(root).entries()) {
      const isAbove = i % 2 === 0;
      const center = x + child.span / 2;
      child.x = center - child.width / 2;
      child.y = isAbove ? -34 * scale - child.height : 34 * scale;
      placeBranch(child.children, center, isAbove ? 'up' : 'down');
      x += child.span + spread * 2;
    }
  } else if (layout === 'list') {
    let y = root.y + root.height + spread;
    for (const child of rects.slice(1)) {
      child.x = root.x + child.depth * 28;
      child.y = y;
      y += child.height + spread;
    }
  } else if (layout === 'both') {
    const left: TopicBox[] = [];
    const right: TopicBox[] = [];
    root.children.forEach((box, i) => (rootSide(box.topic, i) === 'left' ? left : right).push(box));
    placeBranch(left, 0, 'left');
    placeBranch(right, 0, 'right');
  } else if (layout === 'left' || layout === 'down' || layout === 'up') {
    placeBranch(root.children, 0, layout);
  } else {
    placeBranch(root.children, 0, 'right');
  }

  placeJoined(joined, rects, { layout, gap, spread, levels: mm.align ? levels : null, placeBranch });

  // A summary's own subtopics grow out past it, on its side, like the topics one level below its run.
  const growSummary = (box: TopicBox, side: string) => {
    if (!box.summary || !box.first) return;
    const tree = summaryTree(box.summary);
    if (!tree || tree.collapsed || !tree.children.length) return;
    const across = side === 'left' || side === 'right' ? 'right' : 'down';
    const depth = Math.max(2, box.first.depth + 1);
    box.children = tree.children.map((child) => make(child, box, depth, box.branch));
    const mark = (item: TopicBox) => { item.via = across; item.children.forEach(mark); };
    box.children.forEach(mark);
    box.children.forEach(measureSpan);
    placeBranch(box.children, across === 'right' ? box.y + box.height / 2 : box.x + box.width / 2, side);
  };
  const extras = layoutExtras(mm, rects, layout, scale, (topic) => topicSize(topic, scale, false, mapLook(mm, 2), measure, family), growSummary);
  const bounds = { left: root.x, top: root.y, right: root.x + root.width, bottom: root.y + root.height };
  for (const box of [...rects, ...extras.boundaries, ...extras.summaries.map((item) => item.box)]) {
    bounds.left = Math.min(bounds.left, box.x);
    bounds.top = Math.min(bounds.top, box.y);
    bounds.right = Math.max(bounds.right, box.x + box.width);
    bounds.bottom = Math.max(bounds.bottom, box.y + box.height);
  }
  return { rects, bounds, direction: layout, extras, joined: new Set([...joined.keys()].map((box) => box.topic.id)) };
}

/** Where boundaries and summaries go: around (or beside) their run's visible branches. */
function layoutExtras(mm: MindmapData, rects: TopicBox[], layout: string, scale: number, sizeOf: (topic: MindmapTopic) => Pick<TopicBox, 'fontSize' | 'width' | 'height'>, growSummary: (box:TopicBox,side:string)=>void) {
  const extras: LayoutExtras = { boundaries: [], summaries: [] };
  if (!EXTRA_FIELDS.some((field) => Array.isArray(mm[field]))) return extras;
  const byId = new Map(rects.map((box) => [box.topic.id, box]));
  const around = (entry: MindmapExtra) => {
    const run = extraRun(mm, entry);
    const first = run && byId.get(run.topics[0].id);
    if (!first) return null;
    const area = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity, first };
    const visit = (box: TopicBox) => {
      area.left = Math.min(area.left, box.x);
      area.top = Math.min(area.top, box.y);
      area.right = Math.max(area.right, box.x + box.width);
      area.bottom = Math.max(area.bottom, box.y + box.height);
      box.children.forEach(visit);
    };
    for (const topic of run.topics) {
      const box = byId.get(topic.id);
      if (box) visit(box);
    }
    return area;
  };
  const pad = 8 * scale;
  for (const entry of Array.isArray(mm.boundaries) ? mm.boundaries : []) {
    const area = around(entry);
    if (!area) continue;
    const tab = typeof entry.label === 'string' && entry.label.trim() ? Math.round(20 * scale) : 0;
    extras.boundaries.push({
      entry, first: area.first, tab,
      x: area.left - pad, y: area.top - pad - tab, width: area.right - area.left + pad * 2, height: area.bottom - area.top + pad * 2 + tab,
    });
  }
  const gap = 8 * scale;
  const depth = 14 * scale;
  for (const entry of Array.isArray(mm.summaries) ? mm.summaries : []) {
    if (!validSummary(entry) || byId.has(entry.topic.id)) continue;
    const area = around(entry);
    if (!area) continue;
    const first = area.first;
    const side = layout === 'down' || layout === 'up' || layout === 'left' ? layout
      : layout === 'timeline' ? (first.y < 0 ? 'up' : 'down')
      : layout === 'both' && first.x + first.width / 2 < 0 ? 'left' : 'right';
    const size = sizeOf(entry.topic);
    const box: TopicBox = { topic: entry.topic, x: 0, y: 0, span: 0, parent: null, depth: 1, branch: first.branch, children: [], summary: entry, first, side, ...size };
    let brace;
    if (side === 'right' || side === 'left') {
      const base = side === 'right' ? area.right + gap : area.left - gap;
      const tip = side === 'right' ? base + depth : base - depth;
      box.x = side === 'right' ? tip + gap : tip - gap - box.width;
      box.y = (area.top + area.bottom) / 2 - box.height / 2;
      brace = { vertical: false, base, tip, from: area.top, to: area.bottom };
    } else {
      const base = side === 'down' ? area.bottom + gap : area.top - gap;
      const tip = side === 'down' ? base + depth : base - depth;
      box.y = side === 'down' ? tip + gap : tip - gap - box.height;
      box.x = (area.left + area.right) / 2 - box.width / 2;
      brace = { vertical: true, base, tip, from: area.left, to: area.right };
    }
    extras.summaries.push({ entry, first, side, brace, box });
    growSummary?.(box, side);
  }
  return extras;
}

/** A curly brace from `from` to `to` along one edge, pointing out to `tip`. */
function bracePath({ vertical, base, tip, from, to }: Brace, anchor: Point) {
  const mid = (from + to) / 2;
  const bend = base + (tip - base) * 0.5;
  const at = (along: number, across: number) => vertical ? `${along + anchor.x} ${across + anchor.y}` : `${across + anchor.x} ${along + anchor.y}`;
  return `M ${at(from, base)} C ${at(from, bend)} ${at(mid, base)} ${at(mid, tip)} C ${at(mid, base)} ${at(to, bend)} ${at(to, base)}`;
}

function mapAnchor(node: CanvasNode, geometry: ReturnType<typeof layoutMindmap>) {
  return {
    x: typeof node.folio?.ox === 'number' && Number.isFinite(node.folio.ox) ? node.folio.ox : Math.round(-geometry.bounds.left + 14),
    y: typeof node.folio?.oy === 'number' && Number.isFinite(node.folio.oy) ? node.folio.oy : Math.round(-geometry.bounds.top + 14),
  };
}

/**
 * The card of a map whose central topic is centred on `origin`: round its topics, out to the edges set by
 * hand (`frame`, from the origin) and from there to the grid. The topics stay where they are.
 */
function placeMap(origin: Point, bounds: Record<Side, number>, frame: unknown, grid: number) {
  const set: Record<string, unknown> = plainObject(frame) ? frame : {};
  const edge = (side: Side) => typeof set[side] === 'number' && Number.isFinite(set[side]) ? Math.round(set[side]) : 0;
  const left = Math.min(-Math.ceil(14 - bounds.left), edge('left'));
  const top = Math.min(-Math.ceil(14 - bounds.top), edge('top'));
  const right = Math.max(Math.ceil(bounds.right + 14), edge('right'));
  const bottom = Math.max(Math.ceil(bounds.bottom + 14), edge('bottom'));
  const box = boxOut({ x: origin.x + left, y: origin.y + top, width: right - left, height: bottom - top }, grid);
  return { ...box, ox: origin.x - box.x, oy: origin.y - box.y };
}

function mindmapPatch(node: CanvasNode, previous: MindmapData, next: MindmapData, joins: TopicJoin[] = [], grid: number = 0) {
  const before = mapAnchor(node, layoutMindmap(previous, node.folio?.fontFamily, joins));
  const { bounds } = layoutMindmap(next, node.folio?.fontFamily, joins);
  const { ox, oy, ...box } = placeMap({ x: node.x + before.x, y: node.y + before.y }, bounds, node.folio?.mapFrame, grid);
  return {
    ...box,
    folio: { ...node.folio, mm: next, ox, oy },
    ...(previous.root.text !== next.root.text ? { text: next.root.text } : {}),
  };
}

export {
  addExtra, bracePath, CANVAS_CLIPBOARD, EXTRA_FIELDS, extraChange, extractTopic, extraRun, findTopic,
  graftTopic, layoutMindmap, locateTopic, MAP_LAYOUTS, MAP_THEME_ACCENTS, MAP_THEMES, mapAnchor,
  mapFill, mapKeyboardAction, mapLook, mapTheme, mindmapFromOutline, mindmapFromTopic, mindmapPatch,
  newMindmapFields, nextVisibleTopic, outermostTopics, placeMap, plainObject, pruneExtras, readMindmap, rootSide,
  setTopicMeasure, summaryOfTopic, summaryTree, topicChange, topicEdge, topicId, topicNeighbour, topicPath, topicLines, topicOutline, validExtra,
  validSummary, WHOLE_MAP, type ExtraEdit, type ExtraField, type Extras, type TopicBox,
  type TopicLine, type TopicMeasure, type TopicRects, type TopicValue,
};
