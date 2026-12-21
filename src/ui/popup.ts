import type { ViewWindow } from "../types/host.ts";
export type PopupAnchor = {
  left: number;
  top: number;
  right?: number;
  bottom: number;
  getBoundingClientRect?: () => DOMRect;
} | HTMLElement;
type PopupOptions = {
  within?: Element | null;
  side?: string;
  relativeTo?: Element | null;
  gap?: number;
  preferredRoom?: number;
  avoid?: Pick<DOMRect, "left" | "right" | "top" | "bottom">;
};

/**
 * Places `panel` beside `anchor`: to `side` when given, else above or below by where there is
 * room, clamped inside `within`.
 */
function positionPopup(panel: HTMLElement, anchor: PopupAnchor, { within, side = "below", relativeTo, gap = 6, preferredRoom, avoid }: PopupOptions = {}) {
  const win = (panel.ownerDocument.defaultView as ViewWindow);
  const bounds = within?.getBoundingClientRect();
  const left = Math.max(0, bounds?.left ?? 0) + 6;
  const right = Math.min(win.innerWidth, bounds?.right ?? win.innerWidth) - 6;
  const top = Math.max(0, bounds?.top ?? 0) + 6;
  const bottom = Math.min(win.innerHeight, bounds?.bottom ?? win.innerHeight) - 6;
  const rect = anchor.getBoundingClientRect?.() || (anchor as Pick<DOMRect, "left" | "top" | "bottom"> & {right?: number});
  const anchorBottom = rect.bottom ?? rect.top;
  const origin = relativeTo?.getBoundingClientRect();
  panel.style.maxWidth = Math.max(0, right - left) + "px";
  panel.style.maxHeight = Math.max(0, bottom - top) + "px";
  const clamp: (value: number, min: number, max: number) => number = (value, min, max) => Math.max(min, Math.min(value, max));
  let x;
  let y;
  if (avoid) {
    panel.classList.remove("is-constrained-width");
    const width = panel.offsetWidth;
    const height = panel.offsetHeight;
    const strips = {
      above: { left, right, top, bottom: Math.min(bottom, Math.min(avoid.top, rect.top) - gap) },
      below: { left, right, top: Math.max(top, Math.max(avoid.bottom, anchorBottom) + gap), bottom },
      left: { left, right: Math.min(right, avoid.left - gap), top, bottom },
      right: { left: Math.max(left, avoid.right + gap), right, top, bottom },
    };
    const order: Array<keyof typeof strips> = ["above", "below", "left", "right"];
    if (side in strips) order.unshift(...order.splice(order.indexOf(side as keyof typeof strips), 1));
    const candidates = order.map(direction => {
      const area = strips[direction];
      const w = Math.floor(area.right - area.left);
      const h = Math.floor(area.bottom - area.top);
      return { area, direction, w, h, shown: Math.min(width, w) * Math.min(height, h) };
    }).filter(({ w, h }) => w >= Math.min(width, 96) && h >= Math.min(height, 52));
    const fit = candidates.find(({ w, h }) => w >= width && h >= height)
      ?? candidates.reduce<typeof candidates[number] | undefined>((best, next) => !best || next.shown > best.shown ? next : best, undefined);
    if (fit) {
      const { area, direction, w, h } = fit;
      panel.style.maxWidth = w + "px";
      panel.style.maxHeight = h + "px";
      panel.classList.toggle("is-constrained-width", w < width);
      x = direction === "left" ? area.right - panel.offsetWidth : direction === "right" ? area.left : rect.left;
      y = direction === "above" ? area.bottom - panel.offsetHeight : direction === "below" ? area.top : rect.top;
      panel.style.left = clamp(x, area.left, area.right - panel.offsetWidth) - (origin?.left ?? 0) + "px";
      panel.style.top = clamp(y, area.top, area.bottom - panel.offsetHeight) - (origin?.top ?? 0) + "px";
      return;
    }
  }
  if (side === "left" || side === "right") {
    x = side === "left" ? rect.left - gap - panel.offsetWidth : (rect.right ?? rect.left) + gap;
    y = rect.top;
  } else {
    const above = Math.max(0, rect.top - gap - top);
    const below = Math.max(0, bottom - anchorBottom - gap);
    const height = panel.offsetHeight;
    const preferAbove = side === "above";
    const needed = Math.min(height, preferredRoom ?? height);
    const up = preferAbove ? needed <= above || above >= below : needed > below && above > below;
    panel.style.maxHeight = Math.max(Math.min(bottom - top, 44), up ? above : below) + "px";
    x = rect.left;
    y = up ? rect.top - gap - panel.offsetHeight : anchorBottom + gap;
  }
  panel.style.left = clamp(x, left, right - panel.offsetWidth) - (origin?.left ?? 0) + "px";
  panel.style.top = clamp(y, top, bottom - panel.offsetHeight) - (origin?.top ?? 0) + "px";
}

function showFloating(panel: HTMLElement) {
  if (!panel.showPopover) return;
  panel.setAttribute("popover", "manual");
  panel.showPopover();
}

export { positionPopup, showFloating };
