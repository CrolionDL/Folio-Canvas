import type { Point, Rect } from "../types/canvas.ts";

/** A drawn line and points along it (for hit tests, labels and crossings). */
type BranchLine = { d: string; samples: Point[] };

const at = (p: Point) => `${p.x} ${p.y}`;
const bezier = (points: Point[]) => Array.from({ length: 13 }, (_, i) => {
  const t = i / 12;
  let row = points;
  while (row.length > 1) row = row.slice(1).map((p, k) => ({ x: row[k].x + (p.x - row[k].x) * t, y: row[k].y + (p.y - row[k].y) * t }));
  return row[0];
});

/** The line between two facing topics, in the line shape of their map. */
function joinPath(a: Point, b: Point, vertical: boolean, mode?: string): BranchLine {
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  const start = `M ${at(a)}`;
  if (mode === "straight") return { d: `${start} L ${at(b)}`, samples: [a, b] };
  const corners = vertical ? [a, { x: a.x, y: my }, { x: b.x, y: my }, b] : [a, { x: mx, y: a.y }, { x: mx, y: b.y }, b];
  if (mode === "elbow") return { d: vertical ? `${start} V ${my} H ${b.x} V ${b.y}` : `${start} H ${mx} V ${b.y} H ${b.x}`, samples: corners };
  if (mode === "arc") {
    const bend = vertical ? { x: a.x, y: b.y } : { x: b.x, y: a.y };
    return { d: `${start} Q ${at(bend)} ${at(b)}`, samples: bezier([a, bend, b]) };
  }
  if (mode === "rounded" || mode === "brace") {
    const r = Math.min(mode === "brace" ? 14 : 7, Math.abs(b.x - a.x) / 4, Math.abs(b.y - a.y) / 3);
    const rx = Math.sign(b.x - a.x) * r;
    const ry = Math.sign(b.y - a.y) * r;
    return {
      d: vertical
        ? `${start} V ${my - ry} Q ${a.x} ${my} ${a.x + rx} ${my} H ${b.x - rx} Q ${b.x} ${my} ${b.x} ${my + ry} V ${b.y}`
        : `${start} H ${mx - rx} Q ${mx} ${a.y} ${mx} ${a.y + ry} V ${b.y - ry} Q ${mx} ${b.y} ${mx + rx} ${b.y} H ${b.x}`,
      samples: corners,
    };
  }
  return { d: `${start} C ${at(corners[1])} ${at(corners[2])} ${at(b)}`, samples: bezier(corners) };
}

/** The line between two topics that lie side by side: out past both (`sign` is the way out) and back in. */
function loopPath(a: Point, b: Point, vertical: boolean, sign: number, mode?: string, further = 0): BranchLine {
  const axis = vertical ? "y" : "x";
  const reach = (sign > 0 ? Math.max(a[axis], b[axis]) : Math.min(a[axis], b[axis])) + sign * (24 + further);
  if (mode === "straight" || mode === "elbow" || mode === "rounded" || mode === "brace") {
    const corners = [a, { ...a, [axis]: reach }, { ...b, [axis]: reach }, b];
    return { d: "M " + corners.map(at).join(" L "), samples: corners };
  }
  const far = reach + sign * 16;
  const points = [a, { ...a, [axis]: far }, { ...b, [axis]: far }, b];
  return { d: `M ${at(a)} C ${points.slice(1).map(at).join(" ")}`, samples: bezier(points) };
}

/** Whether a line runs over one of the boxes (touching an edge does not count). */
function runsOver(samples: Point[], boxes: Rect[], room = -1): boolean {
  return boxes.some((box) => samples.slice(1).some((q, i) => {
    const p = samples[i];
    let from = 0, to = 1;
    for (const [axis, extent] of [["x", "width"], ["y", "height"]] as const) {
      const low = box[axis] - room, high = box[axis] + box[extent] + room, step = q[axis] - p[axis];
      if (!step) {
        if (p[axis] <= low || p[axis] >= high) return false;
        continue;
      }
      const t = [(low - p[axis]) / step, (high - p[axis]) / step];
      from = Math.max(from, Math.min(...t));
      to = Math.min(to, Math.max(...t));
    }
    return from < to;
  }));
}

/** `loopPath`, moved out until it is clear of the topics between the two. */
function clearLoop(a: Point, b: Point, vertical: boolean, sign: number, mode: string | undefined, boxes: Rect[]): BranchLine {
  const plain = loopPath(a, b, vertical, sign, mode);
  if (!runsOver(plain.samples, boxes)) return plain;
  for (let further = 12; further <= 600; further += 12) {
    const line = loopPath(a, b, vertical, sign, mode, further);
    if (!runsOver(line.samples, boxes, 8)) return line;
  }
  return plain;
}

/** A line through `points` with its corners rounded. */
function roundedLine(points: Point[], radius: number): string {
  return points.slice(1, -1).reduce((d, corner, i) => {
    const before = points[i], after = points[i + 2];
    const toward = (p: Point) => {
      const length = Math.hypot(p.x - corner.x, p.y - corner.y) || 1, r = Math.min(radius, length / 2);
      return { x: corner.x + (p.x - corner.x) / length * r, y: corner.y + (p.y - corner.y) / length * r };
    };
    return `${d} L ${at(toward(before))} Q ${at(corner)} ${at(toward(after))}`;
  }, `M ${at(points[0])}`) + ` L ${at(points[points.length - 1])}`;
}

/** A line along `corners`, as square or round as the map's own. */
function cornered(corners: Point[], mode: string | undefined): BranchLine {
  const radius = mode === "straight" || mode === "elbow" ? 0 : mode === "rounded" ? 7 : 16;
  return { d: radius ? roundedLine(corners, radius) : "M " + corners.map(at).join(" L "), samples: corners };
}

/**
 * From a topic beside a timeline to one at its end, without crossing the axis: past everything on its side
 * (`sign` is the way off the axis) and back in from there. A topic with a branch of its own (reaching `past`
 * beyond it) is left beside that.
 */
function overPath(a: Rect, b: Rect, sign: number, past: number | null, mode: string | undefined, boxes: Rect[]): BranchLine {
  const edge = (box: Rect) => (sign > 0 ? box.y + box.height : box.y);
  const end = { x: b.x + b.width / 2, y: edge(b) };
  const start = past === null ? { x: a.x + a.width / 2, y: edge(a) } : { x: a.x + a.width, y: a.y + a.height / 2 };
  const beside = start.x + (past ?? 0) + 6;
  const line = (x: number) => {
    const under = [a, b, ...boxes].filter((box) => box.x < end.x && box.x + box.width > x - 1).map(edge);
    const lane = (sign > 0 ? Math.max(...under) : Math.min(...under)) + sign * 14;
    const corners = [start, { x, y: start.y }, { x, y: lane }, { x: end.x, y: lane }, end];
    return past === null && x === start.x ? corners.slice(1) : corners;
  };
  const ways = [past === null ? start.x : beside, ...boxes.map((box) => box.x + box.width + 6).filter((x) => x > beside && x < end.x).sort((p, q) => p - q)];
  const x = ways.find((way) => !runsOver(line(way), boxes)) ?? ways[0];
  return cornered(line(x), mode);
}

/**
 * `joinPath`, led around the topics it would run over: out of the first, along the nearest free lane beside
 * them, and into the second at the same point as ever. Without a free lane it stays as it was.
 */
function clearJoin(a: Point, b: Point, vertical: boolean, mode: string | undefined, boxes: Rect[]): BranchLine {
  const plain = joinPath(a, b, vertical, mode);
  if (!runsOver(plain.samples, boxes)) return plain;
  const [along, length, across, breadth] = vertical ? (["y", "height", "x", "width"] as const) : (["x", "width", "y", "height"] as const);
  const sign = Math.sign(b[along] - a[along]) || 1;
  const point = (p: number, q: number) => (vertical ? { x: q, y: p } : { x: p, y: q });
  // Where the line turns: close to the topic, or past the wider ones in its column.
  const turns = (end: Point, way: number) => {
    const near = end[along] + way * 24;
    const beside = boxes.filter((box) => box[along] < Math.max(end[along], near) && box[along] + box[length] > Math.min(end[along], near));
    const past = beside.map((box) => (way > 0 ? box[along] + box[length] : box[along]) + way * 12);
    return past.length ? [near, way > 0 ? Math.max(...past) : Math.min(...past)] : [near];
  };
  // With room to spare, or midway through the narrow gap between two topics. Of equal ways the one that turns early.
  const lanes = boxes.flatMap((box) => [14, 6].flatMap((off) => [box[across] - off, box[across] + box[breadth] + off].map((lane) => ({
    lane, room: off === 14 ? 5 : 4, cost: Math.abs(lane - a[across]) * 1.01 + Math.abs(lane - b[across]) + (off === 14 ? 0 : 20),
  })))).sort((p, q) => p.cost - q.cost);
  for (const { lane, room } of lanes) for (const first of turns(a, sign)) for (const last of turns(b, -sign)) {
    if ((last - first) * sign <= 0) continue;
    const corners = [a, point(first, a[across]), point(first, lane), point(last, lane), point(last, b[across]), b];
    if (!runsOver(corners, boxes, room)) return cornered(corners, mode);
  }
  return plain;
}

export { clearJoin, clearLoop, overPath };
