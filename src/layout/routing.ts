import type { CanvasEdge, CanvasNode, FolioEdgeData, Point, Rect, Side } from "../types/canvas.ts";
import { clearJoin, clearLoop, overPath } from "./branch.ts";
import { center, clamp, isRect } from "./geometry.ts";

type TopicRect = (node: CanvasNode, topic: string) => Rect | null | undefined;
type FreeEndpoint = {
  node?: undefined;
  point: Point;
  nodeId?: undefined;
  topicId?: undefined;
  side?: undefined;
  mode: "free";
  t?: undefined;
};
type AnchoredEndpoint = {
  node: Rect & { id: string };
  point?: undefined;
  nodeId: string;
  topicId?: string;
  side?: Side;
  mode: "float" | "pin";
  t: number;
};
type Endpoint = FreeEndpoint | AnchoredEndpoint;
type SidePair = { fromSide: Side | undefined, toSide: Side | undefined, score: number };
type Route = {
  edge: CanvasEdge;
  from: Endpoint;
  to: Endpoint;
  fromT: number;
  toT: number;
  lane: number;
  pairs?: SidePair[];
  fromSide?: Side;
  toSide?: Side;
  fromCrowded?: boolean;
  toCrowded?: boolean;
  [key: string]: unknown;
};
type PreviousRoute = {
  fromNodeId?: string;
  toNodeId?: string;
  fromTopicId?: string;
  toTopicId?: string;
  fromSide?: Side;
  toSide?: Side;
};
type Path = { d: string, samples: Point[] };
type Segment = { start: Point, end: Point, vector: Point, size: number };
type PathMetrics = { segments: Segment[], distance: number, bounds: Rect };
export type ShapeGeometry = Path & {
  metrics: PathMetrics;
  lane: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  x: number;
  y: number;
  labelX: number;
  labelY: number;
  bendX: number;
  bendY: number;
  fromSide: Side | undefined;
  toSide: Side | undefined;
  fromT: number;
  toT: number;
  fromNodeId: string | undefined;
  toNodeId: string | undefined;
  fromTopicId: string | undefined;
  toTopicId: string | undefined;
};
type ShapeOptions = { lane?: number, clearBend?: boolean };
/** A line drawn like the branches of its mind map; `outward` is the way its topics grow. */
/** `avoid` holds the boxes of the map's topics, which the line goes around; `over` leads it to the end of a timeline. */
export type BranchLook = { vertical: boolean, outward: number, mode?: string, underline: boolean, avoid?: Rect[], over?: { past: number | null } };
type RouteOptions = { zoom?: number, optimize?: boolean, topicRect?: TopicRect, branch?: (edge: CanvasEdge) => BranchLook | null };
type NearestPort = { side: Side, t: number, anchor: Point, distance: number };
type SocketNeighbor = { route: Route, name: "from" | "to", order: number };
const ALIGN_SCREEN = 48;
/** Ends joined at the middle of a side straighten up to here even when their place was chosen by hand. */
const MIDDLE_SCREEN = 12;
const PIN_PENALTY = 80;
const SIDES: Side[] = ["left", "right", "top", "bottom"];
const NORMAL: Record<string, Point | undefined> = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 }
};

function knownSide(side: string | undefined): Side | undefined {
  return SIDES.includes((side as Side)) ? (side as Side) : undefined;
}

/**
 * One end of an edge. A card end is `fromNode`/`toNode` with an optional side, and in `folio` the
 * position along that side (`fromT`), a mind-map topic (`fromTopic`) and `fromFloat` when it
 * follows the card's nearest side. A free end has no card and its point in `folio.from` ({x, y}).
 */
function endpoint(edge: CanvasEdge, name: "from" | "to", nodes: Map<string, CanvasNode>, topicRect: TopicRect | undefined): Endpoint | null {
  const folio: FolioEdgeData = edge.folio ?? {};
  const nodeId = edge[(name + "Node" as "fromNode"|"toNode")];
  const node = nodes.get(nodeId);
  if (!isRect(node)) {
    const free = folio[name];
    return Number.isFinite(free?.x) && Number.isFinite(free?.y) ? { point: { x: (free as Point).x, y: (free as Point).y }, mode: "free" } : null;
  }
  const side = knownSide(edge[(name + "Side" as "fromSide"|"toSide")]);
  const floating = folio[name + "Float"] === true || !side;
  const t = folio[(name + "T" as "fromT"|"toT")];
  const topic = folio[(name + "Topic" as "fromTopic"|"toTopic")];
  const topicBounds = typeof topic === "string" && topicRect?.(node as CanvasNode, topic);
  const topicId = isRect(topicBounds) ? topic : undefined;
  return {
    node: topicId ? { ...(topicBounds as Rect), id: JSON.stringify([nodeId, topicId]) } : (node as CanvasNode),
    nodeId,
    topicId,
    side,
    mode: floating ? "float" : "pin",
    t: Number.isFinite(t) ? clamp((t as number), 0, 1) : 0.5
  };
}

function port(end: { node?: Rect, point?: Point }, side: Side | undefined, t: number = 0.5): Point {
  if (!end.node) return (end.point as Point);
  const { x, y, width, height } = end.node;
  if (side === "left") return { x, y: y + height * t };
  if (side === "right") return { x: x + width, y: y + height * t };
  if (side === "top") return { x: x + width * t, y };
  return { x: x + width * t, y: y + height };
}

function nearestPort(node: Rect, point: Point): NearestPort {
  let nearest: NearestPort | undefined;
  for (const side of SIDES) {
    const horizontal = side === "top" || side === "bottom";
    const t = clamp(horizontal ? (point.x - node.x) / node.width : (point.y - node.y) / node.height, 0, 1);
    const anchor = port({ node }, side, t);
    const distance = Math.hypot(point.x - anchor.x, point.y - anchor.y);
    if (!nearest || distance < nearest.distance) nearest = { side, t, anchor, distance };
  }
  // SIDES contains all four sides, so the first iteration always sets nearest.
  return (nearest as NearestPort);
}

function endpointCenter(end: Endpoint): Point {
  return end.node ? center(end.node) : end.point;
}

function delta(a: Point, b: Point): Point {
  return { x: b.x - a.x, y: b.y - a.y };
}

function dot(a: Point, b: Point): number {
  return a.x * b.x + a.y * b.y;
}

function shift(point: Point, vector: Point, distance: number): Point {
  return { x: point.x + vector.x * distance, y: point.y + vector.y * distance };
}

function midpoint(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function length(vector: Point): number {
  return Math.hypot(vector.x, vector.y);
}

function sameAnchor(a: Endpoint, b: Endpoint): boolean {
  return !!a.node && !!b.node && a.nodeId === b.nodeId && a.topicId === b.topicId;
}

function faces(end: Endpoint, side: Side | undefined, other: Endpoint): boolean {
  if (!side || sameAnchor(end, other)) return false;
  return dot((NORMAL[side] as Point), delta(endpointCenter(end), endpointCenter(other))) > 0;
}

function sideChoices(end: Endpoint, other: Endpoint, previous: Side | undefined, manual: boolean): Array<Side | undefined> {
  if (!end.node) return [undefined];
  if (manual && end.side) return [end.side];
  if (end.mode === "pin" && faces(end, end.side, other)) return [end.side];
  if (faces(end, previous, other)) return [previous];
  return SIDES;
}

function portFraction(end: Endpoint): number {
  return end.mode === "pin" ? end.t : 0.5;
}

function directionCost(end: Endpoint, other: Endpoint, side: Side | undefined, point: Point, oppositePoint: Point): number {
  if (!side) return 0;
  const vector = delta(point, oppositePoint);
  const backwards = Math.max(0, -dot((NORMAL[side] as Point), vector));
  const behindCenter = faces(end, side, other) ? 0 : 44;
  const pin = end.mode === "pin" && end.side !== side ? PIN_PENALTY : 0;
  return backwards * 3 + behindCenter + pin;
}

const ELBOW_BEND = 24;
const OFF_AXIS = 160;
const AXIS_RATIO = 1.2;

/** "x" or "y" when the other card lies clearly more along that axis than the other one. */
function dominantAxis(from: Endpoint, to: Endpoint): "x" | "y" | null {
  if (!from.node || !to.node) return null;
  const d = delta(endpointCenter(from), endpointCenter(to));
  if (Math.abs(d.y) > AXIS_RATIO * Math.abs(d.x)) return "y";
  if (Math.abs(d.x) > AXIS_RATIO * Math.abs(d.y)) return "x";
  return null;
}

function offAxis(axis: "x" | "y" | null, side: Side | undefined): number {
  if (!axis || !side) return 0;
  const horizontal = side === "left" || side === "right";
  return horizontal === (axis === "y") ? OFF_AXIS : 0;
}

/** The cost of the elbow drawn between two ports, with a bend weighing more than in drawing it. */
/** The normals a line leaves and enters by: its sides', or along the line where an end has none. */
function endNormals(start: Point, end: Point, fromSide: Side | undefined, toSide: Side | undefined): [Point, Point] {
  const chord = delta(start, end);
  const distance = length(chord) || 1;
  return [NORMAL[(fromSide as string)] ?? { x: chord.x / distance, y: chord.y / distance },
    NORMAL[(toSide as string)] ?? { x: -chord.x / distance, y: -chord.y / distance }];
}

/** How far a curve's handles reach from its ends. */
function curveHandle(a: Point, b: Point, startNormal: Point, endNormal: Point): number {
  const handle = clamp(length(delta(a, b)) * 0.45, 22, 160);
  // Ends that face each other across a gap: handles longer than half the gap cross and the
  // curve doubles back on itself, so they stop at half of it.
  if (startNormal.x * endNormal.x + startNormal.y * endNormal.y < -0.99) {
    const gap = (b.x - a.x) * startNormal.x + (b.y - a.y) * startNormal.y;
    if (gap > 0) return Math.min(handle, gap / 2);
  }
  return handle;
}

const CROSSES_OWN_CARD = 400;

/**
 * Whether a line between these ports would run through the inside of either of its own cards: a
 * side pair like that (a curve leaving a card's right to enter the top of a card above it) passes
 * over the card it connects, while another pair can go round.
 */
function crossesOwnCards(route: Route, start: Point, end: Point, fromSide: Side | undefined, toSide: Side | undefined): boolean {
  const { from, to, edge } = route;
  if (sameAnchor(from, to) || edge.folio?.route === "straight") return false;
  const [startNormal, endNormal] = endNormals(start, end, fromSide, toSide);
  let points: Point[];
  if (edge.folio?.route === "elbow") points = elbowPath(start, end, midpoint(start, end), startNormal, endNormal, false).samples;
  else {
    const handle = curveHandle(start, end, startNormal, endNormal);
    points = cubicSamples(start, shift(start, startNormal, handle), shift(end, endNormal, handle), end);
  }
  for (const own of [from.node, to.node]) {
    if (!own) continue;
    const inset = Math.min(4, own.width / 4, own.height / 4);
    const inside = (p: Point) => p.x > own.x + inset && p.x < own.x + own.width - inset
      && p.y > own.y + inset && p.y < own.y + own.height - inset;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      for (let k = 0; k <= 8; k++) if (inside({ x: a.x + (b.x - a.x) * k / 8, y: a.y + (b.y - a.y) * k / 8 })) return true;
    }
  }
  return false;
}

function elbowScore(start: Point, end: Point, fromSide: Side | undefined, toSide: Side | undefined): number {
  const [startNormal, endNormal] = endNormals(start, end, fromSide, toSide);
  const points = elbowPath(start, end, midpoint(start, end), startNormal, endNormal, false).samples;
  let bends = 0;
  for (let i = 2; i < points.length; i++) {
    const a = delta(points[i - 2], points[i - 1]);
    const b = delta(points[i - 1], points[i]);
    if (Math.sign(a.x) !== Math.sign(b.x) || Math.sign(a.y) !== Math.sign(b.y)) bends++;
  }
  return elbowCost(points) + ELBOW_BEND * bends;
}

function sidePairs(route: Route, previous: PreviousRoute | undefined, zoom: number): SidePair[] {
  const { from, to, edge } = route;
  const manual = edge.folio?.autoRoute === false;
  const priorFrom = previous?.fromNodeId === from.nodeId && previous?.fromTopicId === from.topicId
    ? previous?.fromSide : undefined;
  const priorTo = previous?.toNodeId === to.nodeId && previous?.toTopicId === to.topicId
    ? previous?.toSide : undefined;
  const pairs: SidePair[] = [];
  const elbow = edge.folio?.route === "elbow";
  const axis = elbow ? dominantAxis(from, to) : null;
  for (const fromSide of sideChoices(from, to, priorFrom, manual)) {
    for (const toSide of sideChoices(to, from, priorTo, manual)) {
      const candidate = { ...route, fromSide, toSide };
      alignPorts(candidate, zoom);
      const start = port(from, fromSide, candidate.fromT);
      const end = port(to, toSide, candidate.toT);
      // An elbow is judged by the path it would draw (its bends and any doubling back), and leaves
      // along the axis the other card mostly lies on: a card well below is reached from the bottom.
      let score = (elbow ? elbowScore(start, end, fromSide, toSide) + offAxis(axis, fromSide) + offAxis(axis, toSide)
        : length(delta(start, end)))
        + directionCost(from, to, fromSide, start, end)
        + directionCost(to, from, toSide, end, start);
      if (sameAnchor(from, to) && fromSide === toSide) score += 160;
      if (crossesOwnCards(route, start, end, fromSide, toSide)) score += CROSSES_OWN_CARD;
      if (priorFrom && fromSide !== priorFrom) score += 4;
      if (priorTo && toSide !== priorTo) score += 4;
      pairs.push({ fromSide, toSide, score });
    }
  }
  return pairs.sort((a, b) => a.score - b.score);
}

function eachEnd(route: Route, callback: (name: "from" | "to", end: Endpoint, other: Endpoint) => void): void {
  callback("from", route.from, route.to);
  callback("to", route.to, route.from);
}

function distributePorts(routes: Route[]): void {
  const sockets: Map<string, SocketNeighbor[]> = new Map();
  for (const route of routes) {
    if (route.edge.folio?.autoRoute === false) continue;
    eachEnd(route, (name, end, other) => {
      const side = route[name + "Side"];
      if (!side || end.mode !== "float") return;
      const key = JSON.stringify([end.node.id, side]);
      const neighbors = sockets.get(key) ?? [];
      const otherCenter = endpointCenter(other);
      const order = side === "left" || side === "right" ? otherCenter.y : otherCenter.x;
      neighbors.push({ route, name, order });
      sockets.set(key, neighbors);
    });
  }
  for (const neighbors of sockets.values()) {
    if (neighbors.length < 2) continue;
    neighbors.sort((a, b) => a.order - b.order || String(a.route.edge.id).localeCompare(String(b.route.edge.id)));
    const step = Math.min(0.28, 0.8 / (neighbors.length - 1));
    neighbors.forEach(({ route, name }, index) => {
      route[name + "T"] = 0.5 + step * (index - (neighbors.length - 1) / 2);
      route[name + "Crowded"] = true;
    });
  }
}

function assignLanes(routes: Route[]): void {
  const parallel: Map<string, Route[]> = new Map();
  for (const route of routes) {
    if (!route.from.node || !route.to.node) continue;
    const pair = [route.from.node.id, route.to.node.id].sort();
    const key = JSON.stringify(pair);
    const siblings = parallel.get(key) ?? [];
    siblings.push(route);
    parallel.set(key, siblings);
  }
  for (const siblings of parallel.values()) {
    if (siblings.length < 2) continue;
    siblings.sort((a, b) => String(a.edge.id).localeCompare(String(b.edge.id)));
    siblings.forEach((route, index) => {
      if (route.edge.folio?.autoRoute === false || route.edge.folio?.manualBend) return;
      const middle = index - (siblings.length - 1) / 2;
      route.lane = Math.sign(middle) * Math.ceil(Math.abs(middle)) * 8;
    });
  }
}

function alignPorts(route: Route, zoom: number): void {
  const { from, to, fromSide, toSide } = route;
  const manual = route.edge.folio?.autoRoute === false;
  if (!from.node || !to.node || route.lane || route.edge.folio?.manualBend
    || (manual && [route.fromT, route.toT].some((t) => Math.abs(t - 0.5) > 0.02))
    || (route.fromCrowded && route.toCrowded)) return;
  const opposite = (fromSide === "left" && toSide === "right") || (fromSide === "right" && toSide === "left")
    || (fromSide === "top" && toSide === "bottom") || (fromSide === "bottom" && toSide === "top");
  if (!opposite) return;
  const horizontal = fromSide === "left" || fromSide === "right";
  const axis = horizontal ? "y" : "x";
  const extent = horizontal ? "height" : "width";
  if (!from.node[extent] || !to.node[extent]) return;
  const start = port(from, fromSide, route.fromT);
  const end = port(to, toSide, route.toT);
  const a = start[axis];
  const b = end[axis];
  const facing = NORMAL[fromSide];
  if (!facing || dot(facing, delta(start, end)) <= 0) return;
  const low = Math.max(from.node[axis], to.node[axis]);
  const high = Math.min(from.node[axis] + from.node[extent], to.node[axis] + to.node[extent]);
  if (low > high) return;
  const preferred = route.fromCrowded ? a : route.toCrowded ? b : (a + b) / 2;
  const aligned = clamp(preferred, low, high);
  if ((route.fromCrowded || route.toCrowded) && aligned !== preferred) return;
  const sharedEdge = Math.min(
    Math.abs(from.node[axis] - to.node[axis]),
    Math.abs(from.node[axis] + from.node[extent] - to.node[axis] - to.node[extent]),
  ) * zoom <= 12;
  if (manual && Math.abs(a - b) * zoom > MIDDLE_SCREEN) return;
  if (Math.abs(a - b) * zoom > ALIGN_SCREEN && (!sharedEdge || route.fromCrowded || route.toCrowded)) return;
  route.fromT = (aligned - from.node[axis]) / from.node[extent];
  route.toT = (aligned - to.node[axis]) / to.node[extent];
}

function cubicSamples(a: Point, b: Point, c: Point, d: Point): Point[] {
  return Array.from({ length: 13 }, (_, index) => {
    const t = index / 12;
    const s = 1 - t;
    const factors = [s ** 3, 3 * s * s * t, 3 * s * t * t, t ** 3];
    const points = [a, b, c, d];
    return points.reduce((result, point, i) => shift(result, point, factors[i]), { x: 0, y: 0 });
  });
}

function fmt(point: Point): string {
  return point.x + " " + point.y;
}

function polyline(points: Point[]): Path {
  return { d: "M " + points.map(fmt).join(" L "), samples: points };
}

function elbowPath(a: Point, b: Point, mid: Point, startNormal: Point, endNormal: Point, bent: boolean): Path {
  const orthogonal = (normal: Point): Point => Math.abs(normal.x) >= Math.abs(normal.y)
    ? { x: Math.sign(normal.x), y: 0 }
    : { x: 0, y: Math.sign(normal.y) };
  let distance = clamp(length(delta(a, b)) * 0.2, 16, 48);
  // Ends that face each other across a narrow gap share it: stubs longer than half the gap would
  // cross and make the line double back.
  const out = orthogonal(startNormal);
  const back = orthogonal(endNormal);
  if (out.x === -back.x && out.y === -back.y) {
    const gap = dot(out, delta(a, b));
    if (gap > 0) distance = Math.min(distance, gap / 2);
  }
  const start = shift(a, orthogonal(startNormal), distance);
  const end = shift(b, orthogonal(endNormal), distance);
  const points: Point[] = [a, start];
  // Without a bend, take the plainest orthogonal route: one that never runs back over itself
  // (a fixed channel could overshoot past the exit stub and return).
  if (!bent) {
    const routes: Point[][] = [
      [{ x: mid.x, y: start.y }, { x: mid.x, y: end.y }],
      [{ x: start.x, y: mid.y }, { x: end.x, y: mid.y }],
      [{ x: end.x, y: start.y }],
      [{ x: start.x, y: end.y }],
    ].map(corners => [a, start, ...corners, end, b]);
    const best = routes.map<[number, Point[]]>(route => [elbowCost(route), route]).sort((p, q) => p[0] - q[0])[0][1];
    return polyline(best.filter((point, index) => !index || length(delta(point, best[index - 1])) > 1e-6));
  }
  const horizontal = start.x === a.x && end.x === b.x;
  if (horizontal) {
    points.push({ x: start.x, y: mid.y });
    if (bent) points.push(mid);
    points.push({ x: end.x, y: mid.y });
  } else {
    points.push({ x: mid.x, y: start.y });
    if (bent) points.push(mid);
    points.push({ x: mid.x, y: end.y });
  }
  points.push(end, b);
  return polyline(points.filter((point, index) => !index || length(delta(point, points[index - 1])) > 1e-6));
}

/** Length plus heavy costs for reversing along a line and for diagonal steps, and a small cost per bend. */
function elbowCost(route: Point[]): number {
  const points = route.filter((point, index) => !index || length(delta(point, route[index - 1])) > 1e-6);
  let cost = 0;
  let previous: Point | null = null;
  for (let i = 1; i < points.length; i++) {
    const step = delta(points[i - 1], points[i]);
    const size = length(step);
    cost += size;
    if (Math.abs(step.x) > 1e-6 && Math.abs(step.y) > 1e-6) cost += 1e6;
    const direction = { x: Math.sign(Math.round(step.x * 1e3)), y: Math.sign(Math.round(step.y * 1e3)) };
    if (previous) {
      if (direction.x === -previous.x && direction.y === -previous.y) cost += 1e4;
      else if (direction.x !== previous.x || direction.y !== previous.y) cost += 8;
    }
    previous = direction;
  }
  return cost;
}

function sampleMetrics(samples: Point[]): PathMetrics {
  const segments: Segment[] = [];
  let distance = 0;
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  samples.forEach((point, index) => {
    left = Math.min(point.x, left);
    top = Math.min(point.y, top);
    right = Math.max(point.x, right);
    bottom = Math.max(point.y, bottom);
    if (!index) return;
    const previous = samples[index - 1];
    const vector = delta(previous, point);
    const size = length(vector);
    if (!size) return;
    segments.push({ start: previous, end: point, vector, size });
    distance += size;
  });
  const bounds = { x: left, y: top, width: right - left, height: bottom - top };
  return { segments, distance, bounds };
}

/** The point a fraction t (0–1, default the middle) of the way along a sampled path. */
function labelPosition(samples: Point[], metrics: PathMetrics, t: number = 0.5): Point {
  let offset = metrics.distance * t;
  for (const { start, vector, size } of metrics.segments) {
    if (offset <= size) return shift(start, vector, offset / size);
    offset -= size;
  }
  return samples[0];
}

function shape(route: Route, { lane = route.lane, clearBend = false }: ShapeOptions = {}): ShapeGeometry {
  const { from, to, fromSide, toSide, fromT, toT, edge } = route;
  const a = port(from, fromSide, fromT);
  const b = port(to, toSide, toT);
  const chord = delta(a, b);
  const distance = length(chord);
  const axis = distance ? shift({ x: 0, y: 0 }, chord, 1 / distance) : { x: 1, y: 0 };
  const normal = { x: -axis.y, y: axis.x };
  const startNormal = NORMAL[(fromSide as string)] ?? axis;
  const endNormal = NORMAL[(toSide as string)] ?? { x: -axis.x, y: -axis.y };
  const firstId = String(from.node?.id ?? "");
  const secondId = String(to.node?.id ?? "");
  const offset = lane * (firstId > secondId ? -1 : 1);
  const folio: FolioEdgeData = edge.folio ?? {};
  const bend = clearBend ? undefined : folio.bend;
  const middle = midpoint(a, b);
  const bendPoint = Number.isFinite(bend) ? shift(middle, normal, (bend as number)) : middle;
  const mid = shift(bendPoint, normal, offset);
  const bent = length(delta(middle, mid)) > 1e-6;
  const style = folio.route;
  let path: Path;
  const collinear = fromSide && toSide && !bent && Math.abs(dot(normal, startNormal)) < 1e-6
    && dot(axis, startNormal) > 0 && dot(axis, endNormal) < 0;
  if (style === "straight" || (style === "elbow" && collinear) || (!style && !from.node && !to.node && !bent)) {
    path = polyline(bent ? [a, mid, b] : [a, b]);
  } else if (style === "elbow") {
    path = elbowPath(a, b, mid, startNormal, endNormal, bent);
  } else {
    const handle = curveHandle(a, b, startNormal, endNormal);
    let control1 = shift(a, startNormal, handle);
    let control2 = shift(b, endNormal, handle);
    if (sameAnchor(from, to) && fromSide === toSide) {
      const tangent = { x: -startNormal.y, y: startNormal.x };
      control1 = shift(shift(a, startNormal, 52), tangent, 28);
      control2 = shift(shift(b, endNormal, 52), tangent, -28);
    }
    if (bent) {
      const tangent = clamp(distance * 0.2, 12, 75);
      const entry = shift(mid, axis, -tangent);
      const exit = shift(mid, axis, tangent);
      path = {
        d: "M " + fmt(a) + " C " + fmt(control1) + " " + fmt(entry) + " " + fmt(mid)
          + " C " + fmt(exit) + " " + fmt(control2) + " " + fmt(b),
        samples: cubicSamples(a, control1, entry, mid).concat(cubicSamples(mid, exit, control2, b).slice(1))
      };
    } else {
      path = {
        d: "M " + fmt(a) + " C " + fmt(control1) + " " + fmt(control2) + " " + fmt(b),
        samples: cubicSamples(a, control1, control2, b)
      };
    }
  }
  return finishShape(route, path, a, b, lane, bent ? mid : undefined);
}

function finishShape(route: Route, path: Path, a: Point, b: Point, lane: number, bend?: Point): ShapeGeometry {
  const { from, to, fromSide, toSide, fromT, toT } = route;
  const folio: FolioEdgeData = route.edge.folio ?? {};
  const metrics = sampleMetrics(path.samples);
  // The label sits in the middle unless it was dragged along the line (folio.labelT); the bend handle
  // stays in the middle either way.
  const center = labelPosition(path.samples, metrics);
  const label = Number.isFinite(folio.labelT) ? labelPosition(path.samples, metrics, clamp((folio.labelT as number), 0.04, 0.96)) : center;
  const handle = bend ?? center;
  return {
    ...path, metrics, lane, x1: a.x, y1: a.y, x2: b.x, y2: b.y,
    x: label.x, y: label.y, labelX: label.x, labelY: label.y, bendX: handle.x, bendY: handle.y,
    fromSide, toSide, fromT, toT,
    fromNodeId: from.nodeId, toNodeId: to.nodeId, fromTopicId: from.topicId, toTopicId: to.topicId
  };
}

/** From the middle of one topic's side to the middle of the other's, as the map draws its own branches. */
function branchShape(route: Route, look: BranchLook): ShapeGeometry {
  const { vertical, mode, outward } = look;
  const a = route.from.node as Rect, b = route.to.node as Rect;
  const others = (look.avoid ?? []).filter(box => ![a, b].some(own => own.x === box.x && own.y === box.y));
  if (look.over) {
    const path = overPath(a, b, outward, look.over.past, mode, others), { samples } = path;
    const off: Side = outward > 0 ? "bottom" : "top";
    Object.assign(route, { fromSide: look.over.past === null ? off : "right", toSide: off, fromT: 0.5, toT: 0.5 });
    return finishShape(route, path, samples[0], samples[samples.length - 1], 0);
  }
  const [axis, extent] = vertical ? (["y", "height"] as const) : (["x", "width"] as const);
  const ahead = b[axis] >= a[axis] + a[extent] ? 1 : a[axis] >= b[axis] + b[extent] ? -1 : 0;
  const side = (sign: number): Side => vertical ? sign > 0 ? "bottom" : "top" : sign > 0 ? "right" : "left";
  // Underlined topics are joined along their underline.
  const t = look.underline && !vertical ? 1 : 0.5;
  Object.assign(route, { fromSide: side(ahead || outward), toSide: side(-ahead || outward), fromT: t, toT: t });
  const start = port(route.from, route.fromSide, t), end = port(route.to, route.toSide, t);
  const path = ahead ? clearJoin(start, end, vertical, mode, others) : clearLoop(start, end, vertical, outward, mode, others);
  return finishShape(route, path, start, end, 0);
}

function cross(a: Point, b: Point): number {
  return a.x * b.y - a.y * b.x;
}

function isTerminal(route: ShapeGeometry, point: Point): boolean {
  const atStart = Math.hypot(point.x - route.x1, point.y - route.y1) < 1e-6;
  const atEnd = Math.hypot(point.x - route.x2, point.y - route.y2) < 1e-6;
  return atStart || atEnd;
}

function segmentsIntersect(a: Segment, b: Segment, routeA: ShapeGeometry, routeB: ShapeGeometry): boolean {
  const offset = delta(a.start, b.start);
  const product = cross(a.vector, b.vector);
  const eps = 1e-6;
  if (Math.abs(product) < eps) {
    if (Math.abs(cross(offset, a.vector)) >= eps) return false;
    const start = dot(offset, a.vector) / a.size;
    const end = dot(delta(a.start, b.end), a.vector) / a.size;
    return Math.min(a.size, Math.max(start, end)) - Math.max(0, Math.min(start, end)) > eps;
  }
  const ta = cross(offset, b.vector) / product;
  const tb = cross(offset, a.vector) / product;
  if (ta < -eps || ta > 1 + eps || tb < -eps || tb > 1 + eps) return false;
  const point = shift(a.start, a.vector, ta);
  return !(isTerminal(routeA, point) && isTerminal(routeB, point));
}

function overlap(a: Rect, b: Rect): boolean {
  return a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height;
}

function crosses(a: ShapeGeometry, b: ShapeGeometry): boolean {
  return overlap(a.metrics.bounds, b.metrics.bounds)
    && a.metrics.segments.some(first => b.metrics.segments.some(second => segmentsIntersect(first, second, a, b)));
}

function intersectsInterior(segment: Segment, rect: Rect): boolean {
  let start = 0;
  let end = 1;
  const inset = 0.01;
  for (const [axis, extent] of ([["x", "width"], ["y", "height"]] as Array<["x", "width"] | ["y", "height"]>)) {
    const low = rect[axis] + inset;
    const high = rect[axis] + rect[extent] - inset;
    if (low >= high) return false;
    const point = segment.start[axis];
    const distance = segment.vector[axis];
    if (Math.abs(distance) < inset) {
      if (point < low || point > high) return false;
    } else {
      const enter = (low - point) / distance;
      const exit = (high - point) / distance;
      start = Math.max(start, Math.min(enter, exit));
      end = Math.min(end, Math.max(enter, exit));
      if (start >= end) return false;
    }
  }
  return true;
}

/** Boxes bucketed on a coarse grid, to find the ones that may meet a given box. */
class BoxIndex<T> {
  declare size: number;
  declare cells: Map<string, Set<T>>;
  declare boxes: Map<T, Rect>;

  constructor(size: number = 400) {
    this.size = size;
    this.cells = new Map();
    this.boxes = new Map();
  }
  keys(box: Rect): string[] {
    const keys: string[] = [];
    const s = this.size;
    for (let i = Math.floor(box.x / s); i <= Math.floor((box.x + box.width) / s); i++)
      for (let j = Math.floor(box.y / s); j <= Math.floor((box.y + box.height) / s); j++) keys.push(i + "," + j);
    return keys;
  }
  insert(item: T, box: Rect): void {
    this.boxes.set(item, box);
    for (const key of this.keys(box)) {
      let cell = this.cells.get(key);
      if (!cell) this.cells.set(key, cell = new Set<T>());
      cell.add(item);
    }
  }
  remove(item: T): void {
    const box = this.boxes.get(item);
    if (!box) return;
    this.boxes.delete(item);
    for (const key of this.keys(box)) this.cells.get(key)?.delete(item);
  }
  /** Items whose boxes meet `box`, in insertion-independent but stable order. */
  query(box: Rect): T[] {
    const found: Set<T> = new Set();
    for (const key of this.keys(box)) for (const item of this.cells.get(key) || []) found.add(item);
    return [...found].filter(item => overlap(box, (this.boxes.get(item) as Rect)));
  }
}

function optimizeRoutes(routes: Route[], output: Map<string, ShapeGeometry>, zoom: number, nodes: CanvasNode[]): void {
  // Only edges and cards whose bounds meet a candidate's bounds can cross or block it, so each
  // edge is checked against those near it instead of against the whole board.
  const union = (boxes: Rect[]): Rect => {
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (const box of boxes) {
      left = Math.min(left, box.x);
      top = Math.min(top, box.y);
      right = Math.max(right, box.x + box.width);
      bottom = Math.max(bottom, box.y + box.height);
    }
    return { x: left, y: top, width: right - left, height: bottom - top };
  };
  const finite = (box: Rect): boolean => [box.x, box.y, box.width, box.height].every(Number.isFinite);
  const cards: BoxIndex<number> = new BoxIndex();
  nodes.forEach((node, order) => { if (node.type !== "group" && finite(node)) cards.insert(order, node); });
  const paths: BoxIndex<string> = new BoxIndex();
  for (const [id, geometry] of output) if (finite(geometry.metrics.bounds)) paths.insert(id, geometry.metrics.bounds);
  const unindexed: string[] = [...output].filter(([, geometry]) => !finite(geometry.metrics.bounds)).map(([id]) => id);
  for (const route of routes) {
    if (route.edge.folio?.autoRoute === false) continue;
    const current = (output.get(route.edge.id) as ShapeGeometry);
    // Conflicts are counted, so the order the near edges come in does not matter.
    const near = (box: Rect): ShapeGeometry[] => (finite(box) ? [...paths.query(box), ...unindexed] : [...output.keys()])
      .map(id => (output.get(id) as ShapeGeometry))
      .filter(geometry => geometry !== current && overlap(box, geometry.metrics.bounds));
    let others = near(current.metrics.bounds);
    const conflicts = (candidate: ShapeGeometry): number => others.filter(other => crosses(candidate, other)).length;
    let best = current;
    let bestConflicts = conflicts(best);
    if (!bestConflicts) continue;
    const length = current.metrics.distance;
    const broad = Math.max(48, length * 0.72);
    const lanes = route.edge.folio?.manualBend
      ? [route.lane]
      : [...new Set([route.lane, 0, -8, 8, -16, 16, -broad / 2, broad / 2, -broad, broad])];
    const clearBends = route.edge.folio?.bend != null && !route.edge.folio.manualBend ? [false, true] : [false];
    const eligibleSides = (route.pairs as SidePair[]).filter(pair =>
      (!faces(route.from, route.fromSide, route.to) || pair.fromSide === route.fromSide)
      && (!faces(route.to, route.toSide, route.from) || pair.toSide === route.toSide)
    );
    const candidates: ShapeGeometry[] = [];
    for (const pair of eligibleSides) {
      for (const lane of lanes) {
        const alternate = { ...route, fromSide: pair.fromSide, toSide: pair.toSide, lane };
        if (pair.fromSide !== route.fromSide) alternate.fromT = portFraction(route.from);
        if (pair.toSide !== route.toSide) alternate.toT = portFraction(route.to);
        alignPorts(alternate, zoom);
        for (const clearBend of clearBends) candidates.push(shape(alternate, { lane, clearBend }));
      }
    }
    const region = union([current, ...candidates].map(candidate => candidate.metrics.bounds));
    others = near(region);
    const blockers = (finite(region) ? cards.query(region).map(order => nodes[order]) : nodes).filter(node =>
      node.id !== route.from.nodeId && node.id !== route.to.nodeId && node.type !== "group" && overlap(node, region));
    // Counts the cards a candidate passes through, stopping once it is past `limit`.
    const obstructions = (candidate: ShapeGeometry, limit: number = Infinity): number => {
      let count = 0;
      for (const node of blockers) {
        if (!overlap(node, candidate.metrics.bounds)) continue;
        if (!candidate.metrics.segments.some(segment => intersectsInterior(segment, node))) continue;
        if (++count > limit) break;
      }
      return count;
    };
    const obstructionLimit = obstructions(current);
    for (const candidate of candidates) {
      if (obstructions(candidate, obstructionLimit) > obstructionLimit) continue;
      const count = conflicts(candidate);
      if (count < bestConflicts || (count === bestConflicts && candidate.metrics.distance < best.metrics.distance)) {
        best = candidate;
        bestConflicts = count;
      }
    }
    if (best !== current) {
      paths.remove(route.edge.id);
      output.set(route.edge.id, best);
      if (finite(best.metrics.bounds)) paths.insert(route.edge.id, best.metrics.bounds);
      else unindexed.push(route.edge.id);
    }
  }
}

function routeEdges(nodes: CanvasNode[], edges: CanvasEdge[], previousRoutes?: Map<string, PreviousRoute>, { zoom = 1, optimize = false, topicRect, branch }: RouteOptions = {}): Map<string, ShapeGeometry> {
  const byId: Map<string, CanvasNode> = new Map(nodes.map(node => [node.id, node]));
  const routes: Route[] = [];
  const output: Map<string, ShapeGeometry> = new Map();
  for (const edge of edges) {
    const from = endpoint(edge, "from", byId, topicRect);
    const to = endpoint(edge, "to", byId, topicRect);
    if (!from || !to) continue;
    const route: Route = { edge, from, to, fromT: portFraction(from), toT: portFraction(to), lane: 0 };
    const look = from.topicId && to.topicId && branch?.(edge);
    if (look) {
      output.set(edge.id, branchShape(route, look));
      continue;
    }
    route.pairs = sidePairs(route, previousRoutes?.get(edge.id), zoom);
    Object.assign(route, route.pairs[0]);
    if (sameAnchor(from, to) && route.fromSide === route.toSide) {
      if (from.mode === "float") route.fromT = 0.35;
      if (to.mode === "float") route.toT = 0.65;
    }
    routes.push(route);
  }
  distributePorts(routes);
  assignLanes(routes);
  for (const route of routes) {
    alignPorts(route, zoom);
    output.set(route.edge.id, shape(route));
  }
  if (optimize) optimizeRoutes(routes, output, zoom, Array.from(byId.values()).filter(isRect));
  return output;
}

export { nearestPort, routeEdges };
