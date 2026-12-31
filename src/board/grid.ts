import { columnContents } from "../layout/columns.ts";
import { locksRatio } from "../media/attachments.ts";
import type { CanvasNode, Point, Rect } from "../types/canvas.ts";
import type { Board } from "./board.ts";

export function inColumn(board: Board, id: string) {
  return [...columnContents(board.nodes).values()].some((members) => members.some((m) => m.id === id));
}

/**
 * The sides of a card snapping may set. A drawing and a picture that keeps its proportions have a size of
 * their own; a mind map, a group and a container have blank to spare round what they hold.
 */
export function snapsSize(node: Pick<CanvasNode, "type" | "folio" | "file">) {
  const kind = node.folio?.kind;
  if (kind === "drawing" || locksRatio(node as CanvasNode)) return { width: false, height: false };
  return { width: true, height: true };
}

/** With snapping on, the size that takes a card's right and bottom edges out to the grid from (x, y). */
export function snapSize<T extends { width: number, height: number }>(board: Board, node: Pick<CanvasNode, "type" | "folio" | "file">, size: T, at: Point = { x: 0, y: 0 }): Pick<Rect, "width" | "height"> {
  const sides = snapsSize(node);
  return {
    width: sides.width ? board.snapSpan(at.x, size.width) : size.width,
    height: sides.height ? board.snapSpan(at.y, size.height) : size.height,
  };
}

/** The step of the grid a mind map's edges keep to: in a container, the container places it. */
export function mapGrid(board: Board, id: string) {
  return board.gridStep && !inColumn(board, id) ? board.gridStep : 0;
}

/** The height a new table takes for its cells: on the canvas its bottom edge keeps to the grid. */
export function tableHeight(board: Board, node: CanvasNode, height: number) {
  return board.prefs.snap && !inColumn(board, node.id) ? board.snapSpan(node.y, height) : height;
}
