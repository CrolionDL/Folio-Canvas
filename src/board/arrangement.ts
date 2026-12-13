import { compareNames, comparePaths, packToAspect, pushTogether, shuffle, stack } from "../layout/arrange.ts";
import { fitGroups } from "../layout/groups.ts";
import type { CanvasNode, Point } from "../types/canvas.ts";
import { art } from "../ui/art.ts";
import { optionStrip } from "../ui/controls.ts";
import type { Board } from "./board.ts";
import { extent } from "./common.ts";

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
    fitGroups(board.nodes, d.nodes, deltas.keys());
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
    fitGroups(board.nodes, draft.nodes, deltas.keys(), { movedIds: deltas.keys() });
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
  strip("整理", [["row", "成行", "成行"], ["column", "成列", "成列"], ["grid", "按网格整理", "网格"]]);
  strip("排序", [["by-name", "按名称", "名称"], ["by-added", "按加入顺序", "顺序"], ["by-path", "按路径", "路径"],
    ["random", "随机", "随机"], ["stack", "堆叠", "堆叠"]]);
  strip("推齐", [["push-left", "向左推齐", "向左"], ["push-right", "向右推齐", "向右"],
    ["push-up", "向上推齐", "向上"], ["push-down", "向下推齐", "向下"]]);
  el.createDiv({ cls: "fc-option-note", text: "同一排序再点一次会倒序。" });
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
    fitGroups(board.nodes, draft.nodes, deltas.keys(), { movedIds: deltas.keys() });
  });
}
