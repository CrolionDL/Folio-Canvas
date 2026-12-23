import { el } from "./elements.ts";

/** True when both values stringify to the same text. */
const same = (a: string | number | boolean | undefined, b: string | number | boolean | undefined): boolean => String(a ?? "") === String(b ?? "");

/** One choice in an option strip: the value it stands for, its tooltip label, and the sample drawn for it. */
export interface StripOption<Value extends string | number | boolean = string> {
  value: Value;
  label: string;
  art?: (parent: HTMLElement) => void;
  text?: string;
  style?: Partial<CSSStyleDeclaration>;
}

/** The labelled row of drawn choices built by {@link optionStrip}. */
export interface StripConfig<Value extends string | number | boolean = string> {
  title?: string;
  field?: string;
  options: Array<StripOption<Value>>;
  value?: Value;
  onChange: (value: Value, option: StripOption<Value>) => boolean | void;
  wrap?: boolean;
  compact?: boolean;
  tiles?: boolean;
}

/** The strip element optionStrip returns: the div it builds, plus its current value as a string. */
type OptionStripElement = HTMLDivElement & { readonly value: string };

/**
 * A labelled row of drawn choices.
 * options: [{ value, label, art?(svgParent, doc) , text? }]
 * Returns the strip element; `strip.value` reads the current choice.
 */
function optionStrip<Value extends string | number | boolean = string>(parent: Element, { title, field, options, value, onChange, wrap = false, compact = false, tiles = false }: StripConfig<Value>): OptionStripElement {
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
  const buttons: Array<{ button: HTMLButtonElement, option: StripOption<Value> }> = [];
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
    button.setAttribute("aria-label", option.label); // Also its hover tip when no text is drawn (see tooltip.ts).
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
    const keys: Record<string, number> = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 };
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
  return (strip as OptionStripElement);
}

export { optionStrip };
