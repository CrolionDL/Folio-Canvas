import type { CanvasNode, Rect } from "../types/canvas.ts";
import { boundsOf, boxOut, center, contains, containsRect, isRect, onGrid, spanOut } from "./geometry.ts";

type FitOptions = { quiet?: boolean, movedIds?: Iterable<string>, growMovedGroups?: boolean, /** The step of the grid the frames keep to (0: none). */ grid?: number };
type GroupFitState = { members: Set<string>, affected: boolean, growOnly: boolean, translated: boolean };
const GROUP_GAP = 24;
/* A group's title sits over its top edge (.folio-group-title in cards.css): text 1.15 times the
   card's font size (Obsidian's text size, 16px by default) on a 1.3 line, with 5px under it. */
const TITLE_SCALE = 1.15;
const TITLE_LINE = 1.3;
const TITLE_PAD = 5;
const TITLE_INSET = 4;
const DEFAULT_FONT = 16;
/* Zoomed out, the title grows to stay 14px on screen, up to zoom .2: at most 70px. */
const TITLE_MAX_FONT = 70;
/* What the grown title keeps clear of whatever is above it. */
const TITLE_CLEAR = 4;

/** The labelled plain group's title, as tall as it is drawn at 100% zoom; 0 for any other node. */
function groupTitleHeight(node: CanvasNode): number {
  if (node.type !== "group" || node.folio?.kind === "column" || typeof node.label !== "string" || !node.label) return 0;
  const size = node.folio?.fontSize;
  const font = typeof size === "number" && size >= 8 && size <= 144 ? size : DEFAULT_FONT;
  return Math.ceil(Math.max(font * TITLE_SCALE, 14) * TITLE_LINE + TITLE_PAD);
}

/** The bounds of `nodes` with the titles over their groups, which a group around them must take in. */
function titledBounds(nodes: CanvasNode[]): Rect | null {
  return boundsOf(nodes.map(node => {
    const title = isRect(node) ? groupTitleHeight(node) : 0;
    return title ? { ...node, y: node.y - title, height: node.height + title } : node;
  }));
}

/** The frame of a group drawn around `nodes`: their titled bounds and a margin on every side, out to the grid. */
function groupFrame(nodes: CanvasNode[], grid: number = 0): Rect | null {
  const bounds = titledBounds(nodes);
  return bounds && boxOut({
    x: bounds.x - GROUP_GAP,
    y: bounds.y - GROUP_GAP,
    width: bounds.width + 2 * GROUP_GAP,
    height: bounds.height + 2 * GROUP_GAP,
  }, grid);
}

/** Leave the existing margins in place and extend only the sides a member crosses. */
function growGroupFrame(group: CanvasNode, members: CanvasNode[], grid: number): Rect | null {
  const bounds = boundsOf(members);
  if (!bounds || containsRect(group, bounds)) return null;
  const padded = groupFrame(members, grid) ?? bounds;
  const right = group.x + group.width;
  const bottom = group.y + group.height;
  const x = bounds.x < group.x ? padded.x : group.x;
  const y = bounds.y < group.y ? padded.y : group.y;
  return {
    x, y,
    width: (bounds.x + bounds.width > right ? padded.x + padded.width : right) - x,
    height: (bounds.y + bounds.height > bottom ? padded.y + padded.height : bottom) - y,
  };
}

/**
 * The largest font a group's title can grow to before it reaches something above it: the bottom of
 * a card over it, or the top edge of a group or container around it. Only what lies over the
 * title's text counts; `em` is the width of the label in ems (0 when unknown: the whole width),
 * or a function giving it, asked only when a card starts to the right of the title's start.
 * Infinity when nothing stops it short of its largest size.
 */
function titleRoom(nodes: CanvasNode[], group: CanvasNode, em: number | (() => number)): number {
  if (group.type !== "group" || group.folio?.kind === "column" || !isRect(group)) return Infinity;
  const left = group.x, right = group.x + group.width;
  let cap = Infinity;
  for (const other of nodes) {
    if (other === group || other.id === group.id || !isRect(other)) continue;
    if (other.x >= right || other.x + other.width <= left) continue;
    let line: number;
    if (other.y <= group.y && containsRect(other, group)) line = other.y;
    else if (other.y + other.height <= group.y) line = other.y + other.height;
    else continue;
    const fits = (group.y - line - TITLE_PAD - TITLE_CLEAR) / TITLE_LINE;
    if (fits >= TITLE_MAX_FONT) continue;
    // The label stops short of a card that starts to its right while its text is small enough.
    const offset = other.x - left - TITLE_INSET;
    if (offset > 0 && typeof em === "function") em = em();
    const reach = offset > 0 && typeof em === "number" && em > 0 ? offset / em : 0;
    cap = Math.min(cap, Math.max(fits, reach));
  }
  return cap;
}

/** A group moved to a grid point takes its right and bottom edges to the grid; one off the grid stays as it is. */
function movedFrame({ x, y, width, height }: Rect, grid: number): Rect {
  return {
    x, y,
    width: onGrid(x, grid) ? spanOut(x, width, grid) : width,
    height: onGrid(y, grid) ? spanOut(y, height, grid) : height,
  };
}

function geometricallyInside(group: CanvasNode, node: CanvasNode): boolean {
  if (!isRect(group) || !isRect(node) || group.id === node.id) return false;
  if (node.type === "group") {
    const groupInsideNode = containsRect(node, group);
    const nodeInsideGroup = containsRect(group, node);
    if (groupInsideNode) return nodeInsideGroup && group.id < node.id;
    if (nodeInsideGroup) return true;
    const groupCenter = center(group);
    if (contains(node, groupCenter.x, groupCenter.y)) {
      const groupArea = group.width * group.height;
      const nodeArea = node.width * node.height;
      if (groupArea < nodeArea || (groupArea === nodeArea && group.id > node.id)) return false;
    }
  }
  const root = node.folio;
  const anchor = root?.kind === "mindmap" && Number.isFinite(root.ox) && Number.isFinite(root.oy)
    ? { x: node.x + (root.ox as number), y: node.y + (root.oy as number) }
    : center(node);
  return contains(group, anchor.x, anchor.y);
}

function groupExclusions(group: CanvasNode | null | undefined): string[] {
  const ids = group?.folio?.groupExclusions;
  return Array.isArray(ids) && ids.every(id => typeof id === "string") ? ids : [];
}

function withGroupExclusions(group: CanvasNode, ids: string[]): CanvasNode {
  const previous = groupExclusions(group);
  if (ids.length === previous.length && ids.every((id, i) => id === previous[i])) return group;
  const next = { ...group, folio: { ...group.folio } };
  if (ids.length) next.folio.groupExclusions = ids;
  else {
    delete next.folio.groupExclusions;
    if (!Object.keys(next.folio).length) return { ...group, folio: undefined };
  }
  return next;
}

function remapGroupExclusions(group: CanvasNode, ids: Map<string, string>, existing: Map<string, CanvasNode>): CanvasNode {
  if (group.type !== "group") return group;
  const exclusions = groupExclusions(group).flatMap((id) => {
    const matches: string[] = [];
    if (ids.has(id)) matches.push((ids.get(id) as string));
    if (geometricallyInside(group, (existing.get(id) as CanvasNode))) matches.push(id);
    return matches;
  });
  return withGroupExclusions(group, exclusions);
}

function memberOf(group: CanvasNode, node: CanvasNode): boolean {
  return geometricallyInside(group, node) && !groupExclusions(group).includes(node.id);
}

function groupMembers(nodes: CanvasNode[], id: string): string[] {
  const group = nodes.find(node => node.id === id && node.type === "group");
  if (!group) return [];
  const visited: Set<string> = new Set([id]);
  const pending: CanvasNode[] = [group];
  while (pending.length) {
    const parent = pending.pop();
    for (const node of nodes) {
      if (visited.has(node.id) || !memberOf((parent as CanvasNode), node)) continue;
      visited.add(node.id);
      if (node.type === "group") pending.push(node);
    }
  }
  return nodes.filter(node => node.id !== id && visited.has(node.id)).map(node => node.id);
}

function fitGroups(beforeNodes: CanvasNode[], afterNodes: CanvasNode[], changedIds: Iterable<string>, { quiet = false, movedIds = [], growMovedGroups = false, grid = 0 }: FitOptions = {}): CanvasNode[] {
  if (quiet) return afterNodes;
  const changed: Set<string> = new Set(changedIds);
  if (!changed.size) return afterNodes;

  const moved: Set<string> = new Set(movedIds);
  const before: Map<string, CanvasNode> = new Map(beforeNodes.map(node => [node.id, node]));
  const indexes: Map<string, number> = new Map(afterNodes.map((node, index) => [node.id, index]));
  const groups: Map<string, GroupFitState> = new Map();
  for (const group of afterNodes) {
    if (group.type !== "group" || group.folio?.kind === "column" || !isRect(group)) continue;
    const growOnly = growMovedGroups && changed.has(group.id);
    if (changed.has(group.id) && !growOnly) continue;
    const original = (before.get(group.id) as CanvasNode);
    const translated = growOnly && Boolean(original) && (original.x !== group.x || original.y !== group.y);
    const members: Set<string> = new Set();
    const excluded: Set<string> = new Set(groupExclusions(group));
    let affected = growOnly;
    for (const node of afterNodes) {
      const wasMember = memberOf(original, (before.get(node.id) as CanvasNode));
      // The translated frame can pick up a stationary card when it newly encloses the whole card.
      // Measure before automatic growth so the extra margin cannot pick up a neighbour by itself.
      const enclosedOnMove = translated && !changed.has(node.id) && geometricallyInside(group, node)
        && containsRect(group, node) && !containsRect(original, node);
      const isMember = !growOnly && changed.has(node.id)
        ? geometricallyInside(group, node) && (moved.has(node.id) || !excluded.has(node.id))
        : wasMember || enclosedOnMove;
      if (isMember) members.add(node.id);
      if (changed.has(node.id) && (wasMember || isMember)) affected = true;
    }
    if (!affected) {
      for (const id of changed) {
        if (!indexes.has(id) && memberOf(original, (before.get(id) as CanvasNode))) {
          affected = true;
          break;
        }
      }
    }
    groups.set(group.id, { members, affected, growOnly, translated });
  }

  const visited: Set<string> = new Set();
  const fitted: Set<string> = new Set();
  function fit(id: string): boolean {
    const group = groups.get(id);
    if (!group || visited.has(id)) return fitted.has(id);
    visited.add(id);
    let affected = group.affected;
    for (const child of group.members) {
      if (fit(child)) affected = true;
    }
    if (!affected) return false;

    const index = (indexes.get(id) as number);
    const node = afterNodes[index];
    const members = [...group.members].map(member => afterNodes[(indexes.get(member) as number)]);
    let frame = group.growOnly ? growGroupFrame(node, members, grid) : groupFrame(members, grid);
    if (grid && group.translated) frame = movedFrame(frame ?? node, grid);
    if (group.growOnly && !frame && !group.translated) return false;
    const dimensions: Record<string, number> = frame ? { ...frame }
      : group.growOnly ? {} : { width: spanOut(node.x, Math.min(node.width, 200), grid), height: spanOut(node.y, Math.min(node.height, 100), grid) };
    const resized = Object.keys(dimensions).some(key => node[key] !== dimensions[key]);
    const fittedGroup = resized ? { ...node, ...dimensions } : node;
    // Persist exclusions for overlaps that did not qualify as membership, including overlaps due to growth.
    const excluded = afterNodes.filter(candidate => !group.members.has(candidate.id)
      && geometricallyInside(fittedGroup, candidate)).map(candidate => candidate.id);
    afterNodes[index] = withGroupExclusions(fittedGroup, excluded);
    if (!resized) return false;
    fitted.add(id);
    return true;
  }

  for (const id of groups.keys()) fit(id);
  return afterNodes;
}

export { fitGroups, groupExclusions, groupFrame, groupMembers, groupTitleHeight, remapGroupExclusions, titleRoom, withGroupExclusions };
