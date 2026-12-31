import { t } from "../i18n/index.ts";
import { topicJoins } from "../cards/mindmap/joins.ts";
import { EXTRA_FIELDS, extractTopic, findTopic, graftTopic, layoutMindmap, locateTopic, mapAnchor, mindmapFromTopic, mindmapPatch, placeMap, plainObject, readMindmap } from "../cards/mindmap/model.ts";
import { columnStackHeight } from "../layout/columns.ts";
import { groupFrame, groupMembers } from "../layout/groups.ts";
import type { CanvasData, CanvasEdge, CanvasNode, FolioNodeData, MindmapData, MindmapTopic, Point, Rect, Side } from "../types/canvas.ts";
import type { PointerLike } from "../types/card.ts";
import type { Board } from "./board.ts";
import { type CanvasWithNodes, TEXT_FIT_KINDS, uid } from "./common.ts";
import { placementCorner } from "./creation.ts";
import { inColumn, mapGrid } from "./grid.ts";

// Let Markdown render first. Grow overflowing cards together, retaining intentional extra space.
export function growColumnText(board: Board, columnId: string, members: Set<string>) {
  const column = board.items.get(columnId)?.ctrl;
  board.dom.defaultView.setTimeout(() => {
    if (!column || column !== board.items.get(columnId)?.ctrl) return;
    const heights: Map<string, number> = new Map();
    for (const node of board.columnTextMembers(columnId)) {
      if (!members.has(node.id)) continue;
      const height = board.items.get(node.id)?.ctrl?.columnGrowth();
      if (height !== undefined && height > node.height) heights.set(node.id, height);
    }
    if (!heights.size) return;
    board.commitNodes(d => {
      for (const node of d.nodes) {
        const height = heights.get(node.id);
        if (height !== undefined) node.height = height;
      }
      const changed = board.layoutColumns(board.nodes, d.nodes, new Set(heights.keys()));
      board.fitGroups(board.nodes, d.nodes, changed, { quiet: true });
    }, { history: false }, columnId);
  }, 0);
}

/**
 * Text in a container is as tall as its lines: the container's gaps space its cards, so no blank
 * stays under the text. Quiet, so undoing the edit takes the card back to before it.
 */
export function fitColumnText(board: Board, id: string) {
  board.dom.defaultView.setTimeout(() => {
    const item = board.items.get(id);
    const node = item?.node;
    if (!node || node.type !== "text" || !TEXT_FIT_KINDS.has(node.folio?.kind || "note")) return;
    if (!inColumn(board, id)) return;
    const body = item.el.querySelector(".folio-card-body");
    if (!body || item.el.querySelector("[data-editing='true'], textarea, .folio-live-editor")) return;
    item.el.classList.add("fc-measure-flat");
    const height = Math.max(30, Math.ceil(body.scrollHeight) + 2);
    item.el.classList.remove("fc-measure-flat");
    if (height !== node.height) board.patch(id, { height }, { history: false, layout: true });
  }, 0);
}

/** The height a text card's rendered text takes, or null while it cannot be measured. */
function textHeight(board: Board, id: string) {
  const item = board.items.get(id);
  const node = item?.node;
  if (!node || node.type !== "text" || !TEXT_FIT_KINDS.has(node.folio?.kind || "note")) return null;
  const body = item.el.querySelector(".folio-card-body");
  if (!body || !body.getClientRects().length) return null;
  if (item.el.querySelector("[data-editing='true'], textarea, .folio-live-editor")) return null;
  item.el.classList.add("fc-measure-flat");
  const height = Math.max(30, Math.ceil(body.scrollHeight) + 2);
  item.el.classList.remove("fc-measure-flat");
  return height;
}

/** Slack under the text that still counts as a card fitted to its text. */
const FIT_SLACK = 6;

/** Whether a text card is no taller than its text (and so has no blank kept under it). */
export function textFits(board: Board, id: string) {
  const node = board.items.get(id)?.node;
  const height = textHeight(board, id);
  return !!node && height !== null && node.height <= height + FIT_SLACK;
}

/**
 * After an edit, once the text has rendered: the card takes its text's height, and the groups and
 * container around it follow. Outside a container, a card that kept blank under its text before the
 * edit (`shrink` false) only grows. One that `grew` while it was typed in may already be right, but the
 * groups around it have not followed yet. Folded into the edit's undo step.
 */
export function settleText(board: Board, id: string, shrink: boolean, grew: boolean = false) {
  board.dom.defaultView.setTimeout(() => {
    const node = board.items.get(id)?.node;
    const height = textHeight(board, id);
    if (!node || height === null) return;
    if (height === node.height && !grew) return;
    if (height < node.height && !shrink && !inColumn(board, id)) return;
    board.patch(id, { height }, { history: false, layout: true, groups: true });
  }, 0);
}

/** Grow a text card with its edit, without an undo step of its own. */
export function growToText(board: Board, id: string) {
  const item = board.items.get(id);
  const node = item?.node;
  if (!node || node.type !== "text" || !TEXT_FIT_KINDS.has(node.folio?.kind || "note")) return false;
  const body = item.el.querySelector(".folio-card-body");
  if (!body || !body.getClientRects().length) return false;
  const frame = item.el;
  frame.classList.add("fc-measure-flat");
  const height = Math.ceil(body.scrollHeight) + 2;
  frame.classList.remove("fc-measure-flat");
  if (height <= node.height) return false;
  board.patch(id, { height }, { history: false });
  return true;
}

export function mountResizeHandles(board: Board, parent: HTMLElement, id?: string) {
  for (const [side, label] of [
    ["se", t("board.bottomRight")], ["s", t("board.bottomEdge")], ["sw", t("board.bottomLeft")], ["w", t("board.leftEdge")],
    ["nw", t("board.topLeft")], ["n", t("board.topEdge")], ["ne", t("board.topRight")], ["e", t("board.rightEdge")],
  ]) {
    const handle = parent.createDiv({ cls: "fc-resize" });
    handle.dataset.side = side;
    handle.setAttribute("aria-label", t("board.resize", { side: label }));
    handle.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || board.space || board.penMode || board.connecting) return;
      e.stopPropagation();
      e.preventDefault();
      board.resize(id ?? board.pickedGroup()?.id, side, e);
    });
    // A double click on any handle is 适应内容大小: the same fit as the menu and its shortcut.
    handle.addEventListener("dblclick", (e) => {
      e.stopPropagation();
      e.preventDefault();
      board.fitSelectedToContent(id ? [id] : undefined);
    });
  }
}

/** Lines within a map go with a topic they joined. */
export function dropDeadTopicLines(d: CanvasWithNodes, id: string, folio: CanvasNode["folio"]) {
  const inside = (edge: { fromNode?: string, toNode?: string }) => edge.fromNode === id && edge.toNode === id;
  if (!d.edges?.some(inside)) return;
  const mm = readMindmap(folio);
  if (!mm) return;
  const gone = (topic: unknown) => typeof topic === "string" && !locateTopic(mm, topic);
  d.edges = d.edges.filter(edge => !inside(edge) || !(gone(edge.folio?.fromTopic) || gone(edge.folio?.toTopic)));
}

/** A map whose joins changed is laid out anew, so its card takes the new size in the same step. */
export function settleJoinedMaps(board: Board, before: CanvasData, draft: CanvasData) {
  if (!draft.nodes || !(before.edges?.some(edge => edge.folio?.toTopic) || draft.edges?.some(edge => edge.folio?.toTopic))) return;
  const settled = new Set<string>();
  const old = before.nodes ?? [];
  for (const node of draft.nodes) {
    if (node.folio?.kind !== "mindmap") continue;
    const joins = topicJoins(draft, node.id);
    if (JSON.stringify(joins) === JSON.stringify(topicJoins(before, node.id))) continue;
    const mm = readMindmap(node.folio);
    if (!mm) continue;
    Object.assign(node, mindmapPatch(node, mm, mm, joins, mapGrid(board, node.id)));
    if (old.some(item => item.id === node.id)) settled.add(node.id);
  }
  if (settled.size) board.fitGroups(old, draft.nodes, board.layoutColumns(old, draft.nodes, settled));
}

/** Lines to topics that moved to another map follow them there. */
function moveTopicLines(d: CanvasWithNodes, from: string, to: string, branch: MindmapTopic, folio: CanvasNode["folio"]) {
  const mm = readMindmap(folio);
  if (!mm) return;
  for (const edge of [...(d.edges || []), ...(d.folio?.lines || [])]) for (const end of ["from", "to"] as const) {
    const topic = edge.folio?.[`${end}Topic`];
    if (edge[`${end}Node`] === from && typeof topic === "string" && findTopic(branch, topic) && findTopic(mm.root, topic)) edge[`${end}Node`] = to;
  }
}

/**
 * A mind map branch dropped outside its own map: onto a topic of another map it joins that
 * topic; onto open canvas it becomes a map of its own there. One undo step either way.
 */
export function dropTopic(board: Board, sourceId: string, topicId: string, pointer: PointerLike, targetEl: HTMLElement|null) {
  const source = board.nodes.find(n => n.id === sourceId);
  const mm = source && readMindmap(source.folio);
  const taken = mm && extractTopic(mm, topicId);
  if (!taken) return false;
  const targetFrame = (targetEl?.closest(".fc-frame") as HTMLElement);
  const target = targetFrame && targetFrame.dataset.id !== sourceId && board.nodes.find(n => n.id === targetFrame.dataset.id);
  const targetMap = target && readMindmap(target.folio);
  const update = (draft: CanvasWithNodes, node: CanvasNode, before: MindmapData, after: MindmapData) => {
    const current = draft.nodes.find(n => n.id === node.id);
    if (!current) return false;
    Object.assign(current, mindmapPatch(node, before, after, topicJoins(board.data, node.id), mapGrid(board, node.id)));
    return true;
  };
  if (targetMap) {
    const destination = targetEl?.dataset.topicId;
    if (!destination) return false;
    const grafted = graftTopic(targetMap, destination, taken.topic, taken.extras);
    if (!grafted) return false;
    const moved = board.commitNodes((d) => {
      if (!update(d, source, mm, taken.mm) || !update(d, target, targetMap, grafted)) return false;
      moveTopicLines(d, source.id, target.id, taken.topic, { kind: "mindmap", mm: grafted });
      board.fitGroups(board.nodes, d.nodes, new Set([source.id, target.id]));
    });
    if (!moved) return false;
    board.select([target.id]);
    return true;
  }
  if (targetEl) return false;
  const hit = board.dom.elementFromPoint(pointer.clientX, pointer.clientY);
  if (!hit || !board.stage.contains(hit) || hit.closest(".fc-frame") || board.isCanvasTool(hit)) return false;
  const fields = mindmapFromTopic(taken.topic, mm, taken.extras);
  const p = board.point(pointer);
  const id = uid();
  // The new central topic sits where the branch was dropped.
  const at = { id, ...fields, x: Math.round(p.x - fields.folio.ox), y: Math.round(p.y - fields.folio.oy) };
  const node = { ...at, ...mindmapPatch(at, fields.folio.mm, fields.folio.mm, [], board.gridStep), ...(source.color !== undefined && { color: source.color }) };
  const split = board.commitNodes((d) => {
    if (!update(d, source, mm, taken.mm)) return false;
    d.nodes.push(node);
    moveTopicLines(d, source.id, id, taken.topic, node.folio);
    board.fitGroups(board.nodes, d.nodes, new Set([source.id, id]));
  });
  if (!split) return false;
  board.select([id]);
  return true;
}

/** The topic of another mind map under the pointer, where a dragged map would join. */
export function mapTargetAt(board: Board, sourceId: string, pointer: PointerLike) {
  for (const el of board.dom.elementsFromPoint(pointer.clientX, pointer.clientY)) {
    const topic = el.closest<HTMLElement>("[data-topic-id]");
    const frame = topic?.closest<HTMLElement>(".fc-frame");
    if (!topic || !frame || topic.dataset.summary === "true") continue;
    if (frame.dataset.id === sourceId) continue;
    return board.stage.contains(topic) ? topic : null;
  }
  return null;
}

/**
 * A whole mind map dropped on a topic of another map joins it there, its central topic and all,
 * and its card goes. Lines to the card now end at the map it joined. One undo step.
 */
export function mergeMap(board: Board, sourceId: string, targetEl: HTMLElement) {
  const source = board.nodes.find(n => n.id === sourceId);
  const mm = source && readMindmap(source.folio);
  const targetId = targetEl.closest<HTMLElement>(".fc-frame")?.dataset.id;
  const target = targetId && targetId !== sourceId ? board.nodes.find(n => n.id === targetId) : null;
  const targetMap = target && readMindmap(target.folio);
  const destination = targetEl.dataset.topicId;
  if (!mm || !target || !targetMap || !destination) return false;
  const extras = Object.fromEntries(EXTRA_FIELDS.filter(field => Array.isArray(mm[field])).map(field => [field, mm[field]]));
  const grafted = graftTopic(targetMap, destination, mm.root, extras);
  if (!grafted) return false;
  const merged = board.commitNodes((d) => {
    const current = d.nodes.find(n => n.id === target.id);
    if (!current) return false;
    Object.assign(current, mindmapPatch(target, targetMap, grafted, topicJoins(board.data, target.id), mapGrid(board, target.id)));
    for (const edge of [...(d.edges || []), ...(d.folio?.lines || [])]) {
      for (const end of ["from", "to"] as const) {
        if (edge[`${end}Node`] !== sourceId) continue;
        edge[`${end}Node`] = target.id;
        // A line to a topic keeps it if the topic kept its id; otherwise it ends at the card.
        const topic = edge.folio?.[`${end}Topic`];
        if (edge.folio && typeof topic === "string" && !findTopic(grafted.root, topic)) delete edge.folio[`${end}Topic`];
      }
    }
    // Lines between two of its topics stay; one from the card to itself has nothing left to show.
    const loop = (edge: CanvasEdge) => edge.fromNode === target.id && edge.toNode === target.id
      && (!edge.folio?.fromTopic || !edge.folio.toTopic || edge.folio.fromTopic === edge.folio.toTopic);
    if (d.edges) d.edges = d.edges.filter(edge => !loop(edge));
    if (d.folio?.lines) d.folio.lines = d.folio.lines.filter(edge => !loop(edge));
    d.nodes = d.nodes.filter(n => n.id !== sourceId);
    board.fitGroups(board.nodes, d.nodes, board.layoutColumns(board.nodes, d.nodes, new Set([sourceId, target.id])));
  });
  if (!merged) return false;
  board.select([target.id]);
  return true;
}

/**
 * Fit a text card to its text: a side handle fits the width to the longest line (then the
 * height to the wrapped text), top or bottom fits the height, a corner does both. The edge
 * opposite the handle stays put.
 */
/**
 * A double click on a card's edge fits the card to its content, keeping the opposite edge in
 * place: text to its lines, a mind map to its topics, a table to its cells, a picture to its
 * proportions, a group to its members; other cards to what their content measures.
 */
export function fitToContent(board: Board, id: string, side: string) {
  const node = board.items.get(id)?.node;
  if (!node) return false;
  if (node.type === "text" && TEXT_FIT_KINDS.has(node.folio?.kind || "note")) return board.fitToText(id, side);
  if (node.type === "group") {
    if (node.folio?.kind === "column") {
      // Its height follows its cards: fit the text cards in it, as one undo step.
      const texts = board.columnTextMembers(id).filter(n => TEXT_FIT_KINDS.has(n.folio?.kind || "note"));
      const stack = board.session.doc.undoStack;
      const depth = stack.length;
      let fitted = false;
      for (const text of texts) fitted = board.fitToText(text.id, "s") || fitted;
      // A container stretched past its cards closes up round them.
      const column = board.items.get(id)?.node;
      const height = column && board.snapSpan(column.y, columnStackHeight(board.nodes, column));
      if (column && height && column.height !== height) {
        board.patch(id, { height });
        fitted = true;
      }
      if (stack.length > depth + 1) stack.splice(depth + 1);
      return fitted;
    }
    const members = new Set(groupMembers(board.nodes, id));
    const frame = groupFrame(board.nodes.filter((n) => members.has(n.id)), board.gridStep);
    return frame ? board.applyFit(node, { ...frame }) : false;
  }
  const own = board.items.get(id)?.ctrl?.fitFields?.(side);
  if (own) return board.applyFit(node, own, side);
  return board.applyFit(node, board.measureContent(id, side), side);
}

/** Where a resize takes a map's edges, on the board. */
type MapEdges = Partial<Record<Side, number>>;

/**
 * Resizes a mind map by its edges: the topics stay where they are, an edge never cuts into them, and one
 * brought back to them follows them again. Null for a card that holds no readable map.
 */
export function mapResizer(board: Board, node: CanvasNode) {
  const mm = readMindmap(node.folio);
  if (!mm) return null;
  const layout = layoutMindmap(mm, node.folio?.fontFamily, topicJoins(board.data, node.id));
  const { bounds } = layout;
  const anchor = mapAnchor(node, layout);
  const origin = { x: node.x + anchor.x, y: node.y + anchor.y };
  const held = inColumn(board, node.id);
  return (edges: MapEdges, grid: number = mapGrid(board, node.id)) => {
    const own = placeMap(origin, bounds, null, grid);
    const least = { left: own.x, top: own.y, right: own.x + own.width, bottom: own.y + own.height };
    const mapFrame = { ...(plainObject(node.folio?.mapFrame) ? node.folio.mapFrame : {}) };
    for (const [side, at] of Object.entries(edges) as [Side, number][]) {
      const across = side === "left" || side === "right";
      // A container gives its cards their width.
      if (held && across) continue;
      const outside = side === "left" || side === "top" ? at < least[side] : at > least[side];
      if (outside) mapFrame[side] = Math.round(at - (across ? origin.x : origin.y));
      else delete mapFrame[side];
    }
    const { ox, oy, ...box } = placeMap(origin, bounds, mapFrame, grid);
    const { mapFrame: _old, ...folio } = node.folio ?? {};
    return { ...box, folio: { ...folio, ox, oy, ...(Object.keys(mapFrame).length && { mapFrame }) } as FolioNodeData };
  };
}

/** Minimum width and height a card may be resized down to. */
export function minCardSize(node: Pick<CanvasNode, "type" | "folio">) {
  if (node.type === "text" && node.folio?.kind === "calendar") {
    return { width: 560, height: node.folio.mode === "week" ? 240 : 400 };
  }
  return { width: 45, height: 30 };
}

/** The size a card's content takes when its box does not constrain it. */
export function measureContent(board: Board, id: string, side: string) {
  const item = board.items.get(id);
  if (!item || !item.el.querySelector(".folio-card-body")) return null;
  const { el: frame, node } = item;
  const min = minCardSize(node);
  // Let the card take the size its content asks for (percentage heights inside then follow the
  // content too), and read that.
  const saved = { width: frame.style.width, height: frame.style.height };
  try {
    let width = node.width;
    frame.classList.add("fc-measure-auto");
    if (/[ew]/.test(side)) {
      frame.classList.add("fc-measure-wide");
      width = Math.max(60, min.width, Math.min(1600, Math.ceil(frame.offsetWidth)));
      frame.classList.remove("fc-measure-wide");
    }
    frame.style.width = width + "px";
    const height = Math.max(min.height, Math.min(2400, Math.ceil(frame.offsetHeight)));
    return { width, height };
  } finally {
    frame.classList.remove("fc-measure-auto", "fc-measure-wide");
    Object.assign(frame.style, saved);
  }
}

/** Pasted text takes the size of its lines, centred where it was pasted, as part of the paste. */
export function settlePastedText(board: Board, id: string, center: Point) {
  const depth = board.session.doc.undoStack.length;
  const settle = () => {
    const node = board.items.get(id)?.node;
    if (!node || board.life.signal.aborted || board.session.doc.undoStack.length !== depth || node.folio?.autoWidth !== true) return;
    const size = measureText(board, id, "se");
    if (!size || (size.width === node.width && size.height === node.height)) return;
    board.patch(id, { ...size, ...placementCorner(board, center, size) }, { history: false });
  };
  settle();
  // Markdown and web fonts may still be on their way.
  board.dom.defaultView.requestAnimationFrame(settle);
}

/** A width set by hand is the user's: fitting keeps it from then on. */
export function ownWidth(node: CanvasNode, width: number | undefined) {
  if (width === undefined || width === node.width || node.folio?.autoWidth === undefined) return node.folio;
  const folio = { ...node.folio };
  delete folio.autoWidth;
  return folio;
}

/** Characters (of the card's own font size) on a line of a text card whose width follows its text. */
const LINE_CHARS = 24;
const MAX_TEXT_WIDTH = 640;

/**
 * The width a text card takes from its text: its longest line, if that is about a readable line or less;
 * past that a readable line, and the text wraps. A word, table or code line that cannot wrap makes it wider.
 */
function textWidth(board: Board, frame: HTMLElement, body: Element) {
  const across = (name: string) => {
    frame.classList.add(name);
    const width = Math.ceil(frame.offsetWidth) + 2;
    frame.classList.remove(name);
    return width;
  };
  const style = board.dom.defaultView.getComputedStyle(body);
  const line = Math.ceil(LINE_CHARS * (parseFloat(style.fontSize) || 16) + parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)) + 2;
  const natural = across("fc-measure-wide");
  // A line that runs over by a few characters stays whole rather than leave them on a line of their own.
  const width = natural <= line * 1.2 ? natural : Math.max(line, across("fc-measure-word"));
  return Math.max(60, Math.min(MAX_TEXT_WIDTH, width));
}

/**
 * The size a text card's lines take: `e` or `w` in `side` fits the width too (see textWidth). With snapping
 * on the width goes out to the grid, but never the height: that would leave a blank under the text.
 */
function measureText(board: Board, id: string, side: string) {
  const item = board.items.get(id);
  const node = item?.node;
  if (!node || node.type !== "text" || !TEXT_FIT_KINDS.has(node.folio?.kind || "note")) return null;
  const frame = item.el;
  const body = frame.querySelector(".folio-card-body");
  // Without a layout (a hidden tab) nothing can be measured.
  if (!body || !frame.offsetWidth || frame.querySelector("textarea")) return null;
  const saved = { width: frame.style.width, height: frame.style.height };
  let width = node.width;
  try {
    frame.classList.add("fc-measure-flat");
    if (/[ew]/.test(side)) {
      width = textWidth(board, frame, body);
    }
    if (width !== node.width && !inColumn(board, id)) width = board.snapSpan(side.includes("w") ? 0 : node.x, width);
    frame.style.width = width + "px";
    return { width, height: Math.max(30, Math.ceil(body.scrollHeight) + 2) };
  } finally {
    frame.classList.remove("fc-measure-flat", "fc-measure-wide", "fc-measure-word");
    Object.assign(frame.style, saved);
  }
}

export function fitToText(board: Board, id: string, side: string) {
  const node = board.items.get(id)?.node;
  const size = measureText(board, id, side);
  if (!node || !size) return false;
  const { width, height } = size;
  const fields = {
    width, height,
    x: side.includes("w") ? node.x + node.width - width : node.x,
    y: side.includes("n") ? node.y + node.height - height : node.y,
  };
  if ((["x", "y", "width", "height"] as (keyof Rect)[]).every(key => fields[key] === node[key])) return false;
  board.patch(id, fields);
  return true;
}
