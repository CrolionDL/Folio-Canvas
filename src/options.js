// Visual option strips: every choice is a small drawn sample (a border, a line
// weight, a typeface) laid out in a row, instead of a native drop-down.
const SVG = "http://www.w3.org/2000/svg";

/**
 * Creates an HTML element, sets its class and text, and appends it to parent.
 * @template {keyof HTMLElementTagNameMap} [T="div"]
 * @param {Element} parent
 * @param {T} tag
 * @param {string} [className]
 * @param {string} [text]
 * @returns {HTMLElementTagNameMap[T]}
 */
function el(parent, tag, className, text) {
  const node = parent.ownerDocument.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  parent.append(node);
  return node;
}

/**
 * Creates an SVG element, sets its attributes, and appends it to parent.
 * @param {Element} parent
 * @param {string} tag
 * @param {SvgAttrs} [attributes]
 * @returns {SVGElement}
 */
function draw(parent, tag, attributes = {}) {
  const node = parent.ownerDocument.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
  parent.append(node);
  return node;
}

/**
 * An empty sample sheet with the shared option-art styling.
 * @param {Element} parent
 * @param {number} [width]
 * @param {number} [height]
 * @returns {SVGElement}
 */
function sheet(parent, width = 28, height = 20) {
  return draw(parent, "svg", {
    viewBox: `0 0 ${width} ${height}`, width, height, "aria-hidden": "true", class: "fc-option-art",
    fill: "none", stroke: "currentColor", "stroke-linecap": "round", "stroke-linejoin": "round",
  });
}

/**
 * True when both values stringify to the same text.
 * @param {string | number | boolean | undefined} a
 * @param {string | number | boolean | undefined} b
 * @returns {boolean}
 */
const same = (a, b) => String(a ?? "") === String(b ?? "");

/**
 * SVG attributes for draw(): numbers and booleans are stringified onto the element.
 * @typedef {Record<string, string | number | boolean>} SvgAttrs
 */

/**
 * One choice in an option strip: the value it stands for, its tooltip label, and the sample drawn for it.
 * @template {string | number | boolean} [Value=string]
 * @typedef {object} StripOption
 * @property {Value} value
 * @property {string} label
 * @property {(parent: HTMLElement) => void} [art]
 * @property {string} [text]
 * @property {Partial<CSSStyleDeclaration>} [style]
 */

/**
 * The labelled row of drawn choices built by {@link optionStrip}.
 * @template {string | number | boolean} [Value=string]
 * @typedef {object} StripConfig
 * @property {string} [title]
 * @property {string} [field]
 * @property {Array<StripOption<Value>>} options
 * @property {Value} [value]
 * @property {(value: Value, option: StripOption<Value>) => boolean | void} onChange
 * @property {boolean} [wrap]
 * @property {boolean} [compact]
 * @property {boolean} [tiles]
 */

/**
 * The strip element optionStrip returns: the div it builds, plus its current value as a string.
 * @typedef {HTMLDivElement & { readonly value: string }} OptionStripElement
 */

/**
 * A labelled row of drawn choices.
 * options: [{ value, label, art?(svgParent, doc) , text? }]
 * Returns the strip element; `strip.value` reads the current choice.
 * @template {string | number | boolean} [Value=string]
 * @param {Element} parent
 * @param {StripConfig<Value>} config
 * @returns {OptionStripElement}
 */
function optionStrip(parent, { title, field, options, value, onChange, wrap = false, compact = false, tiles = false }) {
  const block = el(parent, "div", "fc-option-block");
  if (title) el(block, "div", "fc-option-title", title);
  const strip = el(block, "div", "fc-option-strip");
  strip.setAttribute("role", "group");
  if (title) strip.setAttribute("aria-label", title);
  if (field) strip.dataset.appearanceField = field;
  if (wrap) strip.dataset.wrap = "true";
  if (compact) strip.dataset.compact = "true";
  if (tiles) strip.dataset.tiles = "true";
  // Fixed sets fill the row in equal cells; wrapping chip sets keep their natural width.
  if (!wrap) {
    strip.dataset.stretch = "true";
    strip.style.setProperty("--fc-option-columns", String(options.length));
  }
  let current = value;
  /** @type {Array<{ button: HTMLButtonElement, option: StripOption<Value> }>} */
  const buttons = [];
  const paint = () => {
    const chosen = Math.max(0, buttons.findIndex(({ option }) => same(option.value, current)));
    buttons.forEach(({ button, option }, index) => {
      button.setAttribute("aria-pressed", String(same(option.value, current)));
      button.tabIndex = index === chosen ? 0 : -1;
    });
  };
  for (const option of options) {
    const button = el(strip, "button", "fc-option");
    button.type = "button";
    button.dataset.value = String(option.value ?? "");
    button.setAttribute("aria-label", option.label); // Obsidian's tooltip; no title, or two show
    if (option.art) option.art(button);
    if (option.text !== undefined) el(button, "span", "fc-option-text", option.text);
    if (option.style) Object.assign(button.style, option.style);
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      if (onChange(option.value, option) === false) return;
      current = option.value;
      paint();
    });
    buttons.push({ button, option });
  }
  // The strip is one tab stop; arrows move between its choices.
  strip.addEventListener("keydown", (event) => {
    /** @type {Record<string, number>} */
    const keys = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 };
    if (event.key === "Enter" || event.key === " ") event.stopPropagation();
    if (!(event.key in keys) && event.key !== "Home" && event.key !== "End") return;
    const list = buttons.map(b => b.button);
    const at = list.findIndex(button => button === event.target);
    if (at < 0) return;
    event.preventDefault();
    event.stopPropagation();
    const next = event.key === "Home" ? 0 : event.key === "End" ? list.length - 1
      : (at + keys[event.key] + list.length) % list.length;
    list[next].focus({ preventScroll: true });
  });
  for (const type of ["pointerdown", "dblclick"]) strip.addEventListener(type, (event) => event.stopPropagation());
  Object.defineProperty(strip, "value", { get: () => String(current ?? "") });
  strip.dataset.canvasControl = "true";
  paint();
  return /** @type {OptionStripElement} */ (strip);
}

// ── drawn samples ──────────────────────────────────────────

/**
 * Draws one sample of an option into the option's button.
 * @typedef {(parent: HTMLElement) => void} ArtFn
 */
const art = {
  /**
   * Samples for the 排列 panel: packs, sorts, a random scatter, a stack and the four pushes.
   * @param {string} kind
   * @returns {ArtFn}
   */
  arrange(kind) {
    if (["row", "column", "grid"].includes(kind)) return art.pack(kind);
    return (parent) => {
      const s = sheet(parent, 22, 22);
      /**
       * @param {number} x
       * @param {number} y
       * @param {number} w
       * @param {number} h
       * @param {SvgAttrs} [extra]
       */
      const block = (x, y, w, h, extra = {}) => draw(s, "rect", { x, y, width: w, height: h, rx: 1.3, fill: "currentColor", stroke: "none", ...extra });
      /**
       * @param {number} x
       * @param {number} y
       * @param {string} text
       */
      const letter = (x, y, text) => {
        const t = draw(s, "text", { x, y, "font-size": 7.5, "font-weight": 600, fill: "currentColor", stroke: "none", "text-anchor": "middle" });
        t.textContent = text;
      };
      if (kind === "by-name") {
        letter(6, 8.5, "A");
        letter(6, 19, "Z");
        draw(s, "path", { d: "M15 4 V18 M11.5 14.5 L15 18 L18.5 14.5", "stroke-width": 1.5 });
      } else if (kind === "by-added") {
        /** @type {Array<[number, string]>} */ ([[4.5, "1"], [11, "2"], [17.5, "3"]]).forEach(([y, n]) => {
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
  /**
   * Where the creation toolbar sits: a canvas outline with the bar on one side.
   * @param {string} side
   * @returns {ArtFn}
   */
  toolbarSide(side) {
    return (parent) => {
      const s = sheet(parent, 28, 20);
      draw(s, "rect", { x: 2, y: 2, width: 24, height: 16, rx: 2.5, "stroke-width": 1.3 });
      /** @type {number[]} */
      const bar = { right: [21, 5, 3, 10], left: [4, 5, 3, 10], top: [8, 4, 12, 3], bottom: [8, 13, 12, 3] }[side] ?? [21, 5, 3, 10];
      draw(s, "rect", { x: bar[0], y: bar[1], width: bar[2], height: bar[3], rx: 1.5, fill: "currentColor", stroke: "none" });
    };
  },
  /**
   * Toolbar button size: one button drawn small, medium or large.
   * @param {string} size
   * @returns {ArtFn}
   */
  toolbarSize(size) {
    return (parent) => {
      const s = sheet(parent, 22, 22);
      /** @type {number} */
      const r = { compact: 4.5, normal: 6.5, large: 8.5 }[size] || 6.5;
      draw(s, "circle", { cx: 11, cy: 11, r, "stroke-width": 1.4 });
      draw(s, "circle", { cx: 11, cy: 11, r: r * 0.35, fill: "currentColor", stroke: "none" });
    };
  },
  /**
   * A sample border: solid, dashed, dotted, or a faded crossed box for none.
   * @param {string} style
   * @returns {ArtFn}
   */
  border(style) {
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
  /**
   * A horizontal line drawn at the given stroke width.
   * @param {number} width
   * @returns {ArtFn}
   */
  weight(width) {
    return (parent) => {
      const s = sheet(parent);
      draw(s, "path", { d: "M4 10 H24", "stroke-width": Math.min(7, Math.max(1, width)) });
    };
  },
  /**
   * A straight connector, solid or dashed.
   * @param {boolean} dashed
   * @returns {ArtFn}
   */
  dash(dashed) {
    return (parent) => {
      const s = sheet(parent);
      draw(s, "path", { d: "M3 10 H25", "stroke-width": 2, ...(dashed ? { "stroke-dasharray": "4 3" } : {}) });
    };
  },
  /**
   * A connector with optional arrowheads at either end.
   * @param {boolean} start
   * @param {boolean} end
   * @returns {ArtFn}
   */
  arrows(start, end) {
    return (parent) => {
      const s = sheet(parent, 32, 20);
      draw(s, "path", { d: `M${start ? 7 : 4} 10 H${end ? 25 : 28}`, "stroke-width": 1.8 });
      if (end) draw(s, "path", { d: "M23 5.5 L28.5 10 L23 14.5 Z", fill: "currentColor", "stroke-width": 1 });
      if (start) draw(s, "path", { d: "M9 5.5 L3.5 10 L9 14.5 Z", fill: "currentColor", "stroke-width": 1 });
    };
  },
  /**
   * A connector drawn straight, curved, or as an elbow.
   * @param {string} kind
   * @returns {ArtFn}
   */
  route(kind) {
    return (parent) => {
      const s = sheet(parent);
      const d = kind === "curve" ? "M4 16 C14 16 14 4 24 4" : kind === "elbow" ? "M4 16 H14 V4 H24" : "M4 16 L24 4";
      draw(s, "path", { d, "stroke-width": 1.8 });
      draw(s, "circle", { cx: 4, cy: 16, r: 1.8, fill: "currentColor", stroke: "none" });
      draw(s, "circle", { cx: 24, cy: 4, r: 1.8, fill: "currentColor", stroke: "none" });
    };
  },
  /**
   * A dashed curve above the straight line it bends back to.
   * @returns {ArtFn}
   */
  resetBend() {
    return (parent) => {
      const s = sheet(parent);
      draw(s, "path", { d: "M4 14 C10 2 18 2 24 14", "stroke-dasharray": "2 2.4", opacity: 0.55 });
      draw(s, "path", { d: "M4 14 H24", "stroke-width": 1.8 });
    };
  },
  /**
   * Bars pushed against a guide at the given fraction along one axis.
   * @param {string} axis
   * @param {number} fraction
   * @returns {ArtFn}
   */
  align(axis, fraction) {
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
  /**
   * Evenly spaced bars across one axis.
   * @param {string} axis
   * @returns {ArtFn}
   */
  distribute(axis) {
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
  /**
   * A row, column or grid of square cells.
   * @param {string} kind
   * @returns {ArtFn}
   */
  pack(kind) {
    return (parent) => {
      const s = sheet(parent, 22, 22);
      const cells = kind === "row" ? [[2, 8], [8, 8], [14, 8]] : kind === "column" ? [[8, 2], [8, 8], [8, 14]]
        : [[4, 4], [12, 4], [4, 12], [12, 12]];
      const size = kind === "grid" ? 6 : 5;
      for (const [x, y] of cells) draw(s, "rect", { x, y, width: size, height: size, rx: 1.3, fill: "currentColor", stroke: "none" });
    };
  },
  /**
   * Text lines aligned left, centred or right.
   * @param {string} where
   * @returns {ArtFn}
   */
  textAlign(where) {
    return (parent) => {
      const s = sheet(parent, 22, 22);
      [[16, 5], [11, 9.5], [14, 14], [9, 18.5]].forEach(([len, y]) => {
        const x = where === "center" ? 11 - len / 2 : where === "right" ? 19 - len : 3;
        draw(s, "path", { d: `M${x} ${y} H${x + len}`, "stroke-width": 1.7 });
      });
    };
  },
  /**
   * A filled dot sized for a stroke of the given width.
   * @param {number} width
   * @returns {ArtFn}
   */
  dot(width) {
    return (parent) => {
      const s = sheet(parent, 22, 22);
      draw(s, "circle", { cx: 11, cy: 11, r: Math.max(1, Math.min(9, width / 2 + 0.5)), fill: "currentColor", stroke: "none" });
    };
  },
  /**
   * A card shape: rectangle, small or large rounded corners, pill, underline, or the theme default.
   * @param {string} kind
   * @returns {ArtFn}
   */
  shape(kind) {
    return (parent) => {
      const s = sheet(parent);
      /** @type {number} */
      const rx = { rect: 0.5, "rounded-sm": 2.5, rounded: 4.5, pill: 7 }[kind] ?? 0;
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
  /**
   * A card outline at one of three sizes.
   * @param {number} level
   * @returns {ArtFn}
   */
  scale(level) {
    return (parent) => {
      const s = sheet(parent);
      const w = [12, 16, 21][level], h = [7, 9, 12][level];
      draw(s, "rect", { x: 14 - w / 2, y: 10 - h / 2, width: w, height: h, rx: 2.5, "stroke-width": 1.5 });
      draw(s, "path", { d: `M${14 - w / 2 + 3} 10 H${14 + w / 2 - 3}`, opacity: 0.6 });
    };
  },
  /**
   * A text glyph with optional CSS style overrides.
   * @param {string} text
   * @param {Partial<CSSStyleDeclaration>} [style]
   * @returns {ArtFn}
   */
  glyph(text, style = {}) {
    return (parent) => {
      const span = el(parent, "span", "fc-option-glyph", text);
      Object.assign(span.style, style);
    };
  },
  /**
   * Two overlapping cards; front picks which one sits on top.
   * @param {boolean} front
   * @returns {ArtFn}
   */
  layer(front) {
    return (parent) => {
      const s = sheet(parent, 22, 22);
      const back = { x: 3, y: 3, width: 11, height: 11, rx: 2 };
      const top = { x: 8, y: 8, width: 11, height: 11, rx: 2 };
      const [under, over] = front ? [back, top] : [top, back];
      draw(s, "rect", { ...under, opacity: 0.5, "stroke-dasharray": "2 1.8" });
      draw(s, "rect", { ...over, fill: "currentColor", "fill-opacity": 0.85, stroke: "currentColor" });
    };
  },
  /**
   * A filled square taking the given fraction of the sheet.
   * @param {number} fraction
   * @returns {ArtFn}
   */
  size(fraction) {
    return (parent) => {
      const s = sheet(parent, 22, 22);
      draw(s, "rect", { x: 2.5, y: 2.5, width: 17, height: 17, rx: 2, "stroke-dasharray": "2 2", opacity: 0.4 });
      const side = Math.max(4, 17 * fraction);
      draw(s, "rect", { x: 2.5, y: 19.5 - side, width: side, height: side, rx: 2, fill: "currentColor", "fill-opacity": 0.18, "stroke-width": 1.5 });
    };
  },
  /**
   * A locked (diagonal) or free aspect marker.
   * @param {boolean} locked
   * @returns {ArtFn}
   */
  ratio(locked) {
    return (parent) => {
      const s = sheet(parent, 22, 22);
      draw(s, "rect", { x: 3, y: 6, width: 16, height: 10, rx: 2, "stroke-width": 1.5 });
      if (locked) draw(s, "path", { d: "M3 16 L19 6", opacity: 0.55, "stroke-dasharray": "2 2" });
      else draw(s, "path", { d: "M19 11 H21 M11 16 V18.5 M16.5 16 L20 19", opacity: 0.6 });
    };
  },
  /**
   * A shape and its mirror image across a dashed axis ('h' mirrors left to right, 'v' top to bottom).
   * @param {string} axis
   * @returns {ArtFn}
   */
  flip(axis) {
    return (parent) => {
      const s = sheet(parent, 22, 22);
      const g = draw(s, "g", axis === "v" ? { transform: "rotate(90 11 11)" } : {});
      draw(g, "path", { d: "M11 3 V19", "stroke-dasharray": "1.6 2", opacity: 0.6, "stroke-width": 1.2 });
      draw(g, "path", { d: "M8.5 6 L3 16 H8.5 Z", fill: "currentColor", stroke: "none" });
      draw(g, "path", { d: "M13.5 6 L19 16 H13.5 Z", "stroke-width": 1.3 });
    };
  },
  /**
   * A frame of the given width:height, or free corners for no fixed proportions.
   * @param {number} width
   * @param {number} height
   * @returns {ArtFn}
   */
  aspect(width, height) {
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
  /**
   * A corner arc of the given radius.
   * @param {number} r
   * @returns {ArtFn}
   */
  radius(r) {
    return (parent) => {
      const s = sheet(parent, 22, 22);
      draw(s, "path", { d: `M4 19 V${4 + r} ${r ? `Q4 4 ${4 + r} 4` : ""} H19`, "stroke-width": 1.8 });
    };
  },
  /**
   * A card with a soft shadow at one of two depths.
   * @param {number} level
   * @returns {ArtFn}
   */
  shadow(level) {
    return (parent) => {
      const s = sheet(parent, 22, 22);
      if (level) draw(s, "rect", { x: 5 + level, y: 6 + level * 1.5, width: 13, height: 11, rx: 2.5,
        fill: "currentColor", stroke: "none", opacity: level === 1 ? 0.22 : 0.32 });
      draw(s, "rect", { x: 4, y: 4, width: 13, height: 11, rx: 2.5, fill: "var(--background-primary, #fff)", "stroke-width": 1.4 });
    };
  },
  /**
   * A card with or without its caption strip.
   * @param {boolean} shown
   * @returns {ArtFn}
   */
  caption(shown) {
    return (parent) => {
      const s = sheet(parent, 22, 22);
      draw(s, "rect", { x: 3, y: shown ? 7 : 3, width: 16, height: shown ? 12 : 16, rx: 2, "stroke-width": 1.4 });
      draw(s, "path", { d: `M5.5 ${shown ? 16 : 16} L9.5 ${shown ? 12 : 11} L12.5 ${shown ? 14 : 13.5} L16.5 ${shown ? 10.5 : 8.5}`, "stroke-width": 1.3, opacity: 0.7 });
      if (shown) draw(s, "path", { d: "M3 3.5 H12", "stroke-width": 1.8 });
    };
  },
  /**
   * A dots or lines grid over a faint card.
   * @param {string} kind
   * @returns {ArtFn}
   */
  grid(kind) {
    return (parent) => {
      const s = sheet(parent, 22, 22);
      draw(s, "rect", { x: 2.5, y: 2.5, width: 17, height: 17, rx: 3, opacity: 0.35 });
      if (kind === "dots") for (const x of [7, 11, 15]) for (const y of [7, 11, 15])
        draw(s, "circle", { cx: x, cy: y, r: 0.95, fill: "currentColor", stroke: "none" });
      if (kind === "lines") draw(s, "path", { d: "M8.2 3 V19 M13.8 3 V19 M3 8.2 H19 M3 13.8 H19", "stroke-width": 0.9, opacity: 0.8 });
    };
  },
  /**
   * The 边框连线点 setting: a card, and (on) a point on its edge with a line leaving it.
   * @param {boolean} drop
   * @returns {ArtFn}
   */
  emptyText(drop) {
    return (parent) => {
      const s = sheet(parent, 22, 22);
      draw(s, "rect", { x: 3.5, y: 5, width: 15, height: 12, rx: 2.4, "stroke-width": 1.3, ...(drop ? { "stroke-dasharray": "2 2", opacity: 0.55 } : {}) });
      if (drop) draw(s, "path", { d: "M8 8.5 L14 13.5 M14 8.5 L8 13.5", "stroke-width": 1.3 });
      else draw(s, "path", { d: "M7 11 H8", "stroke-width": 1.6 });
    };
  },
  /**
   * A card, and (on) a connector point appearing on its edge.
   * @param {boolean} on
   * @returns {ArtFn}
   */
  connectHover(on) {
    return (parent) => {
      const s = sheet(parent, 22, 22);
      draw(s, "rect", { x: 2.5, y: 5.5, width: 11, height: 11, rx: 2.2, "stroke-width": 1.3 });
      if (on) {
        draw(s, "path", { d: "M14.6 11 C17 11 17.5 7.5 20 7.5", "stroke-width": 1.2, opacity: 0.7 });
        draw(s, "circle", { cx: 13.5, cy: 11, r: 2, fill: "var(--background-primary)", "stroke-width": 1.4 });
      }
    };
  },
  /**
   * Grid dots with a snapped or free-floating square.
   * @param {boolean} on
   * @returns {ArtFn}
   */
  snap(on) {
    return (parent) => {
      const s = sheet(parent, 22, 22);
      for (const x of [4, 11, 18]) for (const y of [4, 11, 18])
        draw(s, "circle", { cx: x, cy: y, r: 0.9, fill: "currentColor", stroke: "none", opacity: 0.45 });
      if (on) draw(s, "rect", { x: 4, y: 4, width: 7, height: 7, rx: 1.4, fill: "currentColor", "fill-opacity": 0.85, "stroke-width": 1.2 });
      else draw(s, "rect", { x: 6.5, y: 8, width: 7, height: 7, rx: 1.4, "stroke-width": 1.3 });
    };
  },
  /**
   * A dashed container with two text lines.
   * @returns {ArtFn}
   */
  boundary() {
    return (parent) => {
      const s = sheet(parent, 22, 22);
      draw(s, "rect", { x: 2.5, y: 4, width: 17, height: 14, rx: 3.5, "stroke-dasharray": "3 2", "stroke-width": 1.3 });
      draw(s, "rect", { x: 6, y: 7.5, width: 10, height: 3, rx: 1, fill: "currentColor", stroke: "none", opacity: 0.55 });
      draw(s, "rect", { x: 6, y: 12, width: 7, height: 3, rx: 1, fill: "currentColor", stroke: "none", opacity: 0.55 });
    };
  },
  /**
   * A mind-map summary: three bars, a brace, and a summary node.
   * @returns {ArtFn}
   */
  summary() {
    return (parent) => {
      const s = sheet(parent, 22, 22);
      for (const y of [3.5, 9.5, 15.5]) draw(s, "rect", { x: 2, y, width: 7, height: 3, rx: 1, fill: "currentColor", stroke: "none", opacity: 0.55 });
      draw(s, "path", { d: "M11 3.5 C13 3.5 11 11 14 11 C11 11 13 18.5 11 18.5", "stroke-width": 1.4 });
      draw(s, "rect", { x: 15.5, y: 8.5, width: 5, height: 5, rx: 1.2, "stroke-width": 1.3 });
    };
  },
  /**
   * A container, tinted or not.
   * @param {boolean} on
   * @returns {ArtFn}
   */
  tint(on) {
    return (parent) => {
      const s = sheet(parent, 22, 22);
      draw(s, "rect", { x: 3, y: 4, width: 16, height: 14, rx: 3.5, "stroke-dasharray": "3 2", "stroke-width": 1.3,
        ...(on ? { fill: "currentColor", "fill-opacity": 0.16 } : {}) });
    };
  },
  /**
   * Three rows with one grown, shrunk or moved across a dashed span.
   * @param {string} kind
   * @returns {ArtFn}
   */
  span(kind) {
    return (parent) => {
      const s = sheet(parent, 22, 22);
      /** @type {number[]} */
      const covered = { "grow-start": [0, 2], "grow-end": [0, 2], "shrink-start": [1, 2], "shrink-end": [0, 1] }[kind] ?? [0, 2];
      /** @type {number} */
      const changed = { "grow-start": 0, "grow-end": 2, "shrink-start": 0, "shrink-end": 2 }[kind] ?? 2;
      const grows = kind.startsWith("grow");
      [3, 9, 15].forEach((y, i) => draw(s, "rect", {
        x: 5, y: y + 0.5, width: 12, height: 3.5, rx: 1, stroke: "none",
        fill: "currentColor", opacity: i === changed ? (grows ? 0.95 : 0.2) : 0.5,
      }));
      const top = [3, 9, 15][covered[0]] - 1.2, bottom = [3, 9, 15][covered[1]] + 5.2;
      draw(s, "rect", { x: 2.5, y: top, width: 17, height: bottom - top, rx: 2.5, "stroke-dasharray": "2.5 1.8", "stroke-width": 1.1 });
    };
  },
  /**
   * A miniature of a card kind, or a crossed-out card for "create nothing".
   * @param {string} kind
   * @returns {ArtFn}
   */
  card(kind) {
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
  /**
   * Dragging the blank board: a selection box, or a hand that pans.
   * @param {string} mode
   * @returns {ArtFn}
   */
  blankDrag(mode) {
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
  /**
   * A grid spacing: two cells drawn at that pitch.
   * @param {number} size
   * @returns {ArtFn}
   */
  pitch(size) {
    return (parent) => {
      const s = sheet(parent, 28, 22);
      const step = Math.max(4, Math.min(11, size / 3));
      for (let x = 14 - step; x <= 14 + step + 0.1; x += step)
        for (let y = 11 - step; y <= 11 + step + 0.1; y += step)
          draw(s, "circle", { cx: x, cy: y, r: 1, fill: "currentColor", stroke: "none" });
    };
  },
  /**
   * A circle split into light and dark halves.
   * @returns {ArtFn}
   */
  themeDefault() {
    return (parent) => {
      const s = sheet(parent, 22, 22);
      draw(s, "circle", { cx: 11, cy: 11, r: 7 });
      draw(s, "path", { d: "M11 4 A7 7 0 0 1 11 18 Z", fill: "currentColor", stroke: "none" });
    };
  },
};

// ── toolbar icons ──────────────────────────────────────────
// One drawn set for the toolbars, menus and settings: a 24-unit grid, 1.5 strokes with round ends,
// and cards drawn as small cards, like the samples of the settings page.

const CARD = { x: 3.5, y: 4.5, width: 17, height: 15, rx: 3 };
// A soft fill marks what sets each kind apart (a header row, a folded corner, a lead topic…).
const TINT = { fill: "currentColor", "fill-opacity": 0.22, stroke: "none" };
// Full-height marks share a 17-unit box centred on (12,12).
/**
 * The shared calendar header: a rounded frame with a tinted header band.
 * @param {SVGElement} s
 */
function calendarFrame(s) {
  draw(s, "rect", { x: 3.5, y: 5.5, width: 17, height: 15, rx: 2.8 });
  draw(s, "path", { d: "M3.5 8.3 A2.8 2.8 0 0 1 6.3 5.5 H17.7 A2.8 2.8 0 0 1 20.5 8.3 V10 H3.5 Z", ...TINT });
  draw(s, "path", { d: "M3.5 10 H20.5 M8 3.5 V7 M16 3.5 V7" });
}
/**
 * An open or closed padlock.
 * @param {SVGElement} s
 * @param {boolean} open
 */
function padlock(s, open) {
  draw(s, "path", { d: "M7.5 10.5 V8 A4.5 4.5 0 0 1 16.5 8" + (open ? "" : " V10.5") });
  draw(s, "rect", { x: 4.5, y: 10.5, width: 15, height: 10, rx: 2.6, fill: "currentColor", "fill-opacity": .12 });
  draw(s, "path", { d: "M12 14.5 V16.5" });
}
/**
 * Draws one toolbar icon into a fresh 24-unit svg.
 * @typedef {(s: SVGElement) => void} IconFn
 */

/** @type {Record<string, IconFn>} */
const icons = {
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
    // Three narrow lanes with clear air between them.
    draw(s, "rect", { x: 3.5, y: 4.5, width: 3.4, height: 15, rx: 1.3, fill: "currentColor", "fill-opacity": 0.2 });
    draw(s, "rect", { x: 10.3, y: 4.5, width: 3.4, height: 10.5, rx: 1.3 });
    draw(s, "rect", { x: 17.1, y: 4.5, width: 3.4, height: 7, rx: 1.3 });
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
  // The built-in canvas: a board holding two cards, big enough to read at header size.
  "fc-native": (s) => {
    draw(s, "rect", { x: 3.5, y: 4.5, width: 17, height: 15, rx: 3 });
    draw(s, "rect", { x: 6.5, y: 7.5, width: 5.5, height: 4.5, rx: 1.2, fill: "currentColor", "fill-opacity": 0.3 });
    draw(s, "rect", { x: 12, y: 12, width: 5.5, height: 4.5, rx: 1.2 });
  },
  "fc-more": (s) => {
    for (const x of [6, 12, 18]) draw(s, "circle", { cx: x, cy: 12, r: 1.5, fill: "currentColor", stroke: "none" });
  },
};
// The same hand for the card toolbars and menus, under the names the code already asks for.
const T = TINT;
Object.assign(icons, /** @type {Record<string, IconFn>} */ ({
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
  // 卡片颜色: a painter's palette, its wells in different strengths.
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
}));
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
// 背景: a board whose lower half is a wash of colour, its grid dotted over the top.
icons["fc-background"] = (s) => {
  draw(s, "rect", { x: 3.5, y: 4.5, width: 17, height: 15, rx: 3 });
  draw(s, "path", { d: "M3.5 12.5 C7 10.5 9.5 14.5 13 12.5 C15.8 10.9 18 11.4 20.5 12.5 V16.5 A3 3 0 0 1 17.5 19.5 H6.5 A3 3 0 0 1 3.5 16.5 Z", ...TINT });
  for (const x of [8, 12, 16]) draw(s, "circle", { cx: x, cy: 8.5, r: 1.1, fill: "currentColor", stroke: "none" });
};
icons["fc-duplicate"] = (s) => {
  draw(s, "rect", { x: 3.5, y: 3.5, width: 11, height: 11, rx: 2, opacity: 0.55 });
  draw(s, "rect", { x: 9.5, y: 9.5, width: 11, height: 11, rx: 2, fill: "var(--background-primary)" });
  draw(s, "rect", { x: 9.5, y: 9.5, width: 11, height: 11, rx: 2, ...TINT });
  draw(s, "path", { d: "M15 12.5 V17.5 M12.5 15 H17.5", "stroke-width": 1.4 });
};

/**
 * Card kinds, file and link cards to their icons.
 * @type {Record<string, string>}
 */
const cardIcons = {
  text: "fc-text", note: "fc-note", sticky: "fc-sticky", callout: "fc-callout", checklist: "fc-checklist",
  table: "fc-table", mindmap: "fc-mindmap", kanban: "fc-kanban", calendar: "fc-calendar", column: "fc-column",
  swatch: "fc-swatch", file: "fc-file", link: "fc-link", group: "fc-group", drawing: "fc-pen",
};

/**
 * Draws one of the toolbar icons into parent (an svg.svg-icon); false for unknown names.
 * @param {Element} parent
 * @param {string} name
 * @returns {boolean}
 */
function drawIcon(parent, name) {
  const paint = icons[name];
  if (!paint) return false;
  const s = draw(parent, "svg", {
    viewBox: "0 0 24 24", class: "svg-icon fc-icon", "aria-hidden": "true",
    fill: "none", stroke: "currentColor", "stroke-width": 1.5, "stroke-linecap": "round", "stroke-linejoin": "round",
  });
  paint(s);
  return true;
}

export { optionStrip, art, drawIcon, cardIcons };
