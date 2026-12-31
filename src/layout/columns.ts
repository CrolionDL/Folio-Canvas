import type { CanvasNode } from "../types/canvas.ts";
import { center, clamp, contains, containsRect, isRect, onGrid, spanOut } from "./geometry.ts";

type DropTarget = { id: string, index: number, y: number };
type ColumnSlot = { index: number, y: number, preceding: number };
/** `dragged`: the changed cards were dragged and let go. Without a `drop` they land where they
 *  were let go, out of the container they were in, instead of returning to their place in it.
 *  `grid`: the step of the grid the containers' bottom edges go out to (0: none). */
type LayoutOptions = { drop?: Pick<DropTarget, "id" | "index">, dragged?: boolean, resizeColumns?: boolean, grid?: number };
type FindLastCanvasNodes = {
  findLast(predicate: (node: CanvasNode, index: number, array: CanvasNode[]) => boolean): CanvasNode | undefined;
};
const COLUMN_HEADER = 44;
const COLUMN_DESCRIPTION = 64;
const COLUMN_GAP = 12;
const COLUMN_MIN_HEIGHT = 100;

function isColumn(node: CanvasNode | null | undefined): node is CanvasNode & {type:"group", folio:{kind:"column"}} {
  return node?.type === "group" && node.folio?.kind === "column" && (isRect(node) as boolean);
}
/** The body band of a container written before containers held only cards (`folio.description`):
 *  as tall as its text measured when last edited (`folio.descriptionHeight`), else the old fixed
 *  band. No body, no band. Shown as it was until it is turned into the container's first card. */
function columnBodyHeight(node: CanvasNode | null | undefined): number {
  if (typeof node?.folio?.description !== "string" || !node.folio.description.trim()) return 0;
  const measured = Number(node.folio.descriptionHeight);
  return Number.isFinite(measured) && measured > 0 ? Math.round(measured) : COLUMN_DESCRIPTION;
}
function columnHeader(node: CanvasNode | null | undefined): number {
  return COLUMN_HEADER + columnBodyHeight(node);
}

/**
 * Where a container's content stream takes something new at height `y`: its slot among the
 * cards (`index`) and the middle of that gap (`y`). A container holds only cards: above the
 * first one, new text is the first card.
 */
function columnSlotAt(nodes: CanvasNode[], column: CanvasNode, y: number): ColumnSlot {
  const members = columnContents(nodes).get(column.id) ?? [];
  const top = column.y + columnHeader(column);
  const index = members.filter(node => node.y + node.height / 2 < y).length;
  const preceding = index ? members[index - 1].y + members[index - 1].height : top;
  const following = members[index]?.y ?? Math.min(column.y + column.height, preceding + 2 * COLUMN_GAP);
  return {
    index,
    y: (preceding + following) / 2,
    preceding,
  };
}

function columnContents(nodes: CanvasNode[]): Map<string, CanvasNode[]> {
  const columns = nodes.filter(isColumn).reverse();
  const byColumn: Map<string, CanvasNode[]> = new Map(columns.map(column => [column.id, []]));
  for (const node of nodes) {
    if (node.type === "group" || !isRect(node)) continue;
    const column = columns.find(candidate =>
      node.y >= candidate.y + columnHeader(candidate) && containsRect(candidate, node)
    );
    if (column) (byColumn.get(column.id) as CanvasNode[]).push(node);
  }
  for (const members of byColumn.values()) members.sort((a, b) => a.y - b.y || a.x - b.x);
  return byColumn;
}

/** The height a container takes for its body band and the cards stacked in it. */
function columnStackHeight(nodes: CanvasNode[], column: CanvasNode): number {
  const members = columnContents(nodes).get(column.id) ?? [];
  const stack = members.reduce((sum, node) => sum + node.height + COLUMN_GAP, COLUMN_GAP);
  return Math.max(COLUMN_MIN_HEIGHT, columnHeader(column) + stack);
}

/** The height that takes a container at `y` down to the grid: from its cards, or from the blank it was stretched by. */
function columnSpan(nodes: CanvasNode[], column: CanvasNode, y: number, grid: number): number {
  const stack = columnStackHeight(nodes, column);
  // Less than a step under the cards is what the grid added at its old place, not a stretch.
  const height = column.height > stack && column.height - stack < grid ? stack : column.height;
  return spanOut(y, height, grid);
}

function columnDropTarget(nodes: CanvasNode[], movingIds: Iterable<string>, x: number, y: number): DropTarget | null {
  const moving: Set<string> = new Set(movingIds);
  if (!nodes.some(node => moving.has(node.id) && node.type !== "group" && isRect(node))) return null;
  const column = (nodes as CanvasNode[] & FindLastCanvasNodes).findLast(node => isColumn(node) && !moving.has(node.id) && contains(node, x, y));
  if (!column) return null;
  const members = (columnContents(nodes).get(column.id) as CanvasNode[]).filter(node => !moving.has(node.id));
  const next = members.findIndex(node => y < center(node).y);
  const index = next < 0 ? members.length : next;
  const preceding = index ? members[index - 1].y + members[index - 1].height : column.y + columnHeader(column);
  const following = members[index]?.y ?? preceding + COLUMN_GAP;
  return { id: column.id, index, y: (preceding + following) / 2 };
}

function layoutColumns(beforeNodes: CanvasNode[], afterNodes: CanvasNode[], changedIds: Iterable<string>, { drop, dragged = false, resizeColumns = false, grid = 0 }: LayoutOptions = {}): Set<string> {
  const directlyChanged: Set<string> = new Set(changedIds);
  const changed: Set<string> = new Set(directlyChanged);
  if (!changed.size) return changed;
  const beforeContents = columnContents(beforeNodes);
  const previousColumns: Map<string, CanvasNode> = new Map(beforeNodes.filter(isColumn).map(column => [column.id, column]));
  const indexes: Map<string, number> = new Map(afterNodes.map((node, index) => [node.id, index]));
  const moving: CanvasNode[] = drop === undefined && !dragged ? [] : afterNodes.filter(node =>
    changed.has(node.id) && node.type !== "group" && isRect(node)
  ).sort((a, b) => a.y - b.y || a.x - b.x);
  const movedIds: Set<string> = new Set(moving.map(node => node.id));

  function write(id: string, geometry: Record<string, number>): void {
    const index = (indexes.get(id) as number);
    const node = afterNodes[index];
    if (Object.keys(geometry).every(key => node[key] === geometry[key])) return;
    afterNodes[index] = { ...node, ...geometry };
    changed.add(id);
  }

  for (let column of afterNodes) {
    if (!isColumn(column)) continue;
    const original = previousColumns.get(column.id);
    // Moved to a grid point, a container takes its other edges to the grid too.
    const moved = grid > 0 && original && directlyChanged.has(column.id) && (original.x !== column.x || original.y !== column.y);
    if (moved && onGrid(column.x, grid)) {
      const width = spanOut(column.x, column.width, grid);
      write(column.id, { width });
      column = { ...column, width };
    }
    const headerChanged = original && columnHeader(original) !== columnHeader(column);
    const previous = beforeContents.get(column.id) ?? [];
    // A container given a new width brings its cards to it.
    const widened = original && original.width !== column.width && previous.length;
    const resized = (resizeColumns && directlyChanged.has(column.id) && previous.length) || widened;
    if (directlyChanged.has(column.id) && !headerChanged && !resized) {
      if (moved && onGrid(column.y, grid)) write(column.id, { height: columnSpan(beforeNodes, { ...original, height: column.height }, column.y, grid) });
      continue;
    }
    const incoming: CanvasNode[] = drop?.id === column.id ? moving : [];
    if (!headerChanged && !resized && !incoming.length && !previous.some(node => changed.has(node.id))) continue;

    const children = previous
      .filter(node => indexes.has(node.id) && !movedIds.has(node.id))
      .map(node => afterNodes[(indexes.get(node.id) as number)])
      .filter(isRect);
    if (incoming.length) {
      const index = Number.isInteger((drop as Pick<DropTarget, "id" | "index">).index) ? clamp((drop as Pick<DropTarget, "id" | "index">).index, 0, children.length) : children.length;
      children.splice(index, 0, ...incoming);
    }

    // Cards fill the container's inner width; the container keeps the width it was given.
    let y = column.y + columnHeader(column) + COLUMN_GAP;
    const width = Math.max(40, column.width - 2 * COLUMN_GAP);
    for (const child of children) {
      write(child.id, { x: column.x + COLUMN_GAP, y, width });
      y += child.height + COLUMN_GAP;
    }
    write(column.id, { height: spanOut(column.y, Math.max(COLUMN_MIN_HEIGHT, y - column.y), grid) });
  }
  return changed;
}

export { columnBodyHeight, columnContents, columnDropTarget, columnHeader, columnSlotAt, columnSpan, columnStackHeight, layoutColumns };
