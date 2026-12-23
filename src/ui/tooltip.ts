/**
 * The plugin's one hover tip, on the canvas and in the settings. Obsidian's own (from aria-label) is
 * off in both (--no-tooltip), and nothing carries a native `title`, so no other tip can show beside it.
 *
 * One rule everywhere, bars, menus, cards and settings alike:
 * - A button whose aria-label is not already written on it shows that label. A key in `data-key`
 *   follows it, or shows alone when the name is written on the button.
 * - What is not a button (topics, lines, edges to drag, text) shows none: its cursor and look say it.
 *
 * `data-fc-tip` is for the rest: its value is other words for the tip, or, when empty, asks for the
 * label of something that is not a button. "off" is for a button whose label only repeats its row.
 * With `data-fc-tip-clipped`, the words show only while the element's own text is cut off.
 */
import type { ViewDocument } from "../types/host.ts";

type Side = "top" | "bottom" | "left" | "right";
type Box = Pick<DOMRect, "left" | "top" | "right" | "bottom" | "width" | "height">;

const DELAY = 450;
/** Moving on to another control this soon after a tip shows the next one at once. */
const WARM = 300;
const GAP = 6;
const MARGIN = 4;
const CANDIDATES = "[data-fc-tip], button";
const OPPOSITE: Record<Side, Side> = { top: "bottom", bottom: "top", left: "right", right: "left" };

/** What makes a host's tips cover a panel mounted outside it. */
const watchers = new WeakMap<Element, (panel: HTMLElement) => void>();

/** Lets the board that `owner` is on show the tips of a panel mounted outside it. */
function adoptTips(panel: HTMLElement, owner: Element) {
  for (let el: Element | null = owner; el; el = el.parentElement) {
    const watch = watchers.get(el);
    if (watch) return watch(panel);
  }
}

const plain = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, " ").trim();

/** Whether text of this element, or of a child, ends in an ellipsis. Handles that stick out do not count. */
function clipped(el: HTMLElement) {
  const win = (el.ownerDocument as ViewDocument).defaultView;
  return [el, ...Array.from(el.children)].some((part) => part.scrollWidth > part.clientWidth
    && win.getComputedStyle(part).textOverflow === "ellipsis");
}

/** What the tip of a control says, or null when it needs none. */
function tipOf(el: HTMLElement): { text: string, key: string } | null {
  const own = el.dataset.fcTip;
  if (own === "off") return null;
  if (own !== undefined) {
    if (el.dataset.fcTipClipped !== undefined) return own && clipped(el) ? { text: own, key: "" } : null;
    const text = own || plain(el.getAttribute("aria-label"));
    return text ? { text, key: el.dataset.key ?? "" } : null;
  }
  const key = el.dataset.key ?? "";
  const label = plain(el.getAttribute("aria-label"));
  // innerText leaves out hidden labels, such as a compact tool's.
  const text = label && !plain(el.innerText).includes(label) ? label : "";
  return text || key ? { text, key } : null;
}

/** Where a tip of this size goes: on `side` of `edge`, on the other side when there is no room. */
function placeTip(anchor: Box, edge: Box, size: { width: number, height: number }, side: Side, room: { width: number, height: number }) {
  const fits: Record<Side, boolean> = {
    top: edge.top - GAP - size.height >= MARGIN,
    bottom: edge.bottom + GAP + size.height <= room.height - MARGIN,
    left: edge.left - GAP - size.width >= MARGIN,
    right: edge.right + GAP + size.width <= room.width - MARGIN,
  };
  const at = !fits[side] && fits[OPPOSITE[side]] ? OPPOSITE[side] : side;
  const x = at === "left" ? edge.left - GAP - size.width : at === "right" ? edge.right + GAP
    : anchor.left + (anchor.width - size.width) / 2;
  const y = at === "top" ? edge.top - GAP - size.height : at === "bottom" ? edge.bottom + GAP
    : anchor.top + (anchor.height - size.height) / 2;
  return {
    side: at,
    left: Math.max(MARGIN, Math.min(room.width - size.width - MARGIN, x)),
    top: Math.max(MARGIN, Math.min(room.height - size.height - MARGIN, y)),
  };
}

interface TipOptions {
  signal: AbortSignal;
  /** The open menu, if any: while it is open only its own controls show tips. */
  menu?: () => Element | null | undefined;
  /** True while presses on the canvas draw, place or connect: its cards show no tips then. */
  busy?: () => boolean;
}

/**
 * Shows the tips of everything in `host` and of the panels adopted for it. Returns what hides them.
 * It listens on the host, not its document: Obsidian moves the settings to a window of their own
 * after they are drawn, and the listeners have to go along.
 */
function mountTooltips(host: HTMLElement, { signal, menu, busy }: TipOptions): () => void {
  const view = () => (host.ownerDocument as ViewDocument).defaultView;
  let cancel: (() => void) | null = null; // Takes back the tip that is due.
  let current: HTMLElement | null = null; // The control under the pointer.
  let tip: HTMLElement | null = null;
  let hiddenAt = -Infinity;

  const hide = () => {
    cancel?.();
    cancel = null;
    if (!tip) return;
    tip.remove();
    tip = null;
    hiddenAt = Date.now();
  };
  // A press, a key or a scroll puts the tip away; it stays away until the pointer leaves the control.
  const dismiss = () => {
    hide();
    hiddenAt = -Infinity;
  };
  const show = (el: HTMLElement) => {
    hide();
    // A control can go, or hide, between the pointer's arrival and its tip.
    const says = el.getClientRects().length ? tipOf(el) : null;
    if (!says) return;
    tip = host.createDiv({ cls: "fc-tooltip" });
    // The control's own name already says this to a screen reader.
    tip.setAttribute("aria-hidden", "true");
    if (says.text) tip.createSpan({ cls: "fc-tooltip-text", text: says.text });
    if (says.key) tip.createSpan({ cls: "fc-tooltip-key", text: says.key });
    // The top layer keeps it above bars that are popovers themselves, and unclipped by the pane.
    if (tip.showPopover) {
      tip.setAttribute("popover", "manual");
      tip.showPopover();
    }
    const win = view();
    win.addEventListener("blur", dismiss, { signal, once: true });
    const rail = el.closest<HTMLElement>(".fc-tools");
    const side = rail ? OPPOSITE[(rail.dataset.side || "right") as Side] : "top";
    // Beside the rail's own edge, not the button's, so every tip sits the same small gap away.
    const anchor = el.getBoundingClientRect();
    const place = placeTip(anchor, rail?.getBoundingClientRect() ?? anchor, tip.getBoundingClientRect(), side,
      { width: win.innerWidth, height: win.innerHeight });
    tip.style.left = place.left + "px";
    tip.style.top = place.top + "px";
    tip.dataset.side = place.side;
  };
  const watch = (root: HTMLElement) => {
    root.addEventListener("pointerover", (event) => {
      const found = (event.target as Element | null)?.closest?.<HTMLElement>(CANDIDATES) ?? null;
      const el = found && root.contains(found) ? found : null;
      if (el === current) return;
      hide();
      current = el;
      if (!el || event.pointerType === "touch" || event.buttons) return;
      // The menu a button opened says enough. A branch's fold button is "expanded" without a menu.
      if (el.getAttribute("aria-expanded") === "true" && !el.classList.contains("folio-map-toggle")) return;
      const open = menu?.();
      if (open && !open.contains(el)) return;
      if (busy?.() && el.closest(".fc-world")) return;
      if (Date.now() - hiddenAt < WARM) return show(el);
      const win = view(), timer = win.setTimeout(() => show(el), DELAY);
      cancel = () => win.clearTimeout(timer);
    }, { signal });
    root.addEventListener("pointerout", (event) => {
      if (root.contains(event.relatedTarget as Node | null)) return; // The next pointerover's.
      hide();
      current = null;
    }, { signal });
    for (const type of ["pointerdown", "wheel", "keydown"])
      root.addEventListener(type, dismiss, { signal, capture: true, passive: true });
  };
  watch(host);
  watchers.set(host, watch);
  signal.addEventListener("abort", hide);
  return dismiss;
}

export { adoptTips, mountTooltips, placeTip };
