import type { Point } from "../types/canvas.ts";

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
function loopPath(a: Point, b: Point, vertical: boolean, sign: number, mode?: string): BranchLine {
  const axis = vertical ? "y" : "x";
  const reach = (sign > 0 ? Math.max(a[axis], b[axis]) : Math.min(a[axis], b[axis])) + sign * 24;
  if (mode === "straight" || mode === "elbow" || mode === "rounded" || mode === "brace") {
    const corners = [a, { ...a, [axis]: reach }, { ...b, [axis]: reach }, b];
    return { d: "M " + corners.map(at).join(" L "), samples: corners };
  }
  const far = reach + sign * 16;
  const points = [a, { ...a, [axis]: far }, { ...b, [axis]: far }, b];
  return { d: `M ${at(a)} C ${points.slice(1).map(at).join(" ")}`, samples: bezier(points) };
}

export { joinPath, loopPath };
