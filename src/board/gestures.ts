import { isBlankText } from "../cards/appearance.ts";
import { mindmapPatch, readMindmap } from "../cards/mindmap/model.ts";
import { columnContents, columnDropTarget, columnHeader, layoutColumns } from "../layout/columns.ts";
import { fitGroups } from "../layout/groups.ts";
import { locksRatio } from "../media/attachments.ts";
import type { CanvasEdge, CanvasNode, FolioNodeData, Point, Rect } from "../types/canvas.ts";
import type { PointerLike } from "../types/card.ts";
import type { Board } from "./board.ts";
import { type TrackPointer, TEXT_FIT_KINDS, extent, isInput, mergeNoteText, noteAt, uid } from "./common.ts";
import { minCardSize } from "./sizing.ts";

export function track(board: Board, e: PointerEvent, move: TrackPointer, finish: TrackPointer, cancel?: ()=>void) {
  board.endGesture?.();
  board.closeToolMenus();
  const controller = new board.dom.defaultView.AbortController();
  board.gesture = true;
  board.positionContext();
  const clear = () => {
    controller.abort();
    board.gesture = false;
    board.clearConnectionPreview();
    board.columnDropMark.hidden = true;
    board.endGesture = null;
  };
  board.endGesture = () => {
    clear();
    cancel?.();
    board.refresh();
  };
  const opts = { signal: controller.signal, capture: true };
  board.dom.addEventListener(
    "pointermove",
    (p) => {
      if (p.pointerId === e.pointerId) move(p);
    },
    opts,
  );
  board.dom.addEventListener(
    "pointerup",
    (p) => {
      if (p.pointerId === e.pointerId) {
        clear();
        finish(p);
        board.positionContext();
      }
    },
    opts,
  );
  board.dom.addEventListener("pointercancel", () => board.endGesture?.(), opts);
}

export function move(board: Board, _id: string, e: PointerEvent, { onClick }: {onClick?:()=>void}) {
  if (e.button !== 0 || board.space) return;
  board.stage.focus({ preventScroll: true });
  const ids = board.expanded(board.selected),
    start = board.point(e);
  const dragContainer = board.nodes.some(n => ids.has(n.id) && n.type === "group");
  const dropAt = (event: PointerEvent) => {
    const p = board.point(event);
    return dragContainer ? undefined : columnDropTarget(board.nodes, ids, p.x, p.y);
  };
  const moving = board.nodes.filter(n => ids.has(n.id));
  const draggingGroup = !e.altKey && moving.some(n => n.type === "group" && n.folio?.kind !== "column");
  // Resolve membership once for the dragged group so previewing its larger frame cannot pick up neighbours.
  const groupFrames = new Map<string, CanvasNode>();
  if (draggingGroup) {
    const fitted = fitGroups(board.nodes, [...moving], ids, { movedIds: ids, growMovedGroups: true });
    fitted.forEach((node, index) => {
      if (node !== moving[index]) groupFrames.set(node.id, node);
    });
  }
  const bounds = extent(moving.map(node => groupFrames.get(node.id) ?? node));
  // A lone text card dropped on a note becomes the note's last paragraph.
  const single = ids.size === 1 ? board.nodes.find(n => ids.has(n.id)) : null;
  const mergeable = single && single.type === "text" && TEXT_FIT_KINDS.has(single.folio?.kind || "note");
  const mergeAt = (event: PointerEvent) => {
    if (!mergeable || event.altKey) return null;
    const p = board.point(event);
    const target = noteAt(board.nodes, p.x, p.y, single.id);
    return target && !columnDropTarget(board.nodes, ids, p.x, p.y) ? target : null;
  };
  // A lone mind map dropped on a topic of another map joins it there (⌥ just moves it).
  const lonelyMap = single && single.folio?.kind === "mindmap" ? single : null;
  let mapTarget: HTMLElement | null = null;
  const markMap = (event: PointerEvent | null) => {
    const next = lonelyMap && event && !event.altKey ? board.mapTargetAt(lonelyMap.id, event) : null;
    if (next === mapTarget) return;
    mapTarget?.classList.remove("is-reparent-target");
    mapTarget = next;
    mapTarget?.classList.add("is-reparent-target");
  };
  const alignmentTargets = board.prefs.snap && !e.altKey && single && single.type !== "group"
    && ![...columnContents(board.nodes).values()].some(members => members.some(n => n.id === single.id))
    ? board.nodes.filter(n => n.type !== "group" && n.id !== single.id)
    : [];
  const delta = (p: PointerLike) => {
    const q = board.point(p);
    const v = { x: Math.round(q.x - start.x), y: Math.round(q.y - start.y) };
    // With snapping, the moved block's top-left corner lands on the grid.
    if (board.prefs.snap && bounds) {
      v.x = board.snap(bounds.x + v.x) - bounds.x;
      const rawTop = bounds.y + v.y;
      const left = bounds.x + v.x;
      const right = left + bounds.w;
      const gridTop = board.snap(rawTop);
      let top = gridTop;
      let nearest = Infinity;
      const pointerTolerance = 5 / board.camera.z;
      const gridTolerance = Math.min(5, board.gridSize / 4);
      const reach = 160 / board.camera.z;
      for (const target of alignmentTargets) {
        const distance = Math.abs(target.y - rawTop);
        if (distance >= nearest || target.x > right + reach || target.x + target.width < left - reach) continue;
        // A legacy edge just off this grid row can take precedence over the grid itself.
        if (distance > pointerTolerance && Math.abs(target.y - gridTop) > gridTolerance) continue;
        nearest = distance;
        top = target.y;
      }
      v.y = top - bounds.y;
    }
    return v;
  };
  let dragged = false;
  const trackMovement = (p: PointerLike) => {
    if (!dragged && Math.hypot(p.clientX - e.clientX, p.clientY - e.clientY) >= 3) {
      dragged = true;
      board.cardDraggedInClickSeries = true;
    }
    return dragged;
  };
  // ⌥ drag leaves the originals in place and drops a copy.
  const copying = e.altKey && !!bounds;
  let ghosts: HTMLElement[]|null = null;
  const clearGhosts = () => {
    for (const ghost of ghosts || []) ghost.remove();
    ghosts = null;
    board.stage.classList.remove("is-copying");
  };
  if (copying) board.track(e, (p) => {
    if (!trackMovement(p)) return;
    const v = delta(p);
    if (!ghosts) {
      board.stage.classList.add("is-copying");
      ghosts = [...ids].map(k => board.items.get(k)?.el).filter(el => el !== undefined).map(el => {
        const ghost = (el.cloneNode(true) as HTMLElement);
        ghost.classList.add("fc-copy-ghost");
        ghost.removeAttribute("data-id");
        ghost.setAttribute("aria-hidden", "true");
        el.after(ghost);
        return ghost;
      });
    }
    for (const ghost of ghosts) ghost.style.translate = v.x + "px " + v.y + "px";
  }, (p) => {
    clearGhosts();
    const v = delta(p);
    if (!trackMovement(p) || (!v.x && !v.y)) return;
    board.insertFragment(board.session.doc.fragment(ids), {
      x: bounds.x + bounds.w / 2 + v.x, y: bounds.y + bounds.h / 2 + v.y,
    });
    board.stage.focus({ preventScroll: true });
  }, clearGhosts);
  if (copying) return;
  const restorePreview = () => {
    for (const id of groupFrames.keys()) {
      const item = board.items.get(id);
      if (item) board.paintFrameBounds(item.el, item.node);
    }
  };
  const lift = (on: boolean) => {
    for (const k of ids) board.items.get(k)?.el.classList.toggle("is-drag-unit", on);
    if (draggingGroup) board.stage.classList.toggle("is-dragging-group", on);
  };
  board.track(
    e,
    (p) => {
      if (!trackMovement(p)) return;
      const v = delta(p);
      lift(true);
      const grow = Boolean(v.x || v.y);
      for (const [id, frame] of groupFrames) {
        const item = board.items.get(id);
        if (item) board.paintFrameBounds(item.el, grow ? frame : item.node);
      }
      for (const k of ids) {
        const item = board.items.get(k);
        if (item) item.el.style.translate = v.x + "px " + v.y + "px";
      }
      const merge = mergeAt(p);
      board.paintMergeTarget(merge);
      markMap(p);
      const drop = merge || mapTarget ? null : dropAt(p);
      const column = drop && board.items.get(drop.id)?.node;
      board.columnDropMark.hidden = !column;
      if (column) Object.assign(board.columnDropMark.style, {
        left: column.x + 8 + "px", top: drop.y + "px", width: Math.max(8, column.width - 16) + "px",
      });
      board.lines(
        board.nodes.map((n) => {
          if (!ids.has(n.id)) return n;
          const frame = grow ? groupFrames.get(n.id) ?? n : n;
          return { ...frame, x: frame.x + v.x, y: frame.y + v.y };
        }),
        ids,
      );
    },
    (p) => {
      lift(false);
      restorePreview();
      markMap(p);
      const joining = mapTarget;
      markMap(null);
      for (const k of ids) {
        const item = board.items.get(k);
        if (item) item.el.style.removeProperty("translate");
      }
      board.paintMergeTarget(null);
      const v = delta(p);
      if (!trackMovement(p)) {
        board.lines();
        return onClick?.();
      }
      if (!v.x && !v.y) return board.lines();
      if (joining && lonelyMap && board.mergeMap(lonelyMap.id, joining)) return;
      const merge = mergeAt(p);
      if (merge && single) return board.mergeIntoNote(single.id, merge.id);
      const contained = new Set([...columnContents(board.nodes).values()].flat().map(n => n.id));
      board.commitNodes((d) => {
        for (const n of d.nodes)
          if (ids.has(n.id)) {
            n.x += v.x;
            n.y += v.y;
          }
        fitGroups(
          board.nodes,
          d.nodes,
          layoutColumns(board.nodes, d.nodes, ids, { drop: dropAt(p) ?? undefined, dragged: !dragContainer }),
          { movedIds: ids, growMovedGroups: true },
        );
      });
      // Text brought into a container from outside takes its lines' height, as text written there does.
      if (!dragContainer) for (const id of ids) if (!contained.has(id)) board.fitColumnText(id);
    },
    () => {
      lift(false);
      markMap(null);
    },
  );
}

/** Appends a text card to a note as a new paragraph and removes the card, as one undo step. */
export function mergeIntoNote(board: Board, sourceId: string, targetId: string) {
  const source = board.nodes.find(n => n.id === sourceId);
  if (!source) return;
  board.commitNodes((d) => {
    const target = d.nodes.find(n => n.id === targetId);
    if (!target) return;
    target.text = mergeNoteText(target.text, source.text);
    // Lines between the two cards are dropped; other lines to the merged card now end at the note.
    const between = (edge: CanvasEdge) => [edge.fromNode, edge.toNode].every(id => id === sourceId || id === targetId) &&
      (edge.fromNode === sourceId || edge.toNode === sourceId);
    if (d.edges) d.edges = d.edges.filter(edge => !between(edge));
    if (d.folio?.lines) d.folio.lines = d.folio.lines.filter(edge => !between(edge));
    for (const edge of [...(d.edges || []), ...(d.folio?.lines || [])]) {
      if (edge.fromNode === sourceId) edge.fromNode = targetId;
      if (edge.toNode === sourceId) edge.toNode = targetId;
    }
    d.nodes = d.nodes.filter(n => n.id !== sourceId);
    fitGroups(board.nodes, d.nodes, layoutColumns(board.nodes, d.nodes, new Set([sourceId])));
  });
  board.select([targetId]);
  board.growToText(targetId);
}

/**
 * A paragraph dragged out of a card: into the note under the point, or else a new card of the
 * source's kind there. The source keeps the rest of its text (and goes if nothing is left).
 */
export function dropParagraph(board: Board, sourceId: string, p: Point, block: string, rest: string) {
  board.paintMergeTarget(null);
  const source = board.nodes.find(n => n.id === sourceId);
  if (!source) return;
  const target = noteAt(board.nodes, p.x, p.y, sourceId);
  const folio: FolioNodeData = {};
  if (source.folio?.kind) folio.kind = source.folio.kind;
  if (source.folio?.markdown === true) folio.markdown = true;
  const created: CanvasNode | null = target ? null : {
    id: uid(), type: "text", text: block,
    x: board.snap(Math.round(p.x - 16)), y: board.snap(Math.round(p.y - 16)),
    width: source.width, height: 60,
    ...(source.color !== undefined && { color: source.color }),
    ...(Object.keys(folio).length && { folio }),
  };
  const landed = created?.id ?? target?.id;
  if (!landed) return;
  const emptied = isBlankText(rest);
  board.commitNodes((d) => {
    const s = d.nodes.find(n => n.id === sourceId);
    if (!s) return false;
    if (target) {
      const t = d.nodes.find(n => n.id === target.id);
      if (!t) return false;
      t.text = mergeNoteText(t.text, block);
    } else if (created) d.nodes.push(created);
    if (emptied) board.deleteObjects(d, new Set([sourceId]));
    else {
      s.text = rest;
      fitGroups(board.nodes, d.nodes, new Set([sourceId, landed]));
    }
  });
  board.select([landed]);
  board.growToText(landed);
}

export function resize(board: Board, id: string | undefined, side: string, e: PointerEvent) {
  const single = id ? board.items.get(id)?.node : null;
  if (id && !single) return;
  const roots = single ? [single] : board.selectionRoots();
  const bounds = extent(roots);
  if (!bounds?.w || !bounds?.h) return;
  const start = board.point(e);
  const ids = id ? new Set([id]) : board.expanded(board.selected);
  const resized = board.nodes.filter(n => ids.has(n.id));
  // A mind map is as large as its topics: scaling a selection moves it but keeps (or restores) that
  // size, so its topics never spill out of it.
  const maps: Map<string, ReturnType<typeof mindmapPatch>> = new Map();
  for (const n of resized) {
    const mm = n.folio?.kind === "mindmap" ? readMindmap(n.folio) : null;
    if (mm) maps.set(n.id, mindmapPatch(n, mm, mm));
  }
  const contents = resized.some(n => n.type === "group" && n.folio?.kind === "column") ? columnContents(board.nodes) : null;
  const minFor = (n: CanvasNode) => {
    const own = minCardSize(n);
    const members = contents?.get(n.id);
    if (!members?.length) return own;
    const memberW = members.reduce((max, m) => Math.max(max, minCardSize(m).width + 24), 0);
    const memberH = columnHeader(n) + 12 + members.reduce((sum, m) => sum + Math.max(m.height, minCardSize(m).height) + 12, 0);
    return { width: Math.max(own.width, memberW), height: Math.max(own.height, memberH) };
  };
  const minimumX = Math.max(...resized.map(n => Math.min(minFor(n).width, n.width) / Math.max(1, n.width)));
  const minimumY = Math.max(...resized.map(n => Math.min(minFor(n).height, n.height) / Math.max(1, n.height)));
  // Dragging a plain text card by a corner scales its type with it, like a picture.
  const scaled = id && side.length === 2 && resized[0]?.type === "text" && resized[0].folio?.kind === "text" ? resized[0] : null;
  const scaledCard = (scaled && board.items.get(scaled.id)?.el.querySelector(".folio-card")) as HTMLElement|null;
  const size = scaled?.folio?.fontSize;
  const baseFont = typeof size === "number" && Number.isFinite(size) ? size
    : (scaledCard && Number.parseFloat(board.dom.defaultView.getComputedStyle(scaledCard).fontSize)) || 16;
  const fontFor = (factor: number) => Math.max(8, Math.min(144, Math.round(baseFont * factor)));
  // Images (and cards set to keep proportions) always scale evenly; Shift does it for any card.
  const keepRatio = resized.some(locksRatio) || !!scaled;
  const horizontal = side.includes("w") ? -1 : side.includes("e") ? 1 : 0;
  const vertical = side.includes("n") ? -1 : side.includes("s") ? 1 : 0;
  const geometry = (p: PointerEvent) => {
    const q = board.point(p);
    if (board.prefs.snap) {
      // The dragged edges land on the grid.
      const edgeX = horizontal > 0 ? bounds.x + bounds.w : bounds.x;
      const edgeY = vertical > 0 ? bounds.y + bounds.h : bounds.y;
      if (horizontal) q.x = board.snap(edgeX + q.x - start.x) - edgeX + start.x;
      if (vertical) q.y = board.snap(edgeY + q.y - start.y) - edgeY + start.y;
    }
    let sx = 1 + horizontal * (q.x - start.x) / bounds.w;
    let sy = 1 + vertical * (q.y - start.y) / bounds.h;
    if (p.shiftKey || keepRatio) {
      const ratio = Math.abs(sx - 1) >= Math.abs(sy - 1) ? sx : sy;
      sx = sy = Math.max(minimumX, minimumY, ratio);
    } else {
      sx = Math.max(minimumX, sx);
      sy = Math.max(minimumY, sy);
    }
    const x = bounds.x + bounds.w * (1 - sx) * (1 - horizontal) / 2;
    const y = bounds.y + bounds.h * (1 - sy) * (1 - vertical) / 2;
    return new Map(resized.map(n => {
      const map = maps.get(n.id);
      if (map) {
        // The map's centre follows the scaling; the map keeps its own size.
        const cx = x + (n.x + n.width / 2 - bounds.x) * sx;
        const cy = y + (n.y + n.height / 2 - bounds.y) * sy;
        return [n.id, { ...map, x: Math.round(cx - map.width / 2), y: Math.round(cy - map.height / 2) }];
      }
      return [n.id, {
      x: Math.round(x + (n.x - bounds.x) * sx), y: Math.round(y + (n.y - bounds.y) * sy),
      width: Math.round(n.width * sx), height: Math.round(n.height * sy),
      ...(n.folio?.kind === "mindmap" && { folio: {
        ...n.folio, ox: typeof n.folio.ox === "number" && Number.isFinite(n.folio.ox) ? Math.round(n.folio.ox * sx) : n.folio.ox,
        oy: typeof n.folio.oy === "number" && Number.isFinite(n.folio.oy) ? Math.round(n.folio.oy * sy) : n.folio.oy,
      } }),
      ...(n === scaled && fontFor(sx) !== baseFont && { folio: { ...n.folio, fontSize: fontFor(sx) } }),
    }];
    }));
  };
  const resizingGroup = resized.some(n => n.type === "group" && n.folio?.kind !== "column");
  const dimCards = (on: boolean) => {
    if (resizingGroup) board.stage.classList.toggle("is-dragging-group", on);
  };
  board.track(e, (p) => {
    dimCards(true);
    const changes = geometry(p);
    const font = scaled && changes.get(scaled.id)?.folio?.fontSize;
    if (font && scaledCard) scaledCard.style.setProperty("--folio-card-font-size", font + "px");
    for (const [id, size] of changes) {
      const frame = board.items.get(id)?.el;
      if (frame) board.paintFrameBounds(frame, size);
    }
    board.lines(board.nodes.map(node => changes.has(node.id) ? { ...node, ...changes.get(node.id) } : node), new Set(changes.keys()));
  }, (p) => {
    dimCards(false);
    if (p.clientX === e.clientX && p.clientY === e.clientY) return board.refresh();
    const changes = geometry(p);
    if (id) {
      const change = changes.get(id);
      if (change) board.patch(id, change);
    } else board.commitNodes(draft => {
      for (const n of draft.nodes) if (changes.has(n.id)) Object.assign(n, changes.get(n.id));
      const ids = new Set(changes.keys());
      fitGroups(board.nodes, draft.nodes, layoutColumns(board.nodes, draft.nodes, ids, { resizeColumns: true }), { movedIds: ids });
    });
    board.refresh();
  }, () => dimCards(false));
}

export function background(board: Board, e: PointerEvent) {
  if (e.defaultPrevented || isInput(e.target)) return;
  if (board.isCanvasTool(e.target)) return;
  if (![0, 1].includes(e.button)) return;
  if (
    !board.space &&
    e.button !== 1 &&
    (e.target as Element).closest(".fc-frame,.fc-edges")
  )
    return;
  e.preventDefault();
  board.stage.focus();
  const x = e.clientX,
    y = e.clientY,
    c = { ...board.camera };
  // Dragging the blank board draws a selection box, or pans when the settings say so (then
  // Shift draws the box, and Cmd/Ctrl with it adds to the selection).
  const pans = board.prefs.blankDrag === "pan";
  if (!board.space && e.button === 0 && (!pans || e.shiftKey)) {
    const additive = pans ? e.metaKey || e.ctrlKey : e.shiftKey || e.metaKey || e.ctrlKey;
    const origin = board.point(e),
      initial = additive ? new Set(board.selected) : new Set<string>();
    const marquee = board.world.createDiv({ cls: "fc-marquee" });
    // While the box is drawn, the cards it will pick light up (groups only when wholly inside).
    const lit: Set<string> = new Set();
    const light = (r: import("../types/canvas.ts").Box) => {
      const right = r.x + r.w, bottom = r.y + r.h;
      const next: Set<string> = new Set();
      if (r.w > 0 || r.h > 0) for (const n of board.nodes) {
        const hit = n.type === "group"
          ? n.x >= r.x && n.y >= r.y && n.x + n.width <= right && n.y + n.height <= bottom
          : n.x < right && n.y < bottom && n.x + n.width > r.x && n.y + n.height > r.y;
        if (hit) next.add(n.id);
      }
      for (const id of lit) if (!next.has(id)) board.items.get(id)?.el.classList.remove("fc-marquee-hit");
      for (const id of next) if (!lit.has(id)) board.items.get(id)?.el.classList.add("fc-marquee-hit");
      lit.clear();
      for (const id of next) lit.add(id);
    };
    const unlight = () => {
      for (const id of lit) board.items.get(id)?.el.classList.remove("fc-marquee-hit");
      lit.clear();
    };
    const rect = (p: PointerLike) => {
      const q = board.point(p);
      return {
        x: Math.min(q.x, origin.x),
        y: Math.min(q.y, origin.y),
        w: Math.abs(q.x - origin.x),
        h: Math.abs(q.y - origin.y),
      };
    };
    board.track(
      e,
      (p) => {
        const r = rect(p);
        Object.assign(marquee.style, {
          left: r.x + "px",
          top: r.y + "px",
          width: r.w + "px",
          height: r.h + "px",
        });
        light(r);
      },
      (up) => {
        const r = rect(up);
        marquee.remove();
        unlight();
        if (Math.hypot(up.clientX - x, up.clientY - y) >= 3) {
          const right = r.x + r.w, bottom = r.y + r.h;
          const intersects: (node:Rect)=>boolean = n => n.x < right && n.y < bottom && n.x + n.width > r.x && n.y + n.height > r.y;
          for (const n of board.nodes) {
            const matches = n.type === "group"
              ? n.x >= r.x && n.y >= r.y && n.x + n.width <= right && n.y + n.height <= bottom
              : intersects(n);
            if (!matches) continue;
            if (n.folio?.kind === "mindmap") {
              const item = board.items.get(n.id);
              if (!item) continue;
              const all = [...(item.ctrl?.visibleTopics?.() ?? [])];
              const topics = all.filter(id => {
                const rect = board.topicRect(n, id);
                return rect && intersects(rect);
              });
              if (!topics.length) continue;
              // Some of a map's topics (not all of them): those topics are picked inside it.
              if (topics.length < all.length || topics.length === 1) item.marqueeTopic = topics;
            }
            initial.add(n.id);
          }
        }
        board.select(initial);
        for (const item of board.items.values()) {
          if (item.marqueeTopic && initial.size === 1 && initial.has(item.node.id))
            item.ctrl?.focusMarqueeTopic?.(item.marqueeTopic);
          delete item.marqueeTopic;
        }
      },
    );
    const cancel = board.endGesture;
    board.endGesture = () => {
      marquee.remove();
      unlight();
      cancel?.();
    };
    return;
  }
  board.track(
    e,
    (p) => {
      board.camera.x = c.x + p.clientX - x;
      board.camera.y = c.y + p.clientY - y;
      board.transform();
    },
    () => {},
  );
}
