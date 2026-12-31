import { t } from "../i18n/index.ts";
import { locale } from "../i18n/index.ts";
import { comparators, packToAspect, pushTogether, shuffle, stack } from "../layout/arrange.ts";
import { columnContents, columnSpan } from "../layout/columns.ts";
import { groupExclusions, groupMembers, withGroupExclusions } from "../layout/groups.ts";
import type { CanvasNode, Point, Rect } from "../types/canvas.ts";
import { art } from "../ui/art.ts";
import { optionStrip } from "../ui/controls.ts";
import type { Board } from "./board.ts";
import { extent } from "./common.ts";
import { snapSize } from "./grid.ts";

export function arrange(board: Board, distribute: boolean, axis: "x" | "y", fraction: number) {
  const size = axis === "x" ? "width" : "height";
  const roots = board.selectionRoots().sort((a, b) => a[axis] - b[axis]);
  if (roots.length < (distribute ? 3 : 2)) return;
  const min = Math.min(...roots.map((n) => n[axis])),
    max = Math.max(...roots.map((n) => n[axis] + n[size]));
  const span = max - min;
  const gap =
    (span - roots.reduce((s, n) => s + n[size], 0)) / (roots.length - 1);
  const deltas: Map<string,number> = new Map();
  let cursor = min;
  for (const node of roots) {
    const next = distribute ? cursor : min + (span - node[size]) * fraction;
    const diff = Math.round(next) - node[axis];
    cursor += node[size] + gap;
    for (const id of board.expanded([node.id]))
      if (!deltas.has(id)) deltas.set(id, diff);
  }
  board.commitNodes((d) => {
    for (const n of d.nodes) {
      const delta = deltas.get(n.id);
      if (delta !== undefined) n[axis] += delta;
    }
    board.fitGroups(board.nodes, d.nodes, deltas.keys(), { growMovedGroups: true });
  });
}

export function arrangeBy(board: Board, command: string) {
  const roots = board.selectionRoots().filter((n) => command !== "stack" || n.type !== "group");
  if (roots.length < 2) return;
  const boxes = new Map(roots.map((n) => [n.id, { id: n.id, x: n.x, y: n.y, w: n.width, h: n.height }]));
  const key = roots.map((n) => n.id).sort().join(",");
  const reversed: boolean = board.lastArrange?.command === command && board.lastArrange.key === key && !board.lastArrange.reversed;
  const index = new Map(board.nodes.map((n, i) => [n.id, i]));
  const byIndex = (a: CanvasNode, b: CanvasNode) => (index.get(a.id) ?? -1) - (index.get(b.id) ?? -1);
  const gap = board.arrangeGap;
  const origin = {
    x: board.snap(Math.min(...roots.map((n) => n.x))),
    y: board.snap(Math.min(...roots.map((n) => n.y))),
  };
  const aspect = Math.max(0.2, (board.stage.clientWidth || 4) / Math.max(1, board.stage.clientHeight || 3));
  const ordered = (compare: (a:CanvasNode,b:CanvasNode)=>number) => {
    const sorted = [...roots].sort(compare).map((n) => boxes.get(n.id)).filter(box => box !== undefined);
    return reversed ? sorted.reverse() : sorted;
  };
  const { compareNames, comparePaths } = comparators(locale());
  let placement;
  if (command === "by-name") placement = packToAspect(ordered(compareNames), aspect, gap, origin);
  else if (command === "by-added") placement = packToAspect(ordered(byIndex), aspect, gap, origin);
  else if (command === "by-path") placement = packToAspect(ordered(comparePaths), aspect, gap, origin);
  else if (command === "random") placement = packToAspect(shuffle([...boxes.values()], board.arrangeSeed ?? Date.now()), aspect, gap, origin);
  else if (command === "stack") placement = stack(ordered(byIndex));
  else if (command.startsWith("push-")) placement = pushTogether([...boxes.values()], command.slice(5), gap);
  else return;
  board.lastArrange = { command, key, reversed };
  const deltas: Map<string,Point> = new Map();
  for (const n of roots) {
    const to = placement.get(n.id);
    if (!to) continue;
    const delta = { x: Math.round(to.x) - n.x, y: Math.round(to.y) - n.y };
    for (const id of board.expanded([n.id])) if (!deltas.has(id)) deltas.set(id, delta);
  }
  const raise = command === "stack" ? ordered(byIndex).map((b) => b.id) : null;
  board.commitNodes((draft) => {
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
    board.fitGroups(board.nodes, draft.nodes, deltas.keys(), { movedIds: deltas.keys(), growMovedGroups: true });
  });
}

/** How a card gets to the grid: how far its corner moves, and the size it takes from there. */
type GridFit = Point & Pick<Rect, "width" | "height">;

/**
 * The cards with an edge off the grid, and how each gets to it. A group moves with what it holds and
 * a container with its cards; drawings stay on what they were drawn over. The grid is the one that is set,
 * whatever the zoom shows of it.
 */
export function offGrid(board: Board): Map<string, GridFit> {
  const inside = new Set([...columnContents(board.nodes).values()].flat().map(n => n.id));
  for (const n of board.nodes) if (n.type === "group") for (const id of groupMembers(board.nodes, n.id)) inside.add(id);
  const near = (value: number) => Math.round(value / board.gridSize) * board.gridSize - value;
  const found = new Map<string, GridFit>();
  for (const n of board.nodes) {
    if (inside.has(n.id) || n.folio?.kind === "drawing") continue;
    const by = { x: near(n.x), y: near(n.y), ...snapSize(board, n, n) };
    if (n.folio?.kind === "column") by.height = columnSpan(board.nodes, n, n.y + by.y, board.gridStep);
    // A card as tall as its text stays so.
    if (by.height !== n.height && board.textFits(n.id)) by.height = n.height;
    if (by.x || by.y || by.width !== n.width || by.height !== n.height) found.set(n.id, by);
  }
  return found;
}

/** Every card of the board to its nearest grid point, as one undo step. */
export function alignToGrid(board: Board) {
  const deltas: Map<string, Point> = new Map();
  const fits = offGrid(board);
  for (const [id, by] of fits) for (const member of board.expanded([id])) if (!deltas.has(member)) deltas.set(member, by);
  if (!deltas.size) return;
  const groups = board.nodes.filter(n => n.type === "group" && n.folio?.kind !== "column");
  const before = new Map(groups.map(n => [n.id, new Set(groupMembers(board.nodes, n.id))]));
  board.commitNodes((draft) => {
    for (const n of draft.nodes) {
      const by = deltas.get(n.id);
      if (by) Object.assign(n, { x: n.x + by.x, y: n.y + by.y });
      const fit = fits.get(n.id);
      if (fit) Object.assign(n, { width: fit.width, height: fit.height });
    }
    // A container brings its cards to its new width.
    const widened = board.nodes.filter(n => n.type === "group" && fits.has(n.id) && fits.get(n.id)?.width !== n.width).map(n => n.id);
    if (widened.length) board.layoutColumns(board.nodes, draft.nodes, new Set(widened), { resizeColumns: true });
    // A neighbour that comes to lie in a group by this does not join it.
    for (const [id, members] of before) {
      const joined = groupMembers(draft.nodes, id).filter(member => !members.has(member));
      const at = draft.nodes.findIndex(n => n.id === id);
      if (joined.length) draft.nodes[at] = withGroupExclusions(draft.nodes[at], [...groupExclusions(draft.nodes[at]), ...joined]);
    }
  });
}

export function arrangePanel(board: Board, el: HTMLElement) {
  const run = (command: string) => {
    board.closePopover(true);
    if (["row", "column", "grid"].includes(command)) board.packSelection(command);
    else board.arrangeBy(command);
    return false;
  };
  const strip = (title: string, list: string[][]) => optionStrip(el, {
    title, tiles: true, onChange: run,
    options: list.map(([value, label, text]) => ({ value, label, text, art: art.arrange(value) })),
  });
  strip(t("board.organize"), [["row", t("board.row"), t("board.row")], ["column", t("board.column"), t("board.column")], ["grid", t("board.arrangeInAGrid"), t("board.grid")]]);
  strip(t("board.sort"), [["by-name", t("board.byName"), t("board.name")], ["by-added", t("board.byOrderAdded"), t("board.order")], ["by-path", t("board.byPath"), t("board.path")],
    ["random", t("board.random"), t("board.random")], ["stack", t("board.stack"), t("board.stack")]]);
  strip(t("board.push"), [["push-left", t("board.pushLeft"), t("board.left")], ["push-right", t("board.pushRight"), t("board.right")],
    ["push-up", t("board.pushUp"), t("board.up")], ["push-down", t("board.pushDown"), t("board.down")]]);
  el.createDiv({ cls: "fc-option-note", text: t("board.sortHint") });
}

export function packSelection(board: Board, direction: string) {
  const roots = board.selectionRoots().sort((a, b) => a.y - b.y || a.x - b.x);
  const bounds = extent(roots);
  if (!bounds || roots.length < 2) return;
  const gap = board.arrangeGap;
  let x = bounds.x, y = bounds.y, rowHeight = 0;
  const rowLimit = direction === "grid" ? Math.max(
    Math.max(...roots.map(n => n.width)), Math.sqrt(roots.reduce((area, n) => area + (n.width + gap) * (n.height + gap), 0)),
  ) : Infinity;
  const deltas: Map<string,Point> = new Map();
  for (const n of roots) {
    if (x > bounds.x && x + n.width - bounds.x > rowLimit) {
      y += rowHeight + gap;
      x = bounds.x;
      rowHeight = 0;
    }
    for (const id of board.expanded([n.id]))
      if (!deltas.has(id)) deltas.set(id, { x: x - n.x, y: y - n.y });
    if (direction === "column") y += n.height + gap;
    else x += n.width + gap;
    rowHeight = Math.max(rowHeight, n.height);
  }
  board.commitNodes(draft => {
    for (const n of draft.nodes) {
      const d = deltas.get(n.id);
      if (!d) continue;
      n.x += d.x;
      n.y += d.y;
    }
    board.fitGroups(board.nodes, draft.nodes, deltas.keys(), { movedIds: deltas.keys(), growMovedGroups: true });
  });
}
