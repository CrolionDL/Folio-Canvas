import { t } from "../i18n/index.ts";
import type { PenStroke, Point, CanvasNode, DrawingStroke, DrawingPoint, RenderedStroke } from "../types/canvas.ts";

type StoredDrawing = CanvasNode & {folio: {strokes: DrawingStroke[]}};

const NS = "http://www.w3.org/2000/svg";
const rounded = (value: number) => Math.round(value * 100) / 100;
const ink = (color: string | undefined) => typeof color === "string" && /^(?:#[0-9a-f]{3,8}|[a-z]{3,24})$/i.test(color) ? color : "currentColor";

/** A stroke as Folio stores it: `p` is x, y, pressure triples and `s` the pen width. */
function isStroke(stroke: DrawingStroke): stroke is DrawingStroke {
  return Array.isArray(stroke?.p) && Number.isFinite(stroke.s);
}

function drawingStrokes(node: Pick<CanvasNode, "folio">): RenderedStroke[] {
  if (!Array.isArray(node.folio?.strokes)) return [];
  return node.folio.strokes.flatMap((stroke, index) => {
    if (!isStroke(stroke)) return [];
    const points = [];
    for (let i = 0; i + 1 < stroke.p.length; i += 3) {
      const [x, y, p] = stroke.p.slice(i, i + 3);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return [];
      points.push({ x, y, pressure: Number.isFinite(p) ? p : 0 });
    }
    const width = stroke.s;
    return points.length && width > 0 ? [{ index, points, width, color: ink(stroke.c), highlight: !!stroke.h }] : [];
  });
}

function strokePath(points: DrawingPoint[]): string {
  const at = (p: Point) => `${rounded(p.x)} ${rounded(p.y)}`;
  const first = points[0];
  if (!first) return "";
  if (points.length === 1) return `M ${at(first)} l 0.01 0`;
  let path = `M ${at(first)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i];
    const next = points[i + 1];
    path += ` Q ${at(p)} ${at({ x: (p.x + next.x) / 2, y: (p.y + next.y) / 2 })}`;
  }
  return path + ` L ${at((points.at(-1) as DrawingPoint))}`;
}

/*
 * Pen strokes are drawn as filled outlines whose width follows the pen: a stylus' pressure, or
 * for a mouse or trackpad (no pressure) the speed, thinner when fast like ink. Points are
 * smoothed first so a shaky hand still gives an even line. A highlighter keeps an even width.
 */
const STREAMLINE = 0.42;

function smoothed(points: DrawingPoint[]): DrawingPoint[] {
  if (points.length < 3) return points.map((p) => ({ ...p }));
  const out = [{ ...points[0] }];
  for (let i = 1; i < points.length - 1; i++) {
    const prev = out[i - 1], p = points[i];
    out.push({
      x: prev.x + (p.x - prev.x) * (1 - STREAMLINE),
      y: prev.y + (p.y - prev.y) * (1 - STREAMLINE),
      pressure: p.pressure,
    });
  }
  out.push({ ...(points.at(-1) as DrawingPoint) });
  return out;
}

/** The radius at each point (board units). */
function radii(points: DrawingPoint[], width: number): number[] {
  const real = points.some((p) => p.pressure > 0);
  const out: number[] = [];
  let pressure = 0.5;
  let walked = 0;
  const total = points.reduce((sum, p, i) => sum + (i ? Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y) : 0), 0);
  for (let i = 0; i < points.length; i++) {
    const step = i ? Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y) : 0;
    walked += step;
    let size;
    if (real) {
      pressure += ((points[i].pressure || pressure) - pressure) * 0.6;
      size = width * (0.4 + 1.2 * pressure);
    } else {
      // Fast moves thin the line a little; slow ones keep it full.
      const speed = Math.min(1, step / Math.max(2, width * 2.2));
      pressure += (1 - speed - pressure) * 0.35;
      size = width * (0.72 + 0.4 * pressure);
    }
    // Soft ends: the first and last stretch of the line narrow a little.
    const reach = Math.max(width * 1.6, 3);
    const end = Math.min(1, Math.min(walked, total - walked) / reach);
    out.push(Math.max(0.35, (size / 2) * (0.62 + 0.38 * end)));
  }
  return out;
}

/** The outline of a pen stroke as an SVG path to fill. */
function penOutline(points: DrawingPoint[], width: number): string {
  const at = (x: number, y: number) => `${rounded(x)} ${rounded(y)}`;
  const clean = points.filter((p, i) => !i || Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y) > 0.05);
  if (!clean.length) return "";
  const line = smoothed(clean);
  const r = radii(line, width);
  if (line.length === 1) {
    const [p] = line, d = Math.max(r[0], width / 2);
    return `M ${at(p.x - d, p.y)} a ${rounded(d)} ${rounded(d)} 0 1 0 ${rounded(d * 2)} 0 a ${rounded(d)} ${rounded(d)} 0 1 0 ${rounded(-d * 2)} 0 Z`;
  }
  const left: Point[] = [], right = [];
  for (let i = 0; i < line.length; i++) {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)];
    let dx = b.x - a.x, dy = b.y - a.y;
    const length = Math.hypot(dx, dy) || 1;
    dx /= length;
    dy /= length;
    left.push({ x: line[i].x - dy * r[i], y: line[i].y + dx * r[i] });
    right.push({ x: line[i].x + dy * r[i], y: line[i].y - dx * r[i] });
  }
  const curve = (list: Point[]) => {
    let d = "";
    for (let i = 1; i < list.length - 1; i++) {
      const p = list[i], q = list[i + 1];
      d += ` Q ${at(p.x, p.y)} ${at((p.x + q.x) / 2, (p.y + q.y) / 2)}`;
    }
    return d + ` L ${at((list.at(-1) as Point).x, (list.at(-1) as Point).y)}`;
  };
  // Round caps: a half circle (two quarter curves) out past each end.
  const cap = (from: Point, to: Point, center: Point, radius: number, ux: number, uy: number) => {
    const tip = { x: center.x + ux * radius, y: center.y + uy * radius };
    return ` Q ${at(from.x + ux * radius, from.y + uy * radius)} ${at(tip.x, tip.y)} Q ${at(to.x + ux * radius, to.y + uy * radius)} ${at(to.x, to.y)}`;
  };
  const direction = (a: Point, b: Point) => {
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return [(b.x - a.x) / length, (b.y - a.y) / length];
  };
  const [ex, ey] = direction((line.at(-2) as DrawingPoint), (line.at(-1) as DrawingPoint));
  const [sx, sy] = direction(line[1], line[0]);
  const back = [...right].reverse();
  return `M ${at(left[0].x, left[0].y)}${curve(left)}${cap((left.at(-1) as Point), (right.at(-1) as Point), (line.at(-1) as DrawingPoint), (r.at(-1) as number), ex, ey)}`
    + `${curve(back)}${cap(right[0], left[0], line[0], r[0], sx, sy)} Z`;
}

function strokeAttrs(stroke: PenStroke): Record<string, string | number> {
  if (!stroke.highlight) {
    return {
      d: penOutline(stroke.points, stroke.width), fill: ink(stroke.color), stroke: "none",
      "stroke-width": 0, "stroke-opacity": 1, "stroke-linecap": "round", "stroke-linejoin": "round",
    };
  }
  return {
    d: strokePath(stroke.points), stroke: ink(stroke.color), "stroke-width": stroke.width,
    "stroke-opacity": 0.42, "stroke-linecap": "round",
    "stroke-linejoin": "round", fill: "none",
  };
}

function setStroke(path: SVGElement, stroke: PenStroke) {
  for (const [name, value] of Object.entries(strokeAttrs(stroke))) path.setAttribute(name, String(value));
}

function drawingText(strokes: DrawingStroke[], width: number, height: number): string {
  const paths = drawingStrokes({ folio: { strokes } }).map(stroke => {
    const attrs = Object.entries(strokeAttrs(stroke)).map(([name, value]) => `${name}="${value}"`).join(" ");
    return `<path ${attrs}/>`;
  });
  return `<svg xmlns="${NS}" viewBox="0 0 ${width} ${height}" width="100%">${paths.join("")}</svg>`;
}

function newDrawing(stroke: PenStroke): import("../types/canvas.ts").DrawingCard {
  const pad = stroke.width / 2 + 2;
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const p of stroke.points) {
    left = Math.min(left, p.x - pad);
    top = Math.min(top, p.y - pad);
    right = Math.max(right, p.x + pad);
    bottom = Math.max(bottom, p.y + pad);
  }
  const x = Math.floor(left), y = Math.floor(top);
  const width = Math.ceil(right) - x, height = Math.ceil(bottom) - y;
  const strokes = [{
    c: ink(stroke.color), s: stroke.width, ...(stroke.highlight ? { h: true } : {}),
    p: stroke.points.flatMap(p => [rounded(p.x - x), rounded(p.y - y), p.pressure]),
  }];
  return {
    type: "text", x, y, width, height,
    text: drawingText(strokes, width, height),
    folio: { kind: "drawing", strokes, vw: width, vh: height },
  };
}

/** Whether a board point is within `distance` of a drawing card's box. */
function nearDrawing(node: CanvasNode, point: Point, distance: number): boolean {
  return point.x >= node.x - distance && point.x <= node.x + node.width + distance &&
    point.y >= node.y - distance && point.y <= node.y + node.height + distance;
}

function shiftStroke(stroke: DrawingStroke, dx: number, dy: number): DrawingStroke {
  if (!dx && !dy) return stroke;
  return { ...stroke, p: stroke.p.map((value, i) => i % 3 === 0 ? rounded(value + dx) : i % 3 === 1 ? rounded(value + dy) : value) };
}

/**
 * The fields of a drawing card after one more stroke (board coordinates). The card grows to
 * hold it and earlier strokes keep their place on the board. A card that was resized (its
 * drawing scaled) does not take more strokes: returns null.
 */
function appendStroke(node: CanvasNode, stroke: PenStroke, { scaled = false }: { scaled?: boolean } = {}) {
  const vw = Number(node.folio?.vw) || node.width;
  const vh = Number(node.folio?.vh) || node.height;
  if (!Array.isArray(node.folio?.strokes)) return null;
  if (Math.abs(node.width - vw) > 0.5 || Math.abs(node.height - vh) > 0.5) {
    return scaled ? appendScaled((node as StoredDrawing), stroke, vw, vh) : null;
  }
  const fresh = newDrawing(stroke);
  const x = Math.min(node.x, fresh.x), y = Math.min(node.y, fresh.y);
  const width = Math.max(node.x + node.width, fresh.x + fresh.width) - x;
  const height = Math.max(node.y + node.height, fresh.y + fresh.height) - y;
  const strokes = [
    ...node.folio.strokes.map(item => isStroke(item) ? shiftStroke(item, node.x - x, node.y - y) : item),
    shiftStroke(fresh.folio.strokes[0], fresh.x - x, fresh.y - y),
  ];
  return {
    x, y, width, height,
    text: drawingText(strokes, width, height),
    folio: { ...node.folio, strokes, vw: width, vh: height },
  };
}

/**
 * One more stroke on a drawing that was resized ("Continue drawing" on a scaled sketch): the stroke goes into
 * the drawing's own units, so the earlier ink keeps its scale and place.
 */
function appendScaled(node: StoredDrawing, stroke: PenStroke, vw: number, vh: number) {
  const sx = node.width / vw, sy = node.height / vh;
  if (!(sx > 0 && sy > 0)) return null;
  const local = {
    ...stroke,
    width: stroke.width / ((sx + sy) / 2),
    points: stroke.points.map((p) => ({ ...p, x: (p.x - node.x) / sx, y: (p.y - node.y) / sy })),
  };
  const fresh = newDrawing(local);
  const left = Math.min(0, fresh.x), top = Math.min(0, fresh.y);
  const width = Math.max(vw, fresh.x + fresh.width) - left, height = Math.max(vh, fresh.y + fresh.height) - top;
  const strokes = [
    ...node.folio.strokes.map((item) => Array.isArray(item?.p) ? shiftStroke(item, -left, -top) : item),
    shiftStroke(fresh.folio.strokes[0], fresh.x - left, fresh.y - top),
  ];
  return {
    x: rounded(node.x + left * sx), y: rounded(node.y + top * sy),
    width: rounded(width * sx), height: rounded(height * sy),
    text: drawingText(strokes, width, height),
    folio: { ...node.folio, strokes, vw: width, vh: height },
  };
}

function renderDrawing(body: HTMLElement, node: CanvasNode) {
  const doc = body.ownerDocument;
  const drawing = doc.createElementNS(NS, "svg");
  const width = Number(node.folio?.vw) || node.width;
  const height = Number(node.folio?.vh) || node.height;
  drawing.setAttribute("viewBox", `0 0 ${width} ${height}`);
  drawing.setAttribute("preserveAspectRatio", "none");
  drawing.setAttribute("aria-label", t("widget.penStrokes"));
  for (const stroke of drawingStrokes(node)) {
    const path = doc.createElementNS(NS, "path");
    setStroke(path, stroke);
    drawing.append(path);
  }
  body.append(drawing);
}

function strokesAt(node: CanvasNode, point: Point, tolerance: number): number[] {
  if (!(node.width > 0 && node.height > 0) ||
      point.x < node.x - tolerance || point.x > node.x + node.width + tolerance ||
      point.y < node.y - tolerance || point.y > node.y + node.height + tolerance) return [];
  const sx = node.width / (Number(node.folio?.vw) || node.width);
  const sy = node.height / (Number(node.folio?.vh) || node.height);
  return drawingStrokes(node).filter(stroke => {
    const radius = tolerance + stroke.width * Math.min(sx, sy) / 2;
    return stroke.points.some((p, index) => {
      const q = stroke.points[index + 1] || p;
      const px = node.x + p.x * sx, py = node.y + p.y * sy;
      const dx = (q.x - p.x) * sx, dy = (q.y - p.y) * sy;
      const t = Math.max(0, Math.min(1, ((point.x - px) * dx + (point.y - py) * dy) / (dx * dx + dy * dy || 1)));
      return Math.hypot(point.x - (px + t * dx), point.y - (py + t * dy)) <= radius;
    });
  }).map(stroke => stroke.index);
}

export { penOutline, appendStroke, drawingStrokes, drawingText, nearDrawing, newDrawing, renderDrawing, setStroke, strokesAt };
