import type { CanvasNode, Point, Rect } from "../types/canvas.ts";

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function isRect(node: Rect | false | null | undefined): boolean | null | undefined {
  return node && [node.x, node.y, node.width, node.height].every(Number.isFinite)
    && node.width >= 0 && node.height >= 0;
}

function boundsOf(nodes: CanvasNode[]): Rect | null {
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  for (const node of nodes) {
    if (!isRect(node)) continue;
    left = Math.min(left, node.x);
    right = Math.max(right, node.x + node.width);
    top = Math.min(top, node.y);
    bottom = Math.max(bottom, node.y + node.height);
  }
  return Number.isFinite(left) ? { x: left, y: top, width: right - left, height: bottom - top } : null;
}

function center(node: Rect): Point {
  return { x: node.x + node.width / 2, y: node.y + node.height / 2 };
}

function contains(rect: Rect, x: number, y: number): boolean {
  return x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height;
}

function containsRect(outer: Rect, inner: Rect): boolean {
  return contains(outer, inner.x, inner.y)
    && contains(outer, inner.x + inner.width, inner.y + inner.height);
}

function nodeAt(nodes: CanvasNode[], x: number, y: number): CanvasNode | undefined {
  let group: CanvasNode | undefined;
  let column: CanvasNode | undefined;
  for (let index = nodes.length - 1; index >= 0; index--) {
    const node = nodes[index];
    if (!isRect(node) || !contains(node, x, y)) continue;
    if (node.type !== "group") return node;
    if (node.folio?.kind === "column") column ??= node;
    else group ??= node;
  }
  return column ?? group;
}

export { boundsOf, center, clamp, contains, containsRect, isRect, nodeAt };
