import { draw, el, sheet, type SvgAttrs } from "./elements.ts";

// ── drawn samples ──────────────────────────────────────────

/** Draws one sample of an option into the option's button. */
type ArtFn = (parent: HTMLElement) => void;
const art = {
  /** Samples for the Arrange panel: packs, sorts, a random scatter, a stack and the four pushes. */
  arrange(kind: string): ArtFn {
    if (["row", "column", "grid"].includes(kind)) return art.pack(kind);
    return (parent) => {
      const s = sheet(parent, 22, 22);
      const block = (x: number, y: number, w: number, h: number, extra: SvgAttrs = {}) => draw(s, "rect", { x, y, width: w, height: h, rx: 1.3, fill: "currentColor", stroke: "none", ...extra });
      const letter = (x: number, y: number, text: string) => {
        const t = draw(s, "text", { x, y, "font-size": 7.5, "font-weight": 600, fill: "currentColor", stroke: "none", "text-anchor": "middle" });
        t.textContent = text;
      };
      if (kind === "by-name") {
        letter(6, 8.5, "A");
        letter(6, 19, "Z");
        draw(s, "path", { d: "M15 4 V18 M11.5 14.5 L15 18 L18.5 14.5", "stroke-width": 1.5 });
      } else if (kind === "by-added") {
        ([[4.5, "1"], [11, "2"], [17.5, "3"]] as Array<[number, string]>).forEach(([y, n]) => {
          letter(4.5, y + 2.6, n);
          draw(s, "path", { d: `M9 ${y} H19`, "stroke-width": 1.6 });
        });
      } else if (kind === "by-path") {
        draw(s, "path", { d: "M3 6.5 V16.5 A1.5 1.5 0 0 0 4.5 18 H17.5 A1.5 1.5 0 0 0 19 16.5 V8.5 A1.5 1.5 0 0 0 17.5 7 H11 L9 4.5 H4.5 A1.5 1.5 0 0 0 3 6 Z", "stroke-width": 1.4 });
        draw(s, "path", { d: "M7 11.5 H15 M7 14.5 H12", "stroke-width": 1.4 });
      } else if (kind === "random") {
        block(3, 4, 6, 5, { transform: "rotate(-12 6 6.5)" });
        block(12.5, 3, 6, 6, { transform: "rotate(10 15.5 6)" });
        block(5, 13, 5, 6, { transform: "rotate(8 7.5 16)" });
        block(13, 13, 6, 5, { transform: "rotate(-8 16 15.5)" });
      } else if (kind === "stack") {
        draw(s, "rect", { x: 3, y: 3, width: 10, height: 8, rx: 1.5, "stroke-width": 1.3 });
        draw(s, "rect", { x: 6, y: 6.5, width: 10, height: 8, rx: 1.5, "stroke-width": 1.3, fill: "var(--background-primary)" });
        block(9, 10, 10, 8);
      } else if (kind.startsWith("push-")) {
        const turn = { left: 0, up: 90, right: 180, down: 270 }[kind.slice(5)];
        const g = draw(s, "g", { transform: `rotate(${turn} 11 11)` });
        draw(g, "path", { d: "M3.5 3 V19", "stroke-width": 1.8 });
        draw(g, "rect", { x: 5.5, y: 4, width: 5, height: 6, rx: 1.2, fill: "currentColor", stroke: "none" });
        draw(g, "rect", { x: 5.5, y: 12, width: 7, height: 6, rx: 1.2, fill: "currentColor", stroke: "none" });
        draw(g, "path", { d: "M19.5 11 H14 M16 9 L14 11 L16 13", "stroke-width": 1.4 });
      }
    };
  },
  /** Where the creation toolbar sits: a canvas outline with the bar on one side. */
  toolbarSide(side: string): ArtFn {
    return (parent) => {
      const s = sheet(parent, 28, 20);
      draw(s, "rect", { x: 2, y: 2, width: 24, height: 16, rx: 2.5, "stroke-width": 1.3 });
      const bar: number[] = { right: [21, 5, 3, 10], left: [4, 5, 3, 10], top: [8, 4, 12, 3], bottom: [8, 13, 12, 3] }[side] ?? [21, 5, 3, 10];
      draw(s, "rect", { x: bar[0], y: bar[1], width: bar[2], height: bar[3], rx: 1.5, fill: "currentColor", stroke: "none" });
    };
  },
  /** Toolbar button size: one button drawn small, medium or large. */
  toolbarSize(size: string): ArtFn {
    return (parent) => {
      const s = sheet(parent, 22, 22);
      const r: number = { compact: 4.5, normal: 6.5, large: 8.5 }[size] || 6.5;
      draw(s, "circle", { cx: 11, cy: 11, r, "stroke-width": 1.4 });
      draw(s, "circle", { cx: 11, cy: 11, r: r * 0.35, fill: "currentColor", stroke: "none" });
    };
  },
  /** A sample border: solid, dashed, dotted, or a faded crossed box for none. */
  border(style: string): ArtFn {
    return (parent) => {
      const s = sheet(parent);
      if (style === "none") {
        draw(s, "rect", { x: 4, y: 3, width: 20, height: 14, rx: 3, "stroke-dasharray": "1.5 2.5", opacity: 0.45 });
        draw(s, "path", { d: "M6 17 L22 3", opacity: 0.8 });
        return;
      }
      draw(s, "rect", {
        x: 4, y: 3, width: 20, height: 14, rx: 3, "stroke-width": 1.6,
        ...(style === "dashed" ? { "stroke-dasharray": "3.2 2.4" } : {}),
        ...(style === "dotted" ? { "stroke-dasharray": "0.1 3" , "stroke-width": 2 } : {}),
      });
    };
  },
  /** A horizontal line drawn at the given stroke width. */
  weight(width: number): ArtFn {
    return (parent) => {
      const s = sheet(parent);
      draw(s, "path", { d: "M4 10 H24", "stroke-width": Math.min(7, Math.max(1, width)) });
    };
  },
  /** A straight connector, solid or dashed. */
  dash(dashed: boolean): ArtFn {
    return (parent) => {
      const s = sheet(parent);
      draw(s, "path", { d: "M3 10 H25", "stroke-width": 2, ...(dashed ? { "stroke-dasharray": "4 3" } : {}) });
    };
  },
  /** A connector with optional arrowheads at either end. */
  arrows(start: boolean, end: boolean): ArtFn {
    return (parent) => {
      const s = sheet(parent, 32, 20);
      draw(s, "path", { d: `M${start ? 7 : 4} 10 H${end ? 25 : 28}`, "stroke-width": 1.8 });
      if (end) draw(s, "path", { d: "M23 5.5 L28.5 10 L23 14.5 Z", fill: "currentColor", "stroke-width": 1 });
      if (start) draw(s, "path", { d: "M9 5.5 L3.5 10 L9 14.5 Z", fill: "currentColor", "stroke-width": 1 });
    };
  },
  /** A connector drawn straight, curved, or as an elbow. */
  route(kind: string): ArtFn {
    return (parent) => {
      const s = sheet(parent);
      const d = kind === "curve" ? "M4 16 C14 16 14 4 24 4" : kind === "elbow" ? "M4 16 H14 V4 H24" : "M4 16 L24 4";
      draw(s, "path", { d, "stroke-width": 1.8 });
      draw(s, "circle", { cx: 4, cy: 16, r: 1.8, fill: "currentColor", stroke: "none" });
      draw(s, "circle", { cx: 24, cy: 4, r: 1.8, fill: "currentColor", stroke: "none" });
    };
  },
  /** A dashed curve above the straight line it bends back to. */
  resetBend(): ArtFn {
    return (parent) => {
      const s = sheet(parent);
      draw(s, "path", { d: "M4 14 C10 2 18 2 24 14", "stroke-dasharray": "2 2.4", opacity: 0.55 });
      draw(s, "path", { d: "M4 14 H24", "stroke-width": 1.8 });
    };
  },
  /** Bars pushed against a guide at the given fraction along one axis. */
  align(axis: string, fraction: number): ArtFn {
    return (parent) => {
      const s = sheet(parent, 22, 22);
      const bars = [[12, 4], [6, 6]];
      if (axis === "x") {
        const guide = 3 + fraction * 16;
        draw(s, "path", { d: `M${guide} 2 V20`, opacity: 0.5 });
        bars.forEach(([len], i) => {
          const x = guide - len * fraction;
          draw(s, "rect", { x, y: i ? 12.5 : 5, width: len, height: 4.5, rx: 1.2, fill: "currentColor", stroke: "none" });
        });
      } else {
        const guide = 3 + fraction * 16;
        draw(s, "path", { d: `M2 ${guide} H20`, opacity: 0.5 });
        bars.forEach(([len], i) => {
          const y = guide - len * fraction;
          draw(s, "rect", { x: i ? 12.5 : 5, y, width: 4.5, height: len, rx: 1.2, fill: "currentColor", stroke: "none" });
        });
      }
    };
  },
  /** Evenly spaced bars across one axis. */
  distribute(axis: string): ArtFn {
    return (parent) => {
      const s = sheet(parent, 22, 22);
      for (const at of [3, 9, 15]) {
        if (axis === "x") draw(s, "rect", { x: at, y: 6, width: 4, height: 10, rx: 1.2, fill: "currentColor", stroke: "none" });
        else draw(s, "rect", { x: 6, y: at, width: 10, height: 4, rx: 1.2, fill: "currentColor", stroke: "none" });
      }
      if (axis === "x") draw(s, "path", { d: "M2 19.5 H20", opacity: 0.5 });
      else draw(s, "path", { d: "M19.5 2 V20", opacity: 0.5 });
    };
  },
  /** A row, column or grid of square cells. */
  pack(kind: string): ArtFn {
    return (parent) => {
      const s = sheet(parent, 22, 22);
      const cells = kind === "row" ? [[2, 8], [8, 8], [14, 8]] : kind === "column" ? [[8, 2], [8, 8], [8, 14]]
        : [[4, 4], [12, 4], [4, 12], [12, 12]];
      const size = kind === "grid" ? 6 : 5;
      for (const [x, y] of cells) draw(s, "rect", { x, y, width: size, height: size, rx: 1.3, fill: "currentColor", stroke: "none" });
    };
  },
  /** Text lines aligned left, centred or right. */
  textAlign(where: string): ArtFn {
    return (parent) => {
      const s = sheet(parent, 22, 22);
      [[16, 5], [11, 9.5], [14, 14], [9, 18.5]].forEach(([len, y]) => {
        const x = where === "center" ? 11 - len / 2 : where === "right" ? 19 - len : 3;
        draw(s, "path", { d: `M${x} ${y} H${x + len}`, "stroke-width": 1.7 });
      });
    };
  },
  /** A filled dot sized for a stroke of the given width. */
  dot(width: number): ArtFn {
    return (parent) => {
      const s = sheet(parent, 22, 22);
      draw(s, "circle", { cx: 11, cy: 11, r: Math.max(1, Math.min(9, width / 2 + 0.5)), fill: "currentColor", stroke: "none" });
    };
  },
  /** A card shape: rectangle, small or large rounded corners, pill, underline, or the theme default. */
  shape(kind: string): ArtFn {
    return (parent) => {
      const s = sheet(parent);
      const rx: number = { rect: 0.5, "rounded-sm": 2.5, rounded: 4.5, pill: 7 }[kind] ?? 0;
      if (kind === "underline") {
        draw(s, "path", { d: "M5 15 H23", "stroke-width": 1.8 });
        draw(s, "path", { d: "M8 9 H20", opacity: 0.45 });
      } else if (kind === "default") {
        draw(s, "rect", { x: 4, y: 4, width: 20, height: 12, rx: 3, "stroke-dasharray": "2 2", opacity: 0.6 });
      } else {
        draw(s, "rect", { x: 4, y: 4, width: 20, height: 12, rx, "stroke-width": 1.6 });
      }
    };
  },
  /** A card outline at one of three sizes. */
  scale(level: number): ArtFn {
    return (parent) => {
      const s = sheet(parent);
      const w = [12, 16, 21][level], h = [7, 9, 12][level];
      draw(s, "rect", { x: 14 - w / 2, y: 10 - h / 2, width: w, height: h, rx: 2.5, "stroke-width": 1.5 });
      draw(s, "path", { d: `M${14 - w / 2 + 3} 10 H${14 + w / 2 - 3}`, opacity: 0.6 });
    };
  },
  /** A text glyph with optional CSS style overrides. */
  glyph(text: string, style: Partial<CSSStyleDeclaration> = {}): ArtFn {
    return (parent) => {
      const span = el(parent, "span", "fc-option-glyph", text);
      Object.assign(span.style, style);
    };
  },
  /** Two overlapping cards; front picks which one sits on top. */
  layer(front: boolean): ArtFn {
    return (parent) => {
      const s = sheet(parent, 22, 22);
      const back = { x: 3, y: 3, width: 11, height: 11, rx: 2 };
      const top = { x: 8, y: 8, width: 11, height: 11, rx: 2 };
      const [under, over] = front ? [back, top] : [top, back];
      draw(s, "rect", { ...under, opacity: 0.5, "stroke-dasharray": "2 1.8" });
      draw(s, "rect", { ...over, fill: "currentColor", "fill-opacity": 0.85, stroke: "currentColor" });
    };
  },
  /** A filled square taking the given fraction of the sheet. */
  size(fraction: number): ArtFn {
    return (parent) => {
      const s = sheet(parent, 22, 22);
      draw(s, "rect", { x: 2.5, y: 2.5, width: 17, height: 17, rx: 2, "stroke-dasharray": "2 2", opacity: 0.4 });
      const side = Math.max(4, 17 * fraction);
      draw(s, "rect", { x: 2.5, y: 19.5 - side, width: side, height: side, rx: 2, fill: "currentColor", "fill-opacity": 0.18, "stroke-width": 1.5 });
    };
  },
  /** A locked (diagonal) or free aspect marker. */
  ratio(locked: boolean): ArtFn {
    return (parent) => {
      const s = sheet(parent, 22, 22);
      draw(s, "rect", { x: 3, y: 6, width: 16, height: 10, rx: 2, "stroke-width": 1.5 });
      if (locked) draw(s, "path", { d: "M3 16 L19 6", opacity: 0.55, "stroke-dasharray": "2 2" });
      else draw(s, "path", { d: "M19 11 H21 M11 16 V18.5 M16.5 16 L20 19", opacity: 0.6 });
    };
  },
  /** A shape and its mirror image across a dashed axis ('h' mirrors left to right, 'v' top to bottom). */
  flip(axis: string): ArtFn {
    return (parent) => {
      const s = sheet(parent, 22, 22);
      const g = draw(s, "g", axis === "v" ? { transform: "rotate(90 11 11)" } : {});
      draw(g, "path", { d: "M11 3 V19", "stroke-dasharray": "1.6 2", opacity: 0.6, "stroke-width": 1.2 });
      draw(g, "path", { d: "M8.5 6 L3 16 H8.5 Z", fill: "currentColor", stroke: "none" });
      draw(g, "path", { d: "M13.5 6 L19 16 H13.5 Z", "stroke-width": 1.3 });
    };
  },
  /** A frame of the given width:height, or free corners for no fixed proportions. */
  aspect(width: number, height: number): ArtFn {
    return (parent) => {
      const s = sheet(parent, 22, 22);
      if (!width || !height) {
        draw(s, "path", { d: "M4 8 V4 H8 M14 4 H18 V8 M18 14 V18 H14 M8 18 H4 V14", "stroke-width": 1.6 });
        return;
      }
      const scale = 14 / Math.max(width, height);
      const w = width * scale, h = height * scale;
      draw(s, "rect", { x: 11 - w / 2, y: 11 - h / 2, width: w, height: h, rx: 1.6, "stroke-width": 1.6 });
    };
  },
  /** A corner arc of the given radius. */
  radius(r: number): ArtFn {
    return (parent) => {
      const s = sheet(parent, 22, 22);
      draw(s, "path", { d: `M4 19 V${4 + r} ${r ? `Q4 4 ${4 + r} 4` : ""} H19`, "stroke-width": 1.8 });
    };
  },
  /** A card with a soft shadow at one of two depths. */
  shadow(level: number): ArtFn {
    return (parent) => {
      const s = sheet(parent, 22, 22);
      if (level) draw(s, "rect", { x: 5 + level, y: 6 + level * 1.5, width: 13, height: 11, rx: 2.5,
        fill: "currentColor", stroke: "none", opacity: level === 1 ? 0.22 : 0.32 });
      draw(s, "rect", { x: 4, y: 4, width: 13, height: 11, rx: 2.5, fill: "var(--background-primary, #fff)", "stroke-width": 1.4 });
    };
  },
  /** A card with or without its caption strip. */
  caption(shown: boolean): ArtFn {
    return (parent) => {
      const s = sheet(parent, 22, 22);
      draw(s, "rect", { x: 3, y: shown ? 7 : 3, width: 16, height: shown ? 12 : 16, rx: 2, "stroke-width": 1.4 });
      draw(s, "path", { d: `M5.5 ${shown ? 16 : 16} L9.5 ${shown ? 12 : 11} L12.5 ${shown ? 14 : 13.5} L16.5 ${shown ? 10.5 : 8.5}`, "stroke-width": 1.3, opacity: 0.7 });
      if (shown) draw(s, "path", { d: "M3 3.5 H12", "stroke-width": 1.8 });
    };
  },
  /** A dots or lines grid over a faint card. */
  grid(kind: string): ArtFn {
    return (parent) => {
      const s = sheet(parent, 22, 22);
      draw(s, "rect", { x: 2.5, y: 2.5, width: 17, height: 17, rx: 3, opacity: 0.35 });
      if (kind === "dots") for (const x of [7, 11, 15]) for (const y of [7, 11, 15])
        draw(s, "circle", { cx: x, cy: y, r: 0.95, fill: "currentColor", stroke: "none" });
      if (kind === "lines") draw(s, "path", { d: "M8.2 3 V19 M13.8 3 V19 M3 8.2 H19 M3 13.8 H19", "stroke-width": 0.9, opacity: 0.8 });
    };
  },
  /** The Connection points setting: a card, and (on) a point on its edge with a line leaving it. */
  emptyText(drop: boolean): ArtFn {
    return (parent) => {
      const s = sheet(parent, 22, 22);
      draw(s, "rect", { x: 3.5, y: 5, width: 15, height: 12, rx: 2.4, "stroke-width": 1.3, ...(drop ? { "stroke-dasharray": "2 2", opacity: 0.55 } : {}) });
      if (drop) draw(s, "path", { d: "M8 8.5 L14 13.5 M14 8.5 L8 13.5", "stroke-width": 1.3 });
      else draw(s, "path", { d: "M7 11 H8", "stroke-width": 1.6 });
    };
  },
  /** A card, and (on) a connector point appearing on its edge. */
  connectHover(on: boolean): ArtFn {
    return (parent) => {
      const s = sheet(parent, 22, 22);
      draw(s, "rect", { x: 2.5, y: 5.5, width: 11, height: 11, rx: 2.2, "stroke-width": 1.3 });
      if (on) {
        draw(s, "path", { d: "M14.6 11 C17 11 17.5 7.5 20 7.5", "stroke-width": 1.2, opacity: 0.7 });
        draw(s, "circle", { cx: 13.5, cy: 11, r: 2, fill: "var(--background-primary)", "stroke-width": 1.4 });
      }
    };
  },
  /** Grid dots with a snapped or free-floating square. */
  snap(on: boolean): ArtFn {
    return (parent) => {
      const s = sheet(parent, 22, 22);
      for (const x of [4, 11, 18]) for (const y of [4, 11, 18])
        draw(s, "circle", { cx: x, cy: y, r: 0.9, fill: "currentColor", stroke: "none", opacity: 0.45 });
      if (on) draw(s, "rect", { x: 4, y: 4, width: 7, height: 7, rx: 1.4, fill: "currentColor", "fill-opacity": 0.85, "stroke-width": 1.2 });
      else draw(s, "rect", { x: 6.5, y: 8, width: 7, height: 7, rx: 1.4, "stroke-width": 1.3 });
    };
  },
  /** A dashed container with two text lines. */
  boundary(): ArtFn {
    return (parent) => {
      const s = sheet(parent, 22, 22);
      draw(s, "rect", { x: 2.5, y: 4, width: 17, height: 14, rx: 3.5, "stroke-dasharray": "3 2", "stroke-width": 1.3 });
      draw(s, "rect", { x: 6, y: 7.5, width: 10, height: 3, rx: 1, fill: "currentColor", stroke: "none", opacity: 0.55 });
      draw(s, "rect", { x: 6, y: 12, width: 7, height: 3, rx: 1, fill: "currentColor", stroke: "none", opacity: 0.55 });
    };
  },
  /** A mind-map summary: three bars, a brace, and a summary node. */
  summary(): ArtFn {
    return (parent) => {
      const s = sheet(parent, 22, 22);
      for (const y of [3.5, 9.5, 15.5]) draw(s, "rect", { x: 2, y, width: 7, height: 3, rx: 1, fill: "currentColor", stroke: "none", opacity: 0.55 });
      draw(s, "path", { d: "M11 3.5 C13 3.5 11 11 14 11 C11 11 13 18.5 11 18.5", "stroke-width": 1.4 });
      draw(s, "rect", { x: 15.5, y: 8.5, width: 5, height: 5, rx: 1.2, "stroke-width": 1.3 });
    };
  },
  /** A container, tinted or not. */
  tint(on: boolean): ArtFn {
    return (parent) => {
      const s = sheet(parent, 22, 22);
      draw(s, "rect", { x: 3, y: 4, width: 16, height: 14, rx: 3.5, "stroke-dasharray": "3 2", "stroke-width": 1.3,
        ...(on ? { fill: "currentColor", "fill-opacity": 0.16 } : {}) });
    };
  },
  /** Three rows with one grown, shrunk or moved across a dashed span. */
  span(kind: string): ArtFn {
    return (parent) => {
      const s = sheet(parent, 22, 22);
      const covered: number[] = { "grow-start": [0, 2], "grow-end": [0, 2], "shrink-start": [1, 2], "shrink-end": [0, 1] }[kind] ?? [0, 2];
      const changed: number = { "grow-start": 0, "grow-end": 2, "shrink-start": 0, "shrink-end": 2 }[kind] ?? 2;
      const grows = kind.startsWith("grow");
      [3, 9, 15].forEach((y, i) => draw(s, "rect", {
        x: 5, y: y + 0.5, width: 12, height: 3.5, rx: 1, stroke: "none",
        fill: "currentColor", opacity: i === changed ? (grows ? 0.95 : 0.2) : 0.5,
      }));
      const top = [3, 9, 15][covered[0]] - 1.2, bottom = [3, 9, 15][covered[1]] + 5.2;
      draw(s, "rect", { x: 2.5, y: top, width: 17, height: bottom - top, rx: 2.5, "stroke-dasharray": "2.5 1.8", "stroke-width": 1.1 });
    };
  },
  /** A miniature of a card kind, or a crossed-out card for "create nothing". */
  card(kind: string): ArtFn {
    return (parent) => {
      const s = sheet(parent, 28, 22);
      if (kind === "none") {
        draw(s, "rect", { x: 4, y: 3, width: 20, height: 16, rx: 3, "stroke-dasharray": "1.5 2.5", opacity: 0.45 });
        draw(s, "path", { d: "M7 18 L21 4", opacity: 0.8 });
        return;
      }
      if (kind === "sticky") {
        draw(s, "path", { d: "M4.5 3.5 H23.5 V14.5 L18.5 19.5 H4.5 Z", fill: "#f6d860", "fill-opacity": 0.85, stroke: "#c9a227", "stroke-width": 1 });
        draw(s, "path", { d: "M23.5 14.5 H18.5 V19.5", stroke: "#c9a227", "stroke-width": 1 });
        draw(s, "path", { d: "M8 8.5 H19 M8 12 H15", stroke: "#6b5a14", "stroke-width": 1.3 });
        return;
      }
      if (kind === "note") {
        draw(s, "rect", { x: 3.5, y: 3, width: 21, height: 16, rx: 3, "stroke-width": 1.3 });
        draw(s, "path", { d: "M7 7.5 H16", "stroke-width": 2 });
        draw(s, "path", { d: "M7 11.5 H21 M7 15 H17", "stroke-width": 1.1, opacity: 0.6 });
        return;
      }
      if (kind === "callout") {
        draw(s, "rect", { x: 3.5, y: 3, width: 21, height: 16, rx: 3, fill: "currentColor", "fill-opacity": 0.1, stroke: "none" });
        draw(s, "path", { d: "M4.5 4 V18", "stroke-width": 2.2 });
        draw(s, "circle", { cx: 9.5, cy: 8, r: 1.8, "stroke-width": 1.1 });
        draw(s, "path", { d: "M13 8 H20 M8 13 H20", "stroke-width": 1.1, opacity: 0.7 });
        return;
      }
      if (kind === "checklist") {
        for (const [y, width] of [[4, 12], [10, 9]]) {
          draw(s, "rect", { x: 4, y, width: 4.5, height: 4.5, rx: 1, "stroke-width": 1.2 });
          draw(s, "path", { d: `M11 ${y + 2.25} H${11 + width}`, "stroke-width": 1.3, opacity: 0.75 });
        }
        draw(s, "rect", { x: 4, y: 16, width: 4.5, height: 4.5, rx: 1, fill: "currentColor", "stroke-width": 1.2 });
        draw(s, "path", { d: "M11 18.25 H19", "stroke-width": 1.3, opacity: 0.4 });
        return;
      }
      draw(s, "path", { d: "M5 6 H23 M5 11 H21 M5 16 H15", "stroke-width": 1.5, opacity: 0.8 });
    };
  },
  /** Dragging the blank board: a selection box, or a hand that pans. */
  blankDrag(mode: string): ArtFn {
    return (parent) => {
      const s = sheet(parent, 28, 22);
      if (mode === "pan") {
        draw(s, "path", { d: "M14 3 V19 M5 11 H23", "stroke-width": 1.3, opacity: 0.55 });
        draw(s, "path", { d: "M11.5 5.5 L14 3 L16.5 5.5 M11.5 16.5 L14 19 L16.5 16.5 M7.5 8.5 L5 11 L7.5 13.5 M20.5 8.5 L23 11 L20.5 13.5", "stroke-width": 1.4 });
        return;
      }
      draw(s, "rect", { x: 3.5, y: 3.5, width: 17, height: 12, rx: 2, "stroke-dasharray": "2.6 2", "stroke-width": 1.2, fill: "currentColor", "fill-opacity": 0.08 });
      draw(s, "path", { d: "M17 12 L17 20.5 L19.4 18.3 L21.2 21.8 L22.8 21 L21 17.6 L24.2 17.3 Z", fill: "currentColor", "stroke-width": 0.8 });
    };
  },
  /** A grid spacing: two cells drawn at that pitch. */
  pitch(size: number): ArtFn {
    return (parent) => {
      const s = sheet(parent, 28, 22);
      const step = Math.max(4, Math.min(11, size / 3));
      for (let x = 14 - step; x <= 14 + step + 0.1; x += step)
        for (let y = 11 - step; y <= 11 + step + 0.1; y += step)
          draw(s, "circle", { cx: x, cy: y, r: 1, fill: "currentColor", stroke: "none" });
    };
  },
  /** A circle split into light and dark halves. */
  themeDefault(): ArtFn {
    return (parent) => {
      const s = sheet(parent, 22, 22);
      draw(s, "circle", { cx: 11, cy: 11, r: 7 });
      draw(s, "path", { d: "M11 4 A7 7 0 0 1 11 18 Z", fill: "currentColor", stroke: "none" });
    };
  },
};

export { art };
