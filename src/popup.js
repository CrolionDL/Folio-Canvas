"use strict";

function positionPopup(panel, anchor, { within, side = "below", relativeTo, gap = 6, preferredRoom } = {}) {
  const win = panel.ownerDocument.defaultView;
  const bounds = within?.getBoundingClientRect();
  const left = Math.max(0, bounds?.left ?? 0) + 6;
  const right = Math.min(win.innerWidth, bounds?.right ?? win.innerWidth) - 6;
  const top = Math.max(0, bounds?.top ?? 0) + 6;
  const bottom = Math.min(win.innerHeight, bounds?.bottom ?? win.innerHeight) - 6;
  const rect = anchor.getBoundingClientRect?.() || anchor;
  const origin = relativeTo?.getBoundingClientRect();
  panel.style.maxWidth = Math.max(0, right - left) + "px";
  panel.style.maxHeight = Math.max(0, bottom - top) + "px";
  const clamp = (value, min, max) => Math.max(min, Math.min(value, max));
  let x;
  let y;
  if (side === "left" || side === "right") {
    x = side === "left" ? rect.left - gap - panel.offsetWidth : rect.right + gap;
    y = rect.top;
  } else {
    const above = Math.max(0, rect.top - gap - top);
    const below = Math.max(0, bottom - rect.bottom - gap);
    const height = panel.offsetHeight;
    const preferAbove = side === "above";
    const needed = Math.min(height, preferredRoom ?? height);
    const up = preferAbove ? needed <= above || above >= below : needed > below && above > below;
    panel.style.maxHeight = Math.max(Math.min(bottom - top, 44), up ? above : below) + "px";
    x = rect.left;
    y = up ? rect.top - gap - panel.offsetHeight : rect.bottom + gap;
  }
  panel.style.left = clamp(x, left, right - panel.offsetWidth) - (origin?.left ?? 0) + "px";
  panel.style.top = clamp(y, top, bottom - panel.offsetHeight) - (origin?.top ?? 0) + "px";
}

function showFloating(panel) {
  if (!panel.showPopover) return;
  panel.setAttribute("popover", "manual");
  panel.showPopover();
}

module.exports = { positionPopup, showFloating };
