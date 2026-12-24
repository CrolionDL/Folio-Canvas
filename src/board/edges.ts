import { t } from "../i18n/index.ts";
import { Notice } from "obsidian";
import { type ShapeGeometry as Route, nearestPort, routeEdges } from "../layout/routing.ts";
import type { CanvasEdge, CanvasNode, Rect } from "../types/canvas.ts";
import type { Board } from "./board.ts";
import {
  type CardConnection, type Connection, type PinnedConnection, allEdges, alongPath, clamp, classic,
  endNode, inks, isEdgeRoute, routingKey, svg, uid,
} from "./common.ts";

export function lines(board: Board, nodes: CanvasNode[], moved: Set<string>|null) {
  const edges = allEdges(board.data).filter(edge => !isFolded(board, edge));
  // Reuse settled paths when selection changes; camera translation only moves the world.
  if (
    nodes !== board.routedNodes ||
    board.routedData !== board.data ||
    board.routedDuringGesture !== board.gesture
  ) {
    const options: Parameters<typeof routeEdges>[3] = {
      optimize: !board.gesture,
      topicRect: (node, topicId) => board.topicRect(node, topicId),
      branch: edge => mapLine(board, edge),
    };
    if (board.gesture && moved?.size && board.routes.size) {
      // While cards move, only their edges and their neighbours' edges change; the release
      // routes everything again.
      const near = new Set(moved);
      const ends = edges.map((e) => [endNode(e, "from"), endNode(e, "to")]);
      for (const [a, b] of ends) if (moved.has(a) || moved.has(b)) near.add(a).add(b);
      const touched = edges.filter((_, i) => near.has(ends[i][0]) || near.has(ends[i][1]));
      const routes = new Map(board.routes);
      for (const [id, route] of routeEdges(nodes, touched, board.routes, options)) routes.set(id, route);
      board.routes = routes;
      board.routedKey = null;
    } else {
      const key = board.gesture ? null : routingKey(nodes, edges);
      if (!key || key !== board.routedKey) board.routes = routeEdges(nodes, edges, board.routes, options);
      board.routedKey = key;
    }
    board.routedNodes = nodes;
    board.routedData = board.data;
    board.routedDuringGesture = board.gesture;
  }
  board.paintEdges(edges);
  board.handles.replaceChildren();
  // Handles shape one line. Several picked lines are marked instead.
  const several = board.pickedEdges.size > 1;
  for (const [id, { g }] of board.edgeDom ?? []) g.classList.toggle("is-picked", several && board.pickedEdges.has(id));
  if (several) return;
  const e = board.activeEdge && edges.find((edge) => edge.id === board.activeEdge);
  const r = e && board.routes.get(e.id);
  if (r) board.drawEdgeHandles(e, r);
}

/**
 * Handles of the selected edge: both ends, the bend and (with a label) the label. Every drag shows
 * the line it will make while the pointer moves; the label slides along the line.
 */
export function drawEdgeHandles(board: Board, e: CanvasEdge, r: Route) {
  const z = board.camera.z;
  const group = () => [...board.edgeLayer.children].find((g) => (g as SVGGElement).dataset.edgeId === e.id);
  const reshape = (edge: CanvasEdge, end: string, at: PointerEvent) => {
    const p = board.point(at);
    if (end === "bend") {
      const dx = r.x2 - r.x1, dy = r.y2 - r.y1;
      const bend = (-(p.x - (r.x1 + r.x2) / 2) * dy + (p.y - (r.y1 + r.y2) / 2) * dx) / (Math.hypot(dx, dy) || 1);
      edge.folio = { ...edge.folio, manualBend: true, bend: Math.round(bend) };
      return;
    }
    const surface = board.dom.elementFromPoint(at.clientX, at.clientY);
    const target = board.connectionTarget(at, surface);
    edge.folio = { ...edge.folio };
    // Drop the end's old binding before writing the new one.
    for (const suffix of ["", "Topic", "T"]) delete edge.folio[end + suffix];
    delete edge[end + "Side"];
    if (target) {
      board.writeConnectionAnchor(edge, end, target);
    } else {
      edge[end + "Node"] = "";
      edge.folio[end] = { x: Math.round(p.x), y: Math.round(p.y) };
      delete edge.folio[end + "Float"];
    }
  };
  const preview = (edge: CanvasEdge) => {
    const nodes = [endNode(edge, "from"), endNode(edge, "to")]
      .map((id) => id ? board.items.get(id)?.node : undefined).filter(node => node !== undefined);
    const route = routeEdges(nodes, [edge], undefined, { topicRect: (n, t) => board.topicRect(n, t), branch: item => mapLine(board, item) }).get(edge.id);
    if (route) board.connectionPreview.setAttribute("d", route.d);
    return route;
  };
  const begin = () => {
    group()?.classList.add("is-reshaping");
    board.connectionPreview.classList.add("is-reshaping");
  };
  const end = () => {
    group()?.classList.remove("is-reshaping");
    board.connectionPreview.classList.remove("is-reshaping");
    board.connectionPreview.removeAttribute("d");
  };
  for (const [part, x, y] of ([["from", r.x1, r.y1], ["to", r.x2, r.y2], ["bend", r.bendX ?? r.labelX, r.bendY ?? r.labelY]] as const)) {
    const h = svg(board.dom, "circle", { cx: x, cy: y, r: 6 / z, class: "fc-port", "data-part": part });
    board.handles.append(h);
    h.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0 || board.space) return;
      ev.stopPropagation();
      begin();
      // The handle follows the pointer, but must not hide the card under it from the drop test.
      h.classList.add("fc-pass-through");
      board.track(
        ev,
        (move) => {
          const p = board.point(move);
          h.setAttribute("cx", String(p.x));
          h.setAttribute("cy", String(p.y));
          if (part !== "bend") board.showConnectionPin(board.connectionTarget(move, board.dom.elementFromPoint(move.clientX, move.clientY)));
          const draft = structuredClone(e);
          reshape(draft, part, move);
          preview(draft);
        },
        (up) => {
          end();
          if (Math.hypot(up.clientX - ev.clientX, up.clientY - ev.clientY) < 3) return;
          board.commit((d) => {
            const edge = allEdges(d).find((a) => a.id === e.id);
            if (!edge) return;
            reshape(edge, part, up);
            if (part === "bend") return;
            const novelFree = !edge.fromNode || !edge.toNode;
            if (novelFree && d.edges?.includes(edge)) {
              d.edges = d.edges.filter((x) => x !== edge);
              d.folio ??= {};
              (d.folio.lines ??= []).push(edge);
            }
            if (!novelFree && d.folio?.lines?.includes(edge)) {
              d.folio.lines = d.folio.lines.filter((x) => x !== edge);
              (d.edges ??= []).push(edge);
            }
          });
        },
        end,
      );
    });
  }
  const text = (e.label && group()?.querySelector("text")) as SVGTextElement | null;
  const box = text?.getBBox?.();
  if (!text || !box || !box.width) return;
  // The label: drag it along the line; a double-click edits it.
  const pad = 4 / z;
  const grab = svg(board.dom, "rect", {
    x: box.x - pad, y: box.y - pad, width: box.width + pad * 2, height: box.height + pad * 2,
    rx: 4 / z, class: "fc-label-grab",
  });
  // Under the end and bend handles, so the bend stays reachable where it sits on the label.
  board.handles.prepend(grab);
  grab.addEventListener("dblclick", (ev) => {
    ev.stopPropagation();
    ev.preventDefault();
    board.showPopover(ev, t("board.editLabel"), (el) => board.edgeLabelMenu(el, e));
  });
  grab.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0 || board.space) return;
    ev.stopPropagation();
    let t: number|null = null;
    board.track(
      ev,
      (move) => {
        const hit = alongPath(r.samples || [], board.point(move));
        if (!hit) return;
        t = clamp(hit.t, 0.04, 0.96);
        text.setAttribute("x", String(hit.point.x));
        text.setAttribute("y", String(hit.point.y));
        grab.setAttribute("x", String(hit.point.x - box.width / 2 - pad));
        grab.setAttribute("y", String(hit.point.y - box.height / 2 - pad));
      },
      () => {
        if (t === null) return;
        const labelT = Math.round(t * 1000) / 1000;
        board.commit((d) => {
          const edge = allEdges(d).find((a) => a.id === e.id);
          if (edge) edge.folio = { ...edge.folio, labelT };
        });
      },
    );
  });
}

/** Draws each edge in its own group, rebuilding only the groups whose look has changed. */
export function paintEdges(board: Board, edges: CanvasEdge[]) {
  const cache: Map<string,{look:string,g:SVGGElement}> = (board.edgeDom ??= new Map<string, { look: string, g: SVGGElement }>());
  const seen = new Set();
  let previous: SVGGElement|null = null;
  for (const e of edges) {
    const r = board.routes.get(e.id);
    if (!r) continue;
    const own = topicLine(board, e);
    const colors = e.folio?.palette === "light" ? inks : classic;
    // Graphite, stored as its hex value, is the default line: it takes the mode's own shade.
    const color = colors[Number(e.color) - 1] || (e.color && e.color.toUpperCase() !== "#595959" ? e.color : !e.color && own?.color || "var(--folio-edge-line)");
    const ends = [["from", "none"], ["to", "arrow"]].filter(([side, fallback]) => (e[side + "End"] ?? fallback) === "arrow")
      .map(([side]) => {
        const isTo = side === "to";
        const tip = isTo ? r.samples?.at(-1) : r.samples?.[0],
          prior = isTo ? r.samples?.at(-2) : r.samples?.[1];
        const a = tip && prior
          ? (Math.atan2(tip.y - prior.y, tip.x - prior.x) * 180) / Math.PI
          : ({ left: 0, right: 180, top: 90, bottom: -90 }[(r[(side + "Side" as "fromSide"|"toSide")] as import("../types/canvas.ts").Side)] ?? 0);
        return [isTo ? r.x2 : r.x1, isTo ? r.y2 : r.y1, a];
      });
    const width = e.folio?.width || own?.width || 2;
    // Arrowheads stay legible at normal zoom and shrink with crowded ports at low zoom.
    const head = 6 + width * 2.2;
    const look = [r.d, color, width, e.folio?.dash ? 1 : 0, JSON.stringify(ends), e.label || "", r.labelX, r.labelY].join("|");
    let entry = cache.get(e.id);
    if (!entry || entry.look !== look) {
      const g = svg(board.dom, "g", { "data-edge-id": e.id });
      g.append(
        svg(board.dom, "path", {
          d: r.d, fill: "none", stroke: color, "stroke-width": width,
          "stroke-dasharray": e.folio?.dash ? "6 4" : "none", "vector-effect": "non-scaling-stroke",
        }),
        svg(board.dom, "path", {
          d: r.d, class: "fc-hit", fill: "none", stroke: "transparent", "stroke-width": 14,
          "vector-effect": "non-scaling-stroke",
        }),
      );
      for (const [x, y, a] of ends)
        g.append(svg(board.dom, "path", {
          d: `M ${-head} ${-head * 0.52} L 0 0 L ${-head} ${head * 0.52}`,
          style: `transform: translate(${x}px, ${y}px) rotate(${a}deg) scale(var(--fc-arrow-scale, 1)); stroke-width: calc(${width}px * var(--fc-arrow-stroke-scale, 1))`,
          stroke: color, "stroke-width": width, fill: "none", "stroke-linecap": "round", "stroke-linejoin": "round",
          "vector-effect": "non-scaling-stroke", "pointer-events": "none", class: "fc-edge-head",
        }));
      if (e.label) {
        const t = svg(board.dom, "text", {
          x: r.labelX, y: r.labelY, class: "fc-edge-label", "text-anchor": "middle", "dominant-baseline": "central",
        });
        t.textContent = e.label;
        g.append(t);
      }
      if (entry) entry.g.replaceWith(g);
      entry = { look, g };
      cache.set(e.id, entry);
    }
    seen.add(e.id);
    // Keep file order, which is also the paint order.
    const next: ChildNode|null = previous ? previous.nextSibling : board.edgeLayer.firstChild;
    if (entry.g !== next) board.edgeLayer.insertBefore(entry.g, next);
    previous = entry.g;
  }
  for (const [id, entry] of cache) if (!seen.has(id)) {
    entry.g.remove();
    cache.delete(id);
  }
  for (const node of ([...board.edgeLayer.childNodes] as SVGElement[])) if (!node.dataset?.edgeId || !seen.has(node.dataset.edgeId)) node.remove();
}

/** One listener per event type for every edge: the edge is looked up when the event comes. */
export function bindEdgeEvents(board: Board) {
  const edgeOf = (ev: MouseEvent) => {
    const id = (ev.target as Element).closest?.(".fc-hit") && ((ev.target as Element).closest("[data-edge-id]") as SVGElement)?.dataset.edgeId;
    return id ? allEdges(board.data).find((edge) => edge.id === id) : null;
  };
  board.edgeLayer.addEventListener("contextmenu", (ev) => {
    const e = edgeOf(ev);
    if (!e) return;
    ev.preventDefault();
    if (!board.pickedEdges.has(e.id)) board.select([], e.id);
    board.rightMenu(ev);
  });
  board.edgeLayer.addEventListener("dblclick", (ev) => {
    const e = edgeOf(ev);
    if (!e) return;
    ev.stopPropagation();
    ev.preventDefault();
    board.select([], e.id);
    board.showPopover(ev, t("board.editLabel"), el => board.edgeLabelMenu(el, e));
  });
  board.edgeLayer.addEventListener("pointerdown", (ev) => {
    const e = edgeOf(ev);
    if (!e || ev.button !== 0 || board.space) return;
    ev.stopPropagation();
    // As with cards, a modifier key adds a line to the picked ones or takes it out.
    if (ev.shiftKey || ev.metaKey || ev.ctrlKey) {
      const picked = new Set(board.pickedEdges);
      if (!picked.delete(e.id)) picked.add(e.id);
      board.selectEdges(picked);
    } else board.select([], e.id);
    board.stage.focus();
  });
}

/**
 * The connection point of the Connection points setting: with it on, a point shows on a selected card's
 * edge while the pointer is in the band just outside that edge, and pressing there starts a line.
 * The border itself and the corners stay for resizing.
 */
export function mountConnectDots(board: Board) {
  const layer = board.world.createDiv({ cls: "fc-connect-dots" });
  layer.hidden = true;
  const dot = layer.createDiv({ cls: "fc-connect-dot" });
  board.hoverPort = null;
  board.bind(board.stage, "pointermove", (e) => board.showHoverPort(board.hoverPortAt(e)));
  board.bind(board.stage, "pointerleave", () => board.showHoverPort(null));
  board.bind(board.stage, "pointerdown", (e) => {
    if (e.button !== 0) return;
    const port = board.hoverPortAt(e, true);
    if (!port) return;
    e.preventDefault();
    e.stopPropagation();
    board.showHoverPort(null);
    board.setConnectionMode(true, port);
    board.connectionPress = { id: e.pointerId, x: e.clientX, y: e.clientY };
    board.stage.focus({ preventScroll: true });
    board.updateConnection(e);
  }, { capture: true });
  return { layer, dot };
}

/**
 * The edge of a selected card whose outer band the pointer is in, as a connection start; or null.
 * Only selected cards offer points, so a press by an unpicked card (in a group, say) still picks.
 */
export function hoverPortAt(board: Board, e: PointerEvent, pressing: boolean): PinnedConnection | null {
  if (!board.prefs.connectHover || !board.selected.size || (!pressing && e.buttons) || board.gesture || board.penMode ||
    board.connecting || board.placement || board.space || board.viewer || board.stage.classList.contains("is-cropping")) return null;
  const target = e.target as Element | null;
  if (target !== board.connectDot) {
    if (board.isCanvasTool(target) || target?.closest?.(".fc-resize,.fc-tool-popover,.fc-viewer,.fc-crop,.fc-handles")) return null;
    // Over another card the press is for that card; the body of a group around the card is not one.
    const host = target?.closest?.<HTMLElement>(".fc-frame");
    if (host && board.items.get(host.dataset.id ?? "")?.node.type !== "group") return null;
  }
  const p = board.point(e), z = board.camera.z;
  const inner = 6 / z, outer = 24 / z, corner = 14 / z;
  let best = null;
  for (let i = board.nodes.length - 1; i >= 0; i--) {
    const n = board.nodes[i];
    if (!board.selected.has(n.id) || n.folio?.kind === "mindmap" || !(n.width > 0 && n.height > 0) || board.items.get(n.id)?.ctrl?.isEditing?.()) continue;
    if (p.x < n.x - outer || p.x > n.x + n.width + outer || p.y < n.y - outer || p.y > n.y + n.height + outer) continue;
    const dx = Math.max(n.x - p.x, 0, p.x - n.x - n.width);
    const dy = Math.max(n.y - p.y, 0, p.y - n.y - n.height);
    if (!dx && !dy) {
      if (n.type === "group") continue;
      return null;
    }
    if (dx && dy) continue;
    const distance = dx || dy;
    const along = dx ? p.y - n.y : p.x - n.x;
    const span = dx ? n.height : n.width;
    if (distance < inner || distance > outer || along < corner || along > span - corner) continue;
    if (n.type === "group" ? !best : !best || best.node.type === "group" || distance < best.distance)
      best = { node: n, distance };
  }
  if (!best) return null;
  const n = best.node;
  const pin = nearestPort(n, p);
  const span = pin.side === "top" || pin.side === "bottom" ? n.width : n.height;
  // Near the middle of the edge, the point settles on the middle.
  const t = Math.abs(pin.t - 0.5) * span * z < 12 ? 0.5 : pin.t;
  const anchor = {
    top: { x: n.x + n.width * t, y: n.y }, bottom: { x: n.x + n.width * t, y: n.y + n.height },
    left: { x: n.x, y: n.y + n.height * t }, right: { x: n.x + n.width, y: n.y + n.height * t },
  }[pin.side];
  return { id: n.id, side: pin.side, t, anchor };
}

/**
 * Two cards may have any number of lines between them: they run side by side. Only a line that would lie
 * on another is turned down: both ends set to the same points, or the same two topics of a map.
 */
export function makeEdge(board: Board, from: Connection, to: Connection) {
  const set = !from.free && !to.free && (from.side && to.side || from.topic && to.topic && from.id === to.id);
  const duplicate = set ? board.duplicateEdge(from, to) : null;
  if (duplicate) {
    new Notice(t("board.connectionExists"));
    return board.select([], duplicate.id);
  }
  const edge = board.connectionEdge(uid(), from, to);
  if (isEdgeRoute(board.prefs.edgeRoute)) edge.folio.route = board.prefs.edgeRoute;
  board.commit((d) => {
    // A line with a free end is stored with the other free lines in `folio.lines`, not in `edges`.
    if (from.free || to.free) ((d.folio ??= {}).lines ??= []).push(edge);
    else (d.edges ??= []).push(edge);
  });
  board.select([], edge.id);
}

/** Lines from several topics of a map to another of its topics; ones already there stay as they are. */
export function convergeTopics(board: Board, id: string, from: string[], to: string) {
  const edges = from.filter(topic => topic !== to && !board.duplicateEdge({ id, topic }, { id, topic: to }))
    .map(topic => board.connectionEdge(uid(), { id, topic }, { id, topic: to }));
  if (!edges.length) {
    if (from.some(topic => topic !== to)) new Notice(t("board.connectionExists"));
    return;
  }
  // Without a look of their own they are drawn as branches of the map: no arrowhead either.
  for (const edge of edges) edge.toEnd = "none";
  // The map keeps its controller, and with it the topics picked.
  board.commit((d) => { (d.edges ??= []).push(...edges); }, {}, id);
}

/** The look a line between two topics of one map takes from the map. */
function topicLine(board: Board, edge: CanvasEdge) {
  const { fromTopic, toTopic } = edge.folio ?? {};
  if (!edge.fromNode || edge.fromNode !== edge.toNode || typeof fromTopic !== "string" || typeof toTopic !== "string") return null;
  return board.items.get(edge.fromNode)?.ctrl?.topicLine?.(fromTopic) ?? null;
}

/** The same, for its path: a route, bend or side chosen by hand is kept. */
function mapLine(board: Board, edge: CanvasEdge) {
  const { route, manualBend, bend, autoRoute } = edge.folio ?? {};
  if (route || manualBend || bend || autoRoute === false || edge.fromSide || edge.toSide) return null;
  const line = topicLine(board, edge);
  const node = line && board.items.get(edge.fromNode)?.node;
  if (!node) return line;
  const topics = [...(board.items.get(node.id)?.ctrl?.visibleTopics?.() ?? [])];
  const target = board.items.get(node.id)?.ctrl?.topicLine?.(edge.folio?.toTopic as string);
  const over = target?.tip && line.vertical ? { past: line.past } : undefined;
  return { ...line, over, avoid: topics.map(id => board.topicRect(node, id)).filter(rect => rect !== null) };
}

/** Both ends in one map, folded into the same topic: there is nothing to draw. */
function isFolded(board: Board, edge: CanvasEdge) {
  const { fromTopic, toTopic } = edge.folio ?? {};
  if (edge.fromNode !== edge.toNode || typeof fromTopic !== "string" || typeof toTopic !== "string" || fromTopic === toTopic) return false;
  const node = board.items.get(edge.fromNode)?.node;
  const a = node && board.topicRect(node, fromTopic), b = node && board.topicRect(node, toTopic);
  return Boolean(a && b && a.x === b.x && a.y === b.y);
}

/** An existing edge joining the same two ends (same cards, topics and points on their sides), either way round. */
export function duplicateEdge(board: Board, from: Connection, to: Connection) {
  if (from.free || to.free) return null;
  const end = (edge: CanvasEdge, name: "from" | "to") => {
    return {
      id: edge[(name + "Node" as "fromNode" | "toNode")],
      topic: edge.folio?.[(name + "Topic" as "fromTopic" | "toTopic")] ?? undefined,
      side: edge[(name + "Side" as "fromSide" | "toSide")] ?? undefined,
      t: edge.folio?.[(name + "T" as "fromT" | "toT")],
    };
  };
  const same = (a: Partial<CardConnection>, b: Partial<CardConnection>) => a.id === b.id && (a.topic || undefined) === (b.topic || undefined) &&
    (a.side || undefined) === (b.side || undefined) && (!a.side || Math.abs((a.t ?? 0.5) - (b.t ?? 0.5)) < 0.02);
  return allEdges(board.data).find((edge) => {
    const a = end(edge, "from"), b = end(edge, "to");
    return (same(a, from) && same(b, to)) || (same(a, to) && same(b, from));
  }) || null;
}

export function connectionTarget(board: Board, e: PointerEvent, surface: Element|null): CardConnection | null {
  if (board.isCanvasTool(surface)) return null;
  const p = board.point(e);
  const threshold = 12 / board.camera.z;
  const hitId = surface?.closest(".fc-frame")?.getAttribute("data-id");
  const hit = hitId ? board.items.get(hitId) : undefined;
  const hitTopic = surface?.closest("[data-topic-id]")?.getAttribute("data-topic-id") ?? undefined;
  // A foreground edge remains hittable from the outside, including over its parent group.
  const near = (node: CanvasNode, topic: string|undefined, rect: Rect|null) => {
    if (!rect || !(rect.width > 0 && rect.height > 0) ||
        p.x < rect.x - threshold || p.x > rect.x + rect.width + threshold ||
        p.y < rect.y - threshold || p.y > rect.y + rect.height + threshold) return null;
    const pin = nearestPort(rect, p);
    return pin.distance <= threshold ? { id: node.id, topic, ...pin } : null;
  };
  const atHit = () => {
    if (!hit) return null;
    const rect = (hitTopic && board.topicRect(hit.node, hitTopic)) || hit.node;
    return near(hit.node, hitTopic, rect) || { id: hit.node.id, topic: hitTopic };
  };
  if (hitTopic || (hit && hit.node.type !== "group" && hit.node.folio?.kind !== "mindmap")) return atHit();
  let groupPin;
  for (let i = board.nodes.length - 1; i >= 0; i--) {
    const node = board.nodes[i];
    if (node.folio?.kind === "mindmap") {
      for (const topic of board.items.get(node.id)?.ctrl?.visibleTopics?.() || []) {
        const pin = near(node, topic, board.topicRect(node, topic));
        if (pin) return pin;
      }
      continue;
    }
    const pin = near(node, undefined, node);
    if (!pin) continue;
    if (node.type !== "group") return pin;
    if (!groupPin || (node.folio?.kind === "column" && board.items.get(groupPin.id)?.node.folio?.kind !== "column"))
      groupPin = pin;
  }
  return groupPin || atHit();
}

export function connectionPointerDown(board: Board, e: PointerEvent) {
  board.connectionClick = false;
  if (!board.connecting || board.space || e.button !== 0 ||
    (e.target as Element).closest(".fc-tools,.fc-view-controls,.fc-context-tools")) return;
  board.connectionClick = true;
  e.preventDefault();
  e.stopPropagation();
  board.stage.focus({ preventScroll: true });
  const target = board.connectionTarget(e);
  if (board.connectionStart) return board.finishConnection(target, e);
  // Pressing empty canvas starts a line with a free end there.
  const start: Connection|null = board.canConnectTo(target) ? target : { free: true, point: board.point(e) };
  board.setConnectionMode(true, start);
  board.connectionPress = { id: e.pointerId, x: e.clientX, y: e.clientY };
  board.updateConnection(e);
}

/**
 * Ends the line on `target`, or, with no card there, at the pointer as a free end: only past a
 * short distance (a short slip off a card is not a line) and never between two free ends that
 * are almost the same point.
 */
export function finishConnection(board: Board, target: Connection|null, e: PointerEvent|null) {
  const from = board.connectionStart;
  if (!from) return;
  if (target && board.canConnectTo(target)) {
    board.setConnectionMode(false);
    return board.makeEdge(from, target);
  }
  const origin = board.connectionOrigin();
  if (!e || !origin) return;
  const point = board.point(e);
  const distance = Math.hypot(point.x - origin.x, point.y - origin.y) * board.camera.z;
  if (distance < (from.free ? 12 : 24)) return;
  board.setConnectionMode(false);
  board.makeEdge(from, { free: true, point });
}

export function updateConnection(board: Board, e: PointerEvent) {
  if (!board.connecting || board.space) return;
  const hit = board.connectionTarget(e);
  const target = board.canConnectTo(hit) ? hit : null;
  board.showConnectionPin(target);
  if (!board.connectionStart) return;
  const edge = board.connectionEdge("preview", board.connectionStart, target || { free: true, point: board.point(e) });
  const nodes = [board.connectionStart.id, target?.id].map(id => id ? board.items.get(id)?.node : undefined).filter(node => node !== undefined);
  const preview = routeEdges(nodes, [edge], undefined, {
    topicRect: (node, id) => board.topicRect(node, id),
  }).get(edge.id);
  if (preview) board.connectionPreview.setAttribute("d", preview.d);
}
