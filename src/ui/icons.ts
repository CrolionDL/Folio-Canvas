import { draw } from "./elements.ts";

// ── toolbar icons ──────────────────────────────────────────
// One drawn set for the toolbars, menus and settings: a 24-unit grid, 1.5 strokes with round ends,
// and cards drawn as small cards, like the samples of the settings page.

const CARD = { x: 3.5, y: 4.5, width: 17, height: 15, rx: 3 };
// A soft fill marks what sets each kind apart (a header row, a folded corner, a lead topic…).
const TINT = { fill: "currentColor", "fill-opacity": 0.22, stroke: "none" };
// Full-height marks share a 17-unit box centred on (12,12).
/** The shared calendar header: a rounded frame with a tinted header band. */
function calendarFrame(s: SVGElement) {
  draw(s, "rect", { x: 3.5, y: 5.5, width: 17, height: 15, rx: 2.8 });
  draw(s, "path", { d: "M3.5 8.3 A2.8 2.8 0 0 1 6.3 5.5 H17.7 A2.8 2.8 0 0 1 20.5 8.3 V10 H3.5 Z", ...TINT });
  draw(s, "path", { d: "M3.5 10 H20.5 M8 3.5 V7 M16 3.5 V7" });
}
/** An open or closed padlock. */
function padlock(s: SVGElement, open: boolean) {
  draw(s, "path", { d: "M7.5 10.5 V8 A4.5 4.5 0 0 1 16.5 8" + (open ? "" : " V10.5") });
  draw(s, "rect", { x: 4.5, y: 10.5, width: 15, height: 10, rx: 2.6, fill: "currentColor", "fill-opacity": .12 });
  draw(s, "path", { d: "M12 14.5 V16.5" });
}
/** Draws one toolbar icon into a fresh 24-unit svg. */
type IconFn = (s: SVGElement) => void;

const icons: Record<string, IconFn> = {
  "fc-text": (s) => {
    draw(s, "rect", { ...CARD, "stroke-dasharray": "1.6 2.4", opacity: 0.45, "stroke-width": 1.2 });
    draw(s, "path", { d: "M8 9 H16 M12 9 V16", "stroke-width": 1.9 });
  },
  "fc-note": (s) => {
    draw(s, "rect", CARD);
    draw(s, "path", { d: "M7.5 9 H16.5", "stroke-width": 2.2 });
    draw(s, "path", { d: "M7.5 12.8 H16.5 M7.5 16 H13" });
  },
  "fc-sticky": (s) => {
    draw(s, "path", { d: "M4.5 6.5 H19.5 V15 L14.5 20 H4.5 Z", fill: "currentColor", "fill-opacity": 0.16 });
    draw(s, "path", { d: "M19.5 15 H14.5 V20" });
    draw(s, "path", { d: "M8 12 H14 M8 15 H11.5" });
    draw(s, "circle", { cx: 12, cy: 4.6, r: 2.3, fill: "currentColor", stroke: "none" });
    draw(s, "path", { d: "M12 6.9 V9.3", "stroke-width": 1.6 });
  },
  "fc-callout": (s) => {
    draw(s, "rect", { x: 3.5, y: 5, width: 17, height: 14, rx: 3 });
    draw(s, "path", { d: "M3.5 8 A3 3 0 0 1 6.5 5 H8 V19 H6.5 A3 3 0 0 1 3.5 16 Z", fill: "currentColor", "fill-opacity": 0.55, stroke: "none" });
    draw(s, "path", { d: "M11.5 10 H17 M11.5 14 H15.5" });
  },
  "fc-checklist": (s) => {
    draw(s, "rect", { x: 4, y: 5, width: 6, height: 6, rx: 1.6, fill: "currentColor", "fill-opacity": 0.2 });
    draw(s, "path", { d: "M5.6 8 L6.9 9.3 L9.1 6.8" });
    draw(s, "rect", { x: 4, y: 13.5, width: 6, height: 6, rx: 1.6 });
    draw(s, "path", { d: "M13 8 H20 M13 16.5 H18" });
  },
  "fc-table": (s) => {
    draw(s, "rect", { x: 3.5, y: 4.5, width: 17, height: 15, rx: 2.5 });
    draw(s, "path", { d: "M3.5 7 A2.5 2.5 0 0 1 6 4.5 H18 A2.5 2.5 0 0 1 20.5 7 V9 H3.5 Z", ...TINT });
    draw(s, "path", { d: "M3.5 9 H20.5 M3.5 14.2 H20.5 M9.5 9 V19.5 M15 9 V19.5" });
  },
  "fc-mindmap": (s) => {
    draw(s, "rect", { x: 2.5, y: 9.5, width: 7, height: 5, rx: 2.5, fill: "currentColor", "fill-opacity": 0.22 });
    draw(s, "path", { d: "M9.5 12 C11.5 12 11.5 6 14 6 M9.5 12 H14 M9.5 12 C11.5 12 11.5 18 14 18" });
    draw(s, "path", { d: "M14.5 6 H20.5 M14.5 12 H19.5 M14.5 18 H20.5", "stroke-width": 2 });
  },
  "fc-kanban": (s) => {
    draw(s, "rect", CARD);
    draw(s, "path", { d: "M7.5 8.5v7 M12 8.5v4.5 M16.5 8.5v2.5", "stroke-width": 2.4 });
  },
  "fc-calendar": (s) => {
    calendarFrame(s);
    draw(s, "circle", { cx: 8.5, cy: 14, r: 0.9, fill: "currentColor", stroke: "none" });
    draw(s, "circle", { cx: 12, cy: 14, r: 0.9, fill: "currentColor", stroke: "none" });
    draw(s, "rect", { x: 14.3, y: 12.6, width: 3, height: 2.8, rx: 0.8, fill: "currentColor", stroke: "none" });
  },
  "fc-column": (s) => {
    draw(s, "rect", { x: 4, y: 3.5, width: 16, height: 17, rx: 2.8 });
    draw(s, "path", { d: "M4 6.3 A2.8 2.8 0 0 1 6.8 3.5 H17.2 A2.8 2.8 0 0 1 20 6.3 V8 H4 Z", ...TINT });
    draw(s, "path", { d: "M4 8 H20" });
    draw(s, "rect", { x: 7, y: 10.4, width: 10, height: 3, rx: 1.1, fill: "currentColor", "fill-opacity": 0.45, stroke: "none" });
    draw(s, "rect", { x: 7, y: 15.2, width: 10, height: 3, rx: 1.1, fill: "currentColor", "fill-opacity": 0.45, stroke: "none" });
  },
  "fc-swatch": (s) => {
    draw(s, "rect", { x: 3.6, y: 5.2, width: 10.5, height: 15, rx: 2, transform: "rotate(-14 8.85 12.7)", opacity: 0.45 });
    draw(s, "rect", { x: 10, y: 3.5, width: 10.5, height: 15.5, rx: 2 });
    draw(s, "path", { d: "M10 5.5 A2 2 0 0 1 12 3.5 H18.5 A2 2 0 0 1 20.5 5.5 V13 H10 Z", fill: "currentColor", "fill-opacity": 0.8, stroke: "none" });
    draw(s, "path", { d: "M12.5 16 H17.5" });
  },
  "fc-file": (s) => {
    draw(s, "path", { d: "M6.5 3.5 H13.8 L18 7.7 V20.5 H6.5 Z" });
    draw(s, "path", { d: "M13.8 3.5 V7.7 H18" });
    draw(s, "path", { d: "M13.8 3.5 L18 7.7 H13.8 Z", ...TINT });
    draw(s, "path", { d: "M9.2 12 H15.3 M9.2 15.4 H13.6" });
  },
  "fc-attachment": (s) => {
    draw(s, "path", { d: "M20.2 11.3 L11.8 19.7 A5.4 5.4 0 0 1 4.2 12.1 L12.2 4.1 A3.6 3.6 0 0 1 17.3 9.2 L9.4 17.1 A1.8 1.8 0 0 1 6.8 14.5 L14.2 7.2" });
  },
  "fc-link": (s) => {
    draw(s, "rect", CARD);
    draw(s, "path", { d: "M3.5 7.5 A3 3 0 0 1 6.5 4.5 H17.5 A3 3 0 0 1 20.5 7.5 V9 H3.5 Z", ...TINT });
    draw(s, "path", { d: "M3.5 9 H20.5" });
    draw(s, "path", { d: "M10.3 14.6 L13.7 13.4 M9.6 12.6 a1.9 1.9 0 0 1 2.6 -0.9 M14.4 15.4 a1.9 1.9 0 0 1 -2.6 0.9" });
  },
  "fc-pen": (s) => {
    draw(s, "path", { d: "M14.5 4.5 L19.5 9.5 L10.3 18.7 L4.7 19.7 L5.6 14 Z", fill: "currentColor", "fill-opacity": 0.14 });
    draw(s, "path", { d: "M12.5 6.5 L17.5 11.5" });
    draw(s, "path", { d: "M3.5 21 C5.5 19.5 7.5 20.5 9 19.4" });
  },
  "fc-group": (s) => {
    draw(s, "rect", { x: 2.8, y: 3.8, width: 18.4, height: 16.4, rx: 3.5, "stroke-dasharray": "2.6 2.4" });
    draw(s, "rect", { x: 6, y: 7.5, width: 5, height: 5, rx: 1.3, fill: "currentColor", "fill-opacity": 0.3 });
    draw(s, "rect", { x: 13, y: 11.5, width: 5, height: 5, rx: 1.3 });
  },
  "fc-connect": (s) => {
    draw(s, "rect", { x: 2.5, y: 3.5, width: 7, height: 6, rx: 1.6, fill: "currentColor", "fill-opacity": 0.22 });
    draw(s, "rect", { x: 14.5, y: 14.5, width: 7, height: 6, rx: 1.6 });
    draw(s, "path", { d: "M9.5 6.5 C14.5 6.5 18 8 18 13.7" });
    draw(s, "path", { d: "M15.8 11.6 L18 14 L20.2 11.6" });
  },
  "fc-minimap": (s) => {
    draw(s, "rect", { x: 3, y: 4.5, width: 18, height: 15, rx: 3 });
    draw(s, "rect", { x: 11.5, y: 8.5, width: 6.5, height: 5, rx: 1, fill: "currentColor", "fill-opacity": 0.22 });
    draw(s, "path", { d: "M6.2 9 H9 M6.2 12 H8 M6.2 15.5 H11", opacity: 0.6 });
  },
  "fc-fit": (s) => {
    draw(s, "path", { d: "M3.8 8.6 V4.8 H7.6 M16.4 4.8 H20.2 V8.6 M20.2 15.4 V19.2 H16.4 M7.6 19.2 H3.8 V15.4" });
    draw(s, "rect", { x: 8, y: 9, width: 8, height: 6, rx: 1.4, fill: "currentColor", "fill-opacity": 0.22 });
  },
  "fc-fit-content": (s) => {
    draw(s, "rect", { x: 4, y: 4, width: 16, height: 16, rx: 3, opacity: 0.5, "stroke-dasharray": "2 2.2", "stroke-width": 1.2 });
    draw(s, "rect", { x: 8, y: 8.5, width: 8, height: 7, rx: 1.4, fill: "currentColor", "fill-opacity": 0.22 });
    draw(s, "path", { d: "M12 1.8 V6 M10.4 4.4 L12 6 L13.6 4.4 M12 22.2 V18 M10.4 19.6 L12 18 L13.6 19.6" });
  },
  "fc-search": (s) => {
    draw(s, "circle", { cx: 10.5, cy: 10.5, r: 5.6 });
    draw(s, "path", { d: "M14.6 14.6 L19.6 19.6", "stroke-width": 1.9 });
  },
  "fc-grid": (s) => {
    for (const x of [6, 12, 18]) for (const y of [6, 12, 18])
      draw(s, "circle", { cx: x, cy: y, r: x === 12 && y === 12 ? 2.2 : 1.75, fill: "currentColor", stroke: "none" });
  },
  // Header actions: the same frame, one split down the middle, one holding two linked cards.
  "fc-split": (s) => {
    draw(s, "rect", { x: 3.5, y: 4.5, width: 17, height: 15, rx: 3 });
    draw(s, "path", { d: "M12.75 5.25 H17.5 A2.25 2.25 0 0 1 19.75 7.5 V16.5 A2.25 2.25 0 0 1 17.5 18.75 H12.75 Z", fill: "currentColor", "fill-opacity": 0.14, stroke: "none" });
    draw(s, "path", { d: "M12 4.5 V19.5" });
  },
  "fc-more": (s) => {
    for (const x of [6, 12, 18]) draw(s, "circle", { cx: x, cy: 12, r: 1.5, fill: "currentColor", stroke: "none" });
  },
};
// The same hand for the card toolbars and menus, under the names the code already asks for.
const T = TINT;
Object.assign(icons, ({
  "fc-style-font": (s) => {
    draw(s, "path", { d: "M5 7 V3.5 H19 V7 M12 3.5 V16 M9 16 H15" });
    draw(s, "path", { d: "M4.5 20.5 H19.5", stroke: "var(--fc-tool-paint, currentColor)", "stroke-width": 2 });
  },
  "fc-style-edge": (s) => {
    draw(s, "rect", { x: 3.5, y: 3.5, width: 17, height: 17, rx: 3.5,
      stroke: "color-mix(in srgb, var(--fc-tool-paint, currentColor) 75%, currentColor)" });
  },
  type: (s) => {
    draw(s, "path", { d: "M5 7 V5 H15 V7 M10 5 V18 M8 18 H12" });
    draw(s, "path", { d: "M14.5 12.5 H20 M17.25 12.5 V19", "stroke-width": 1.3, opacity: 0.7 });
  },
  // Card color: a painter's palette, its wells in different strengths.
  paintbrush: (s) => {
    draw(s, "path", { d: "M12 3.5 A8.5 8.5 0 1 0 12 20.5 C13.6 20.5 14 19.3 13.4 18.2 C12.7 16.9 13.6 15.5 15.1 15.5 H17 A3.5 3.5 0 0 0 20.5 12 C20.5 7.3 16.7 3.5 12 3.5 Z",
      fill: "var(--fc-tool-paint, none)", "fill-opacity": .75 });
    for (const [cx, cy, opacity] of [[7.6, 12.2, 1], [8.6, 8.2, 0.7], [12.4, 6.6, 0.45], [16.1, 8.6, 0.25]])
      draw(s, "circle", { cx, cy, r: 1.5, fill: "currentColor", "fill-opacity": opacity, stroke: "none" });
  },
  "square-dashed": (s) => {
    draw(s, "rect", { x: 4, y: 4, width: 16, height: 16, rx: 3.2, "stroke-dasharray": "3 2.4" });
    draw(s, "rect", { x: 8, y: 8, width: 8, height: 8, rx: 1.6, ...T });
  },
  layers: (s) => {
    draw(s, "path", { d: "M12 4 L20.5 8.5 L12 13 L3.5 8.5 Z", fill: "currentColor", "fill-opacity": 0.2 });
    draw(s, "path", { d: "M3.5 12.5 L12 17 L20.5 12.5" });
    draw(s, "path", { d: "M3.5 16 L12 20.5 L20.5 16", opacity: 0.55 });
  },
  copy: (s) => {
    draw(s, "rect", { x: 3.5, y: 3.5, width: 11, height: 11, rx: 2.4, opacity: 0.55 });
    draw(s, "rect", { x: 9.5, y: 9.5, width: 11, height: 11, rx: 2.4, fill: "currentColor", "fill-opacity": 0.16 });
  },
  "trash-2": (s) => {
    draw(s, "path", { d: "M4 6.5 H20 M9.5 6.5 V4.5 H14.5 V6.5" });
    draw(s, "path", { d: "M6 6.5 L7 19 A1.6 1.6 0 0 0 8.6 20.5 H15.4 A1.6 1.6 0 0 0 17 19 L18 6.5", fill: "currentColor", "fill-opacity": 0.12 });
    draw(s, "path", { d: "M10.2 10.5 V16.5 M13.8 10.5 V16.5", "stroke-width": 1.3 });
  },
  "align-horizontal-justify-start": (s) => {
    draw(s, "path", { d: "M4 3.5 V20.5" });
    draw(s, "rect", { x: 7, y: 6, width: 12, height: 4.5, rx: 1.4, ...T });
    draw(s, "rect", { x: 7, y: 6, width: 12, height: 4.5, rx: 1.4 });
    draw(s, "rect", { x: 7, y: 13.5, width: 7.5, height: 4.5, rx: 1.4 });
  },
  "align-horizontal-distribute-center": (s) => {
    draw(s, "rect", { x: 3.5, y: 7, width: 4.5, height: 10, rx: 1.4, ...T });
    draw(s, "rect", { x: 3.5, y: 7, width: 4.5, height: 10, rx: 1.4 });
    draw(s, "rect", { x: 16, y: 5, width: 4.5, height: 14, rx: 1.4 });
    draw(s, "path", { d: "M12 3.5 V20.5", "stroke-dasharray": "2 2" });
  },
  "layout-grid": (s) => {
    for (const [x, y, t] of [[4, 4, 1], [13, 4, 0], [4, 13, 0], [13, 13, 0]]) {
      draw(s, "rect", { x, y, width: 7, height: 7, rx: 1.8, ...(t ? { fill: "currentColor", "fill-opacity": 0.22 } : {}) });
    }
  },
  scaling: (s) => {
    draw(s, "rect", { x: 3.5, y: 3.5, width: 17, height: 17, rx: 3, opacity: 0.5 });
    draw(s, "rect", { x: 3.5, y: 11, width: 9.5, height: 9.5, rx: 2, fill: "currentColor", "fill-opacity": 0.2 });
    draw(s, "path", { d: "M14 10 L19 5 M15 5 H19 V9" });
  },
  pencil: (s) => {
    draw(s, "path", { d: "M15 4.5 L19.5 9 L9 19.5 L4 20 L4.5 15 Z", fill: "currentColor", "fill-opacity": 0.14 });
    draw(s, "path", { d: "M12.8 6.7 L17.3 11.2" });
  },
  "pen-line": (s) => {
    draw(s, "path", { d: "M14.5 4.5 L18.5 8.5 L9.5 17.5 L5 18.5 L6 14 Z", fill: "currentColor", "fill-opacity": 0.14 });
    draw(s, "path", { d: "M12 20.5 H20", opacity: 0.6 });
  },
  spline: (s) => {
    draw(s, "circle", { cx: 5.5, cy: 18.5, r: 2, fill: "currentColor", "fill-opacity": 0.22 });
    draw(s, "circle", { cx: 18.5, cy: 5.5, r: 2, fill: "currentColor", "fill-opacity": 0.22 });
    draw(s, "path", { d: "M7 17 C11 17 8.5 7 17 7" });
  },
  "sliders-horizontal": (s) => {
    draw(s, "path", { d: "M4 7.5 H20 M4 16.5 H20", opacity: 0.55 });
    draw(s, "circle", { cx: 9, cy: 7.5, r: 2.3, fill: "var(--background-primary, #fff)" });
    draw(s, "circle", { cx: 15, cy: 16.5, r: 2.3, fill: "currentColor", "fill-opacity": 0.9, stroke: "currentColor" });
  },
  "git-branch": (s) => {
    draw(s, "rect", { x: 3, y: 9.5, width: 6, height: 5, rx: 2, fill: "currentColor", "fill-opacity": 0.22 });
    draw(s, "path", { d: "M9 12 C11.5 12 11.5 6.5 14.5 6.5 M9 12 C11.5 12 11.5 17.5 14.5 17.5" });
    draw(s, "rect", { x: 14.5, y: 4.5, width: 6, height: 4, rx: 1.5 });
    draw(s, "rect", { x: 14.5, y: 15.5, width: 6, height: 4, rx: 1.5 });
  },
  "git-merge": (s) => {
    draw(s, "rect", { x: 3, y: 4.5, width: 6, height: 4, rx: 1.5 });
    draw(s, "rect", { x: 3, y: 15.5, width: 6, height: 4, rx: 1.5 });
    draw(s, "path", { d: "M9 6.5 C12 6.5 12 12 15 12 M9 17.5 C12 17.5 12 12 15 12" });
    draw(s, "rect", { x: 15, y: 9.5, width: 6, height: 5, rx: 2, fill: "currentColor", "fill-opacity": 0.22 });
  },
  network: (s) => {
    draw(s, "rect", { x: 8.5, y: 3.5, width: 7, height: 5, rx: 2, fill: "currentColor", "fill-opacity": 0.22 });
    draw(s, "path", { d: "M12 8.5 V12 M6.5 15.5 V13.5 A1.5 1.5 0 0 1 8 12 H16 A1.5 1.5 0 0 1 17.5 13.5 V15.5" });
    draw(s, "rect", { x: 3.5, y: 15.5, width: 6, height: 4.5, rx: 1.5 });
    draw(s, "rect", { x: 14.5, y: 15.5, width: 6, height: 4.5, rx: 1.5 });
  },
  info: (s) => {
    draw(s, "circle", { cx: 12, cy: 12, r: 8.5, fill: "currentColor", "fill-opacity": 0.1 });
    draw(s, "path", { d: "M12 11 V16.5", "stroke-width": 1.8 });
    draw(s, "circle", { cx: 12, cy: 7.8, r: 1.1, fill: "currentColor", stroke: "none" });
  },
  image: (s) => {
    draw(s, "rect", { x: 3.5, y: 4.5, width: 17, height: 15, rx: 3 });
    draw(s, "path", { d: "M3.5 16 L8.5 11.5 L12.5 15 L15 12.5 L20.5 17.5 V16.5 A3 3 0 0 1 17.5 19.5 H6.5 A3 3 0 0 1 3.5 16.5 Z", fill: "currentColor", "fill-opacity": 0.22, stroke: "none" });
    draw(s, "path", { d: "M3.5 16 L8.5 11.5 L12.5 15 L15 12.5 L20.5 17.5" });
    draw(s, "circle", { cx: 15.5, cy: 8.8, r: 1.4, fill: "currentColor", stroke: "none" });
  },
  "external-link": (s) => {
    draw(s, "path", { d: "M11 4.5 H7 A2.5 2.5 0 0 0 4.5 7 V17 A2.5 2.5 0 0 0 7 19.5 H17 A2.5 2.5 0 0 0 19.5 17 V13" });
    draw(s, "path", { d: "M14 4.5 H19.5 V10 M19.5 4.5 L11.5 12.5" });
  },
  "calendar-check": (s) => {
    calendarFrame(s);
    draw(s, "path", { d: "M8.5 15 L11 17.5 L15.8 12.8" });
  },
  "calendar-range": (s) => {
    calendarFrame(s);
    draw(s, "rect", { x: 7, y: 14, width: 10, height: 2.5, rx: 1.25, fill: "currentColor", stroke: "none" });
  },
  "calendar-days": (s) => {
    calendarFrame(s);
    for (const cx of [8, 12, 16]) for (const cy of [13.5, 17])
      draw(s, "circle", { cx, cy, r: 1, fill: "currentColor", stroke: "none" });
  },
  lock: s => padlock(s, false),
  "lock-open": s => padlock(s, true),
  "square-pen": s => {
    draw(s, "path", { d: "M11 4 H6 A2.5 2.5 0 0 0 3.5 6.5 V18 A2.5 2.5 0 0 0 6 20.5 H17.5 A2.5 2.5 0 0 0 20 18 V13" });
    draw(s, "path", { d: "M17 3.5 L20.5 7 L12 15.5 L8 16 L8.5 12 Z", fill: "currentColor", "fill-opacity": .14 });
  },
  highlighter: s => {
    draw(s, "path", { d: "M7 12 L15.5 3.5 L20.5 8.5 L12 17 Z M8 13 L4 17 H8 L10 15", fill: "currentColor", "fill-opacity": .18 });
    draw(s, "path", { d: "M3.5 20.5 H20.5" });
  },
  eraser: s => {
    draw(s, "path", { d: "M3.5 14 L14 3.5 L20.5 10 L10 20.5 Z M8 9.5 L14.5 16 M10 20.5 H20.5" });
  },
  "arrow-up-right": s => draw(s, "path", { d: "M5 19 L19 5 M6 5 H19 V18" }),
  "arrow-left": s => draw(s, "path", { d: "M20 12 H4 L11 5 M4 12 L11 19" }),
  "arrow-right": s => draw(s, "path", { d: "M4 12 H20 L13 5 M20 12 L13 19" }),
  "check-check": s => draw(s, "path", { d: "M2.5 12 L7 16.5 L15 7.5 M10.5 14 L13 16.5 L21 7.5" }),
  globe: s => {
    draw(s, "circle", { cx: 12, cy: 12, r: 8.5 });
    draw(s, "ellipse", { cx: 12, cy: 12, rx: 3.5, ry: 8.5 });
    draw(s, "path", { d: "M3.5 12 H20.5" });
  },
  play: s => draw(s, "path", { d: "M6 3.5 L20 12 L6 20.5 Z", fill: "currentColor", "fill-opacity": .18 }),
  pause: s => draw(s, "path", { d: "M8 4 V20 M16 4 V20", "stroke-width": 2.5 }),
  "grip-vertical": s => {
    for (const cx of [9, 15]) for (const cy of [5, 12, 19])
      draw(s, "circle", { cx, cy, r: 1.5, fill: "currentColor", stroke: "none" });
  },
  repeat: (s) => {
    draw(s, "path", { d: "M5 11 V9.5 A3 3 0 0 1 8 6.5 H18.5 M16 4 L18.5 6.5 L16 9" });
    draw(s, "path", { d: "M19 13 V14.5 A3 3 0 0 1 16 17.5 H5.5 M8 15 L5.5 17.5 L8 20" });
  },
  pipette: (s) => {
    draw(s, "path", { d: "M14 6.5 L17.5 10 M15.3 4.6 A2.2 2.2 0 0 1 18.4 4.6 L19.4 5.6 A2.2 2.2 0 0 1 19.4 8.7 L17.5 10.6 L13.4 6.5 Z" });
    draw(s, "path", { d: "M15.2 8.8 L7.5 16.5 L5 19 L4.5 19.5 M7.5 16.5 L6 18", fill: "none" });
    draw(s, "path", { d: "M15.2 8.8 L8 16 L5.5 16.5 L6 14 L13.2 6.8", fill: "currentColor", "fill-opacity": 0.2 });
  },
  shuffle: (s) => {
    draw(s, "path", { d: "M4 7 H7.5 C11.5 7 12.5 17 16.5 17 H20 M17.5 14.5 L20 17 L17.5 19.5" });
    draw(s, "path", { d: "M4 17 H7.5 C9 17 10 15.6 10.8 14 M13.2 10 C14 8.4 15 7 16.5 7 H20 M17.5 4.5 L20 7 L17.5 9.5" });
  },
  "columns-3": (s) => {
    draw(s, "rect", { x: 3.5, y: 4.5, width: 4.6, height: 15, rx: 1.4, fill: "currentColor", "fill-opacity": 0.2 });
    draw(s, "rect", { x: 9.7, y: 4.5, width: 4.6, height: 15, rx: 1.4 });
    draw(s, "path", { d: "M18.2 9 V15 M15.2 12 H21.2" });
  },
  "align-left": (s) => {
    draw(s, "path", { d: "M4 6 H20", "stroke-width": 2 });
    draw(s, "path", { d: "M4 10.5 H15 M4 15 H18 M4 19.5 H11", opacity: 0.75 });
  },
  crop: (s) => {
    draw(s, "path", { d: "M7 3.5 V15.5 A1.5 1.5 0 0 0 8.5 17 H20.5" });
    draw(s, "path", { d: "M3.5 7 H15.5 A1.5 1.5 0 0 1 17 8.5 V20.5" });
    draw(s, "rect", { x: 7, y: 7, width: 10, height: 10, ...T });
  },
  "file-up": (s) => {
    draw(s, "path", { d: "M6.5 3.5 H13.8 L18 7.7 V20.5 H6.5 Z" });
    draw(s, "path", { d: "M13.8 3.5 L18 7.7 H13.8 Z", ...T });
    draw(s, "path", { d: "M12.2 17.5 V11 M9.6 13.5 L12.2 11 L14.8 13.5" });
  },
  captions: (s) => {
    draw(s, "rect", { x: 3.5, y: 5, width: 17, height: 14, rx: 3 });
    draw(s, "path", { d: "M7 14.5 H12 M14.5 14.5 H17 M7 11 H9 M11.5 11 H17", "stroke-width": 1.4 });
  },
  "undo-2": (s) => {
    draw(s, "path", { d: "M8.5 13.5 L4.5 9.5 L8.5 5.5 M4.5 9.5 H14.5 A5 5 0 0 1 14.5 19.5 H11" });
  },
  "redo-2": (s) => {
    draw(s, "path", { d: "M15.5 13.5 L19.5 9.5 L15.5 5.5 M19.5 9.5 H9.5 A5 5 0 0 0 9.5 19.5 H13" });
  },
  plus: (s) => { draw(s, "path", { d: "M12 5.5 V18.5 M5.5 12 H18.5", "stroke-width": 1.7 }); },
  minus: (s) => { draw(s, "path", { d: "M5.5 12 H18.5", "stroke-width": 1.7 }); },
  x: (s) => { draw(s, "path", { d: "M6.5 6.5 L17.5 17.5 M17.5 6.5 L6.5 17.5", "stroke-width": 1.7 }); },
  check: (s) => { draw(s, "path", { d: "M5 12.5 L10 17.5 L19 7", "stroke-width": 1.8 }); },
  "chevron-up": (s) => { draw(s, "path", { d: "M6.5 14.5 L12 9 L17.5 14.5", "stroke-width": 1.7 }); },
  "chevron-down": (s) => { draw(s, "path", { d: "M6.5 9.5 L12 15 L17.5 9.5", "stroke-width": 1.7 }); },
  "chevron-left": (s) => { draw(s, "path", { d: "M14.5 6.5 L9 12 L14.5 17.5", "stroke-width": 1.7 }); },
  "chevron-right": (s) => { draw(s, "path", { d: "M9.5 6.5 L15 12 L9.5 17.5", "stroke-width": 1.7 }); },
  "maximize-2": (s) => {
    draw(s, "path", { d: "M14 4.5 H19.5 V10 M19.5 4.5 L13.5 10.5 M10 19.5 H4.5 V14 M4.5 19.5 L10.5 13.5" });
  },  // Right-click menu items.
  "clipboard-paste": (s) => {
    draw(s, "path", { d: "M8.5 5.5 H6.5 A1.5 1.5 0 0 0 5 7 V19 A1.5 1.5 0 0 0 6.5 20.5 H17.5 A1.5 1.5 0 0 0 19 19 V7 A1.5 1.5 0 0 0 17.5 5.5 H15.5" });
    draw(s, "rect", { x: 8.5, y: 3.5, width: 7, height: 4, rx: 1.2, ...T });
    draw(s, "path", { d: "M8.5 12 H15.5 M8.5 15.5 H13", opacity: 0.7 });
  },
  scissors: (s) => {
    draw(s, "circle", { cx: 6.5, cy: 17, r: 2.6 });
    draw(s, "circle", { cx: 17.5, cy: 17, r: 2.6 });
    draw(s, "path", { d: "M8.4 15.2 L17 4 M15.6 15.2 L7 4" });
  },
  "file-plus": (s) => {
    draw(s, "path", { d: "M6.5 3.5 H13.8 L18 7.7 V20.5 H6.5 Z" });
    draw(s, "path", { d: "M13.8 3.5 L18 7.7 H13.8 Z", ...T });
    draw(s, "path", { d: "M12.2 11.5 V17.5 M9.2 14.5 H15.2" });
  },
  "folder-open": (s) => {
    draw(s, "path", { d: "M3.5 18.5 V6.5 A1.5 1.5 0 0 1 5 5 H9 L11 7 H17.5 A1.5 1.5 0 0 1 19 8.5 V10" });
    draw(s, "path", { d: "M3.5 18.5 L6.2 11.2 A1.5 1.5 0 0 1 7.6 10.2 H20 A0.9 0.9 0 0 1 20.8 11.4 L18.4 17.6 A1.5 1.5 0 0 1 17 18.5 Z", ...T });
  },
  "fc-fit-selection": (s) => {
    draw(s, "path", { d: "M3.8 8.6 V4.8 H7.6 M16.4 4.8 H20.2 V8.6 M20.2 15.4 V19.2 H16.4 M7.6 19.2 H3.8 V15.4" });
    draw(s, "rect", { x: 8, y: 8.5, width: 8, height: 7, rx: 1.4, "stroke-dasharray": "2 1.8" });
    draw(s, "rect", { x: 10, y: 10.5, width: 4, height: 3, rx: 0.8, fill: "currentColor", "fill-opacity": 0.35, stroke: "none" });
  },
  "fc-select-all": (s) => {
    draw(s, "rect", { x: 3.5, y: 3.5, width: 17, height: 17, rx: 3, "stroke-dasharray": "2.4 2.2" });
    draw(s, "rect", { x: 7, y: 7, width: 4.5, height: 4.5, rx: 1, ...T });
    draw(s, "rect", { x: 12.5, y: 12.5, width: 4.5, height: 4.5, rx: 1, ...T });
  },
  "fc-zoom-reset": (s) => {
    draw(s, "circle", { cx: 10.5, cy: 10.5, r: 6 });
    draw(s, "path", { d: "M15 15 L20 20", "stroke-width": 1.8 });
    draw(s, "path", { d: "M9.4 8.6 L10.8 7.8 V13.4", "stroke-width": 1.4 });
  },
  "fc-copy-text": (s) => {
    draw(s, "rect", { x: 8, y: 8, width: 12, height: 12, rx: 2 });
    draw(s, "path", { d: "M5.5 15.5 H5 A1.5 1.5 0 0 1 3.5 14 V5 A1.5 1.5 0 0 1 5 3.5 H14 A1.5 1.5 0 0 1 15.5 5 V5.5" });
    draw(s, "path", { d: "M11 11.5 H17 M14 11.5 V17", "stroke-width": 1.4 });
  },
  "fc-bring-front": (s) => {
    draw(s, "rect", { x: 3.5, y: 9.5, width: 11, height: 11, rx: 2, opacity: 0.45, "stroke-dasharray": "2 2" });
    draw(s, "rect", { x: 9.5, y: 3.5, width: 11, height: 11, rx: 2, fill: "var(--background-primary)" });
    draw(s, "rect", { x: 9.5, y: 3.5, width: 11, height: 11, rx: 2, ...T });
  },
  "fc-send-back": (s) => {
    draw(s, "rect", { x: 9.5, y: 3.5, width: 11, height: 11, rx: 2, ...T });
    draw(s, "rect", { x: 3.5, y: 9.5, width: 11, height: 11, rx: 2, fill: "var(--background-primary)" });
    draw(s, "rect", { x: 3.5, y: 9.5, width: 11, height: 11, rx: 2, opacity: 0.55 });
  },
  "fc-column-out": (s) => {
    draw(s, "path", { d: "M13 20.5 H5 A1.5 1.5 0 0 1 3.5 19 V5 A1.5 1.5 0 0 1 5 3.5 H13 M3.5 8 H13" });
    draw(s, "rect", { x: 11, y: 11, width: 9.5, height: 6, rx: 1.4, ...T });
    draw(s, "path", { d: "M6.5 14 H10 M8.8 12.6 L10.2 14 L8.8 15.4", "stroke-width": 1.3 });
  },
  "fc-reverse": (s) => {
    draw(s, "path", { d: "M4.5 8.5 H18 M15 5.5 L18 8.5 L15 11.5" });
    draw(s, "path", { d: "M19.5 15.5 H6 M9 12.5 L6 15.5 L9 18.5", opacity: 0.55 });
  },
  "fc-route-straight": (s) => {
    draw(s, "circle", { cx: 5, cy: 18, r: 1.8, ...T });
    draw(s, "circle", { cx: 19, cy: 6, r: 1.8, ...T });
    draw(s, "path", { d: "M6.4 16.8 L17.6 7.2" });
  },
  "fc-route-curve": (s) => {
    draw(s, "circle", { cx: 5, cy: 18, r: 1.8, ...T });
    draw(s, "circle", { cx: 19, cy: 6, r: 1.8, ...T });
    draw(s, "path", { d: "M6.6 17.6 C13 17.6 11 6.4 17.4 6.4" });
  },
  "fc-route-elbow": (s) => {
    draw(s, "circle", { cx: 5, cy: 18, r: 1.8, ...T });
    draw(s, "circle", { cx: 19, cy: 6, r: 1.8, ...T });
    draw(s, "path", { d: "M6.8 18 H12 V6 H17.2" });
  },
} as Record<string, IconFn>));
// Markdown toolbar and slash menu use the same strokes as card actions.
for (const [index, numeral] of [
  "M16 13 L18.5 11 V20 H16 M18.5 20 H21",
  "M16 13 C16 10 21 10 21 13 Q21 15 16 20 H21",
  "M16 11 H21 L18 15 Q21 15 21 17.5 Q21 21 16 20",
].entries()) icons["heading-" + (index + 1)] = s => {
  draw(s, "path", { d: "M4 4 V20 M12.5 4 V20 M4 12 H12.5" });
  draw(s, "path", { d: numeral });
};
for (const [name, d] of Object.entries({
  bold: "M6.5 4 H13 A4 4 0 0 1 13 12 H6.5 Z M6.5 12 H14 A4 4 0 0 1 14 20 H6.5 Z",
  italic: "M10 4 H19 M5 20 H14 M14.5 4 L9.5 20",
  code: "M8 6.5 L2.5 12 L8 17.5 M16 6.5 L21.5 12 L16 17.5 M14 4 L10 20",
  quote: "M4 6 H10 V12 Q10 17 5 18 L7 12 H4 Z M14 6 H20 V12 Q20 17 15 18 L17 12 H14 Z",
  list: "M4 5 H5 M4 12 H5 M4 19 H5 M9 5 H20 M9 12 H20 M9 19 H20",
  "list-ordered": "M3 5 L5 3.5 V9 M3 15 Q6 12 6 15.5 L3 20 H7 M10 6 H20 M10 12 H20 M10 18 H20",
  "list-checks": "M3 6 L5 8 L9 4 M3 17 L5 19 L9 15 M12 6 H20 M12 17 H20",
})) icons[name] = s => draw(s, "path", { d, "stroke-width": name === "bold" ? 2.4 : 1.5 });
icons["square-code"] = s => {
  draw(s, "rect", { x: 3.5, y: 3.5, width: 17, height: 17, rx: 3 });
  draw(s, "path", { d: "M10 9 L7 12 L10 15 M14 9 L17 12 L14 15" });
};
icons.palette = icons.paintbrush;
icons["table-2"] = icons["fc-table"];
icons["more-horizontal"] = icons["fc-more"];
icons.pen = icons["fc-pen"];
icons.search = icons["fc-search"];
// Background: a board whose lower half is a wash of colour, its grid dotted over the top.
icons["fc-background"] = (s) => {
  draw(s, "rect", { x: 3.5, y: 4.5, width: 17, height: 15, rx: 3 });
  draw(s, "path", { d: "M3.5 12.5 C7 10.5 9.5 14.5 13 12.5 C15.8 10.9 18 11.4 20.5 12.5 V16.5 A3 3 0 0 1 17.5 19.5 H6.5 A3 3 0 0 1 3.5 16.5 Z", ...TINT });
  for (const x of [8, 12, 16]) draw(s, "circle", { cx: x, cy: 8.5, r: 1.1, fill: "currentColor", stroke: "none" });
};
/** Two strokes, set apart by a dashed line. */
icons["fc-split-strokes"] = (s) => {
  draw(s, "path", { d: "M4 7.5 C6.5 3 9.5 3 12 6.5 S17.5 10 20 5.5", "stroke-width": 1.7 });
  draw(s, "path", { d: "M3.5 12.5 H20.5", "stroke-dasharray": "2 2.6", "stroke-width": 1.2, opacity: 0.6 });
  draw(s, "path", { d: "M4 18.5 C6.5 14 9.5 14 12 17.5 S17.5 21 20 16.5", "stroke-width": 1.7 });
};
/** Two strokes in one card. */
icons["fc-merge-strokes"] = (s) => {
  draw(s, "rect", { x: 3.5, y: 3.5, width: 17, height: 17, rx: 3, "stroke-width": 1.2, opacity: 0.6 });
  draw(s, "path", { d: "M7 10 C8.7 7.2 10.3 7.2 12 9 S15.3 10.8 17 8", "stroke-width": 1.7 });
  draw(s, "path", { d: "M7 16 C8.7 13.2 10.3 13.2 12 15 S15.3 16.8 17 14", "stroke-width": 1.7 });
};
icons["fc-duplicate"] = (s) => {
  draw(s, "rect", { x: 3.5, y: 3.5, width: 11, height: 11, rx: 2, opacity: 0.55 });
  draw(s, "rect", { x: 9.5, y: 9.5, width: 11, height: 11, rx: 2, fill: "var(--background-primary)" });
  draw(s, "rect", { x: 9.5, y: 9.5, width: 11, height: 11, rx: 2, ...TINT });
  draw(s, "path", { d: "M15 12.5 V17.5 M12.5 15 H17.5", "stroke-width": 1.4 });
};

/** Card kinds, file and link cards to their icons. */
const cardIcons: Record<string, string> = {
  text: "fc-text", note: "fc-note", sticky: "fc-sticky", callout: "fc-callout", checklist: "fc-checklist",
  table: "fc-table", mindmap: "fc-mindmap", kanban: "fc-kanban", calendar: "fc-calendar", column: "fc-column",
  swatch: "fc-swatch", file: "fc-file", link: "fc-link", group: "fc-group", drawing: "fc-pen",
};

/** Draws one of the toolbar icons into parent (an svg.svg-icon); false for unknown names. */
function drawIcon(parent: Element, name: string): boolean {
  const paint = icons[name];
  if (!paint) return false;
  const s = draw(parent, "svg", {
    viewBox: "0 0 24 24", class: "svg-icon fc-icon", "aria-hidden": "true",
    fill: "none", stroke: "currentColor", "stroke-width": 1.5, "stroke-linecap": "round", "stroke-linejoin": "round",
  });
  paint(s);
  return true;
}

export { drawIcon, cardIcons };
