import { Notice } from "obsidian";
import { styleNewCard } from "../cards/defaults.ts";
import { t } from "../i18n/index.ts";
import { appendStroke, drawingText, HIGHLIGHT_WIDTH, mergeStrokes, nearDrawing, newDrawing, plainInk, setStroke, splitStrokes, strokeCount, strokesAt } from "../cards/drawing.ts";
import { groupExclusions, withGroupExclusions } from "../layout/groups.ts";
import type { CanvasEdge, CanvasNode } from "../types/canvas.ts";
import { art } from "../ui/art.ts";
import { classicColor, surfaceColors } from "../ui/color-controls.ts";
import { optionStrip } from "../ui/controls.ts";
import type { Board } from "./board.ts";
import { inColumn } from "./grid.ts";
import { type TrackPointer, JOIN_DISTANCE, clamp, svg, uid } from "./common.ts";

export function mountPenDock(board: Board) {
  const dock = board.stage.createDiv({ cls: "fc-pen-dock" });
  dock.hidden = true;
  dock.setAttribute("role", "toolbar");
  dock.setAttribute("aria-label", t("board.penTools"));
  const tools: [string,HTMLButtonElement][] = [];
  for (const [mode, label, icon] of [["pen", t("board.fountainPen"), "pen"], ["highlight", t("board.highlighter"), "highlighter"], ["erase", t("board.eraser"), "eraser"]]) {
    const button = board.addTool(dock, {
      label, icon, compact: true, run: () => {
        board.pen.mode = mode;
        board.stage.dataset.pen = mode;
        for (const [name, el] of tools) el.setAttribute("aria-pressed", String(name === mode));
      },
    });
    button.setAttribute("aria-pressed", String(mode === board.pen.mode));
    button.dataset.penMode = mode;
    tools.push([mode, button]);
  }
  dock.createDiv({ cls: "fc-pen-sep" });
  optionStrip(dock, {
    field: "penWidth", value: board.pen.width, compact: true,
    options: [2, 4, 8, 16].map((size) => ({ value: size, label: t("board.penSize", { size }), art: art.dot(size) })),
    onChange: (size) => { board.pen.width = size; },
  }).setAttribute("aria-label", t("board.penWidth"));
  dock.createDiv({ cls: "fc-pen-sep" });
  // The ink shows as a dot of its own colour; the palette opens beside the dock.
  const ink = board.addTool(dock, {
    label: t("board.inkColor"), icon: "palette", compact: true, popup: true,
    run: (anchor) => board.showPopover(anchor, t("board.inkColor"), (el) => surfaceColors(el, t("board.inkColor"),
      board.pen.color, (color) => {
        board.pen.color = color;
        paintInk();
      }, { empty: t("board.themeInk") })),
  });
  ink.classList.add("fc-pen-ink");
  ink.replaceChildren();
  const dot = ink.createSpan({ cls: "fc-pen-ink-dot" });
  const paintInk = () => {
    const color = board.pen.color || "";
    dot.style.background = /^[1-6]$/.test(color) ? classicColor(Number(color)) : color || "var(--text-normal)";
  };
  paintInk();
  dock.createDiv({ cls: "fc-pen-sep" });
  board.addTool(dock, { label: t("board.finishDrawing"), icon: "check", compact: true, run: () => board.setPenMode(false) })
    .classList.add("fc-pen-done");
  return dock;
}

/** The pen's options stand beside the creation toolbar, level with the pen button. */
export function positionPenDock(board: Board) {
  const dock = board.penDock;
  if (!dock || dock.hidden) return;
  const side = board.toolbar.dataset.side || "right";
  const across = side === "top" || side === "bottom";
  dock.dataset.axis = across ? "row" : "column";
  const stage = board.stage.getBoundingClientRect();
  const rail = board.toolbar.getBoundingClientRect();
  const pen = board.penButton.getBoundingClientRect();
  const gap = 8, pad = 8;
  for (const key of ["left", "right", "top", "bottom"]) dock.style.removeProperty(key);
  if (across) {
    const center = pen.left + pen.width / 2 - stage.left;
    dock.style.left = clamp(center - dock.offsetWidth / 2, pad, stage.width - dock.offsetWidth - pad) + "px";
    if (side === "top") dock.style.top = rail.bottom - stage.top + gap + "px";
    else dock.style.top = rail.top - stage.top - gap - dock.offsetHeight + "px";
  } else {
    const middle = pen.top + pen.height / 2 - stage.top;
    dock.style.top = clamp(middle - dock.offsetHeight / 2, pad, stage.height - dock.offsetHeight - pad) + "px";
    if (side === "left") dock.style.left = rail.right - stage.left + gap + "px";
    else dock.style.left = rail.left - stage.left - gap - dock.offsetWidth + "px";
  }
}

export function setPenMode(board: Board, active: boolean) {
  board.endGesture?.();
  board.closeToolMenus();
  board.penMode = active;
  // Strokes of one pen session that start near each other form one drawing card.
  board.penSketch = null;
  if (board.penTarget) board.items.get(board.penTarget)?.el.classList.remove("is-pen-target");
  board.penTarget = null;
  board.penButton.setAttribute("aria-pressed", String(active));
  board.penDock.hidden = !active;
  board.positionPenDock();
  if (active) {
    board.finishEditors();
    board.select([]);
    board.stage.dataset.pen = board.pen.mode;
    board.status.textContent = t("board.drawHint");
  } else {
    delete board.stage.dataset.pen;
    board.status.textContent = "";
  }
  board.stage.focus({ preventScroll: true });
  board.positionContext();
}

export function drawPointerDown(board: Board, e: PointerEvent) {
  if (!board.penMode || board.space || e.button !== 0 || board.isCanvasTool(e.target)) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  board.stage.focus({ preventScroll: true });
  if (board.pen.mode === "erase") {
    board.eraseDrawings(e);
    return;
  }
  const highlight = board.pen.mode === "highlight";
  const stroke: import("../types/canvas.ts").PenStroke = {
    points: [], width: board.pen.width * (highlight ? HIGHLIGHT_WIDTH : 1),
    color: board.pen.color || plainInk(highlight), highlight,
  };
  const path = svg(board.dom, "path", { class: "fc-pen-live" });
  const sample: TrackPointer = event => {
    const p = board.point(event);
    const last = stroke.points.at(-1);
    if (!last || Math.hypot(p.x - last.x, p.y - last.y) * board.camera.z >= 1)
      stroke.points.push({ ...p, pressure: event.pointerType === "pen" ? Math.round(event.pressure * 100) / 100 : 0 });
  };
  const paint = (event: PointerEvent) => {
    const points = event.getCoalescedEvents?.();
    for (const point of points?.length ? points : [event]) sample(point);
    setStroke(path, stroke);
  };
  board.track(e, paint, (up) => {
    sample(up);
    path.remove();
    // "Continue drawing": every pen stroke goes into the chosen drawing, wherever it starts.
    const target = !highlight && board.penTarget && board.nodes.find(node => node.id === board.penTarget);
    const sketch = (target || (!highlight && board.penSketch && board.nodes.find(node => node.id === board.penSketch))) as CanvasNode | undefined;
    const grown = sketch?.folio?.kind === "drawing" && stroke.points.length &&
      (target || nearDrawing(sketch, stroke.points[0], JOIN_DISTANCE))
      ? appendStroke(sketch, stroke, { scaled: Boolean(target) }) : null;
    if (grown && sketch) {
      board.commitNodes((d) => {
        const node = d.nodes.find(item => item.id === sketch.id);
        if (!node) return false;
        Object.assign(node, grown);
        board.fitGroups(board.nodes, d.nodes, new Set([node.id]));
      });
      return;
    }
    const id = board.insertCard(styleNewCard({ id: uid(), ...newDrawing(stroke) }, board.prefs.cardDefaults), false);
    if (!highlight) board.penSketch = id;
  });
  paint(e);
  board.connectionLayer.append(path);
  const cancel = board.endGesture;
  board.endGesture = () => { path.remove(); cancel?.(); };
}

/** Whether a drawing can come apart: it has several strokes, and no container that would stretch each to its width. */
export function canSplitDrawing(board: Board, id: string) {
  const node = board.nodes.find((n) => n.id === id);
  return node?.folio?.kind === "drawing" && strokeCount(node) > 1 && !inColumn(board, id);
}

/**
 * Each stroke of a drawing as a card of its own, or only the one at `picked` taken out of it. Nothing moves; the
 * first part keeps the card, with its lines. One undo step.
 */
export function splitDrawing(board: Board, id: string, picked: number | null) {
  const source = board.nodes.find((n) => n.id === id);
  const parts = source && canSplitDrawing(board, id) ? splitStrokes(source, picked) : null;
  if (!source || !parts) return false;
  const ids = parts.map((_, index) => index ? uid() : id);
  const done = board.commitNodes((d) => {
    const at = d.nodes.findIndex((n) => n.id === id);
    if (at < 0) return false;
    const node = d.nodes[at];
    d.nodes.splice(at, 1, ...parts.map((part, index) => index ? { ...structuredClone(node), ...part, id: ids[index] } : Object.assign(node, part)));
    // A group the drawing was kept out of does not take its parts in.
    d.nodes.forEach((group, index) => {
      const out = groupExclusions(group);
      if (group.type === "group" && out.includes(id)) d.nodes[index] = withGroupExclusions(group, [...out, ...ids.slice(1)]);
    });
    board.fitGroups(board.nodes, d.nodes, new Set(ids));
  });
  if (!done) return false;
  // With all of them picked, dragging one would still move the rest.
  board.select(picked === null ? [] : [ids[1]]);
  if (picked === null) new Notice(t("board.drawingSplit", { count: ids.length }));
  return true;
}

/** The picked cards when they can become one drawing: two or more, all drawings, none in a container. */
export function mergeableDrawings(board: Board) {
  const nodes = board.nodes.filter((n) => board.selected.has(n.id));
  return nodes.length > 1 && nodes.every((n) => n.folio?.kind === "drawing" && Array.isArray(n.folio.strokes) && !inColumn(board, n.id)) ? nodes : [];
}

/**
 * The picked drawings as one card, nothing moved: the lowest card stays, now as high as the topmost was. Lines to
 * the others go to it; lines between them go. One undo step.
 */
export function mergeDrawings(board: Board) {
  const nodes = mergeableDrawings(board);
  if (!nodes.length) return false;
  const [{ id }] = nodes;
  const ids = new Set(nodes.map((n) => n.id));
  const fields = mergeStrokes(nodes);
  const done = board.commitNodes((d) => {
    const node = d.nodes.find((n) => n.id === id);
    if (!node) return false;
    const top = d.nodes.findLastIndex((n) => ids.has(n.id));
    d.nodes[top] = Object.assign(node, fields);
    d.nodes = d.nodes.filter((n, index) => index === top || !ids.has(n.id));
    const outside = (edge: CanvasEdge) => !(ids.has(edge.fromNode) && ids.has(edge.toNode));
    if (d.edges) d.edges = d.edges.filter(outside);
    if (d.folio?.lines) d.folio.lines = d.folio.lines.filter(outside);
    for (const edge of [...(d.edges || []), ...(d.folio?.lines || [])]) {
      if (ids.has(edge.fromNode)) edge.fromNode = id;
      if (ids.has(edge.toNode)) edge.toNode = id;
    }
    board.fitGroups(board.nodes, d.nodes, new Set([id]));
  });
  if (done) board.select([id]);
  return done;
}

export function eraseDrawings(board: Board, e: PointerEvent) {
  const drawings = board.nodes.filter(node => node.folio?.kind === "drawing");
  const marked: Map<string, Set<number>> = new Map();
  let previous = board.point(e);
  const mark: TrackPointer = event => {
    const end = board.point(event);
    const steps = Math.max(1, Math.ceil(Math.hypot(end.x - previous.x, end.y - previous.y) * board.camera.z / 6));
    for (let i = 1; i <= steps; i++) {
      const point = { x: previous.x + (end.x - previous.x) * i / steps, y: previous.y + (end.y - previous.y) * i / steps };
      for (const node of drawings) {
        const matches = strokesAt(node, point, 7 / board.camera.z);
        if (!matches.length) continue;
        let indices = marked.get(node.id);
        if (!indices) {
          indices = new Set();
          marked.set(node.id, indices);
        }
        for (const index of matches) indices.add(index);
        board.items.get(node.id)?.el.classList.add("is-erasing-stroke");
      }
    }
    previous = end;
  };
  const clear = () => {
    for (const id of marked.keys()) board.items.get(id)?.el.classList.remove("is-erasing-stroke");
  };
  board.track(e, mark, (up) => {
    mark(up);
    clear();
    if (!marked.size) return;
    board.commitNodes((draft) => {
      const removed: Set<string> = new Set();
      for (const node of draft.nodes) {
        const indexes = marked.get(node.id);
        if (!indexes || !Array.isArray(node.folio?.strokes)) continue;
        const strokes = node.folio.strokes.filter((_, index) => !indexes.has(index));
        if (!strokes.length) removed.add(node.id);
        else {
          node.folio.strokes = strokes;
          node.text = drawingText(strokes, Number(node.folio.vw) || node.width, Number(node.folio.vh) || node.height);
        }
      }
      board.deleteObjects(draft, removed);
    });
  });
  mark(e);
  const cancel = board.endGesture;
  board.endGesture = () => { clear(); cancel?.(); };
}
