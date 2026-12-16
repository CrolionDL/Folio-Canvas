const SVG = "http://www.w3.org/2000/svg";

/** Creates an HTML element, sets its class and text, and appends it to parent. */
function el<T extends keyof HTMLElementTagNameMap = "div">(parent: Element, tag: T, className?: string | null, text?: string): HTMLElementTagNameMap[T] {
  return parent.createEl(tag, { cls: className || undefined, text });
}

/** Creates an SVG element, sets its attributes, and appends it to parent. */
function draw(parent: Element, tag: string, attributes: SvgAttrs = {}): SVGElement {
  const node = parent.ownerDocument.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
  parent.append(node);
  return node;
}

/** An empty sample sheet with the shared option-art styling. */
function sheet(parent: Element, width: number = 28, height: number = 20): SVGElement {
  return draw(parent, "svg", {
    viewBox: `0 0 ${width} ${height}`, width, height, "aria-hidden": "true", class: "fc-option-art",
    fill: "none", stroke: "currentColor", "stroke-linecap": "round", "stroke-linejoin": "round",
  });
}

/** SVG attributes for draw(): numbers and booleans are stringified onto the element. */
export type SvgAttrs = Record<string, string | number | boolean>;

export { el, draw, sheet };
