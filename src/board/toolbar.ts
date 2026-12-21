import { t } from "../i18n/index.ts";
import { type ShapeGeometry as Route } from "../layout/routing.ts";
import type { Point } from "../types/canvas.ts";
import type { PointerLike, ToolCommand } from "../types/card.ts";
import { positionPopup } from "../ui/popup.ts";
import type { Board } from "./board.ts";
import {
  type BuildMenu, type Origin, TIPPED, arrangeCommands, clamp, creationTools, extent, placementType,
  toolIcon, uid,
} from "./common.ts";

/**
 * One tooltip for the board's own buttons: Obsidian's (from aria-label) is turned off on them
 * with --no-tooltip, so a button never shows two, and this one can carry the tool's key.
 * It uses Obsidian's tooltip look and sits on the side away from the toolbar's edge.
 */
export function mountTooltip(board: Board) {
  let timer: number|null = null, shown: HTMLElement | null = null;
  const hide = () => {
    if (timer !== null) window.clearTimeout(timer);
    timer = null;
    shown = null;
    board.tooltipEl?.remove();
    board.tooltipEl = null;
  };
  const show = (button: HTMLElement) => {
    hide();
    const label = button.getAttribute("aria-label");
    if (!label || !button.isConnected) return;
    shown = button;
    const tip = board.dom.body.createDiv({ cls: "tooltip fc-tooltip" });
    tip.createSpan({ text: label });
    if (button.dataset.key) tip.createSpan({ cls: "fc-tooltip-key", text: button.dataset.key });
    const r = button.getBoundingClientRect(), t = tip.getBoundingClientRect();
    const win = board.dom.defaultView;
    const rail = (button.closest(".fc-tools") as HTMLElement);
    const side = rail ? { right: "left", left: "right", top: "bottom", bottom: "top" }[(rail.dataset.side || "right")] : "top";
    let x, y;
    // Beside the rail's own edge, not the button's, so every tip sits the same small gap away.
    const edge = rail?.getBoundingClientRect() || r;
    if (side === "left") { x = edge.left - t.width - 6; y = r.top + r.height / 2 - t.height / 2; }
    else if (side === "right") { x = edge.right + 6; y = r.top + r.height / 2 - t.height / 2; }
    else if (side === "bottom") { x = r.left + r.width / 2 - t.width / 2; y = edge.bottom + 6; }
    else { x = r.left + r.width / 2 - t.width / 2; y = (rail ? edge.top : r.top) - t.height - 6; }
    tip.style.left = Math.max(4, Math.min(win.innerWidth - t.width - 4, x)) + "px";
    tip.style.top = Math.max(4, Math.min(win.innerHeight - t.height - 4, y)) + "px";
    tip.dataset.side = side;
    board.tooltipEl = tip;
  };
  board.bind(board.host, "pointerover", (e) => {
    const button = (e.target as Element | null)?.closest?.(TIPPED);
    if (!(button instanceof board.dom.defaultView.HTMLElement) || button === shown || !board.host.contains(button)) return;
    // A menu of named choices is open: its words say enough.
    if (e.pointerType === "touch" || button.getAttribute("aria-expanded") === "true" || board.popover) return;
    hide();
    timer = window.setTimeout(() => show(button), 450);
  });
  board.bind(board.host, "pointerout", (e) => {
    const button = (e.target as Element | null)?.closest?.(TIPPED);
    if (button && !button.contains((e.relatedTarget as Node | null))) hide();
  });
  board.bind(board.host, "pointerdown", hide, { capture: true });
  board.bind(board.host, "wheel", hide, { capture: true, passive: true });
  board.hideTooltip = hide;
}

export function mountToolbar(board: Board) {
  const create = board.toolbar.createDiv({ cls: "fc-tool-section fc-tools-create" });
  const structure = board.toolbar.createDiv({ cls: "fc-tool-section fc-tools-structure" });
  const creationButtons: Map<string, HTMLButtonElement> = new Map();
  for (const [kind, label, icon] of creationTools()) {
    const picks = kind === "file" || kind === "link";
    const button = board.addTool(create, {
      label, icon, compact: true, run: (anchor, e) => {
        void board.createFromTool(kind, e?.detail ? { label, anchor } : undefined);
      },
    });
    creationButtons.set(kind, button);
    board.showToolKey(button, label, kind);
    if (picks) continue;
    button.draggable = true;
    board.bind(button, "dragstart", (e) => {
      if (!e.dataTransfer) return;
      board.startPlacement(kind, label, button, true);
      e.dataTransfer.setData(placementType, kind);
      e.dataTransfer.effectAllowed = "copy";
    });
    board.bind(button, "dragend", () => board.stopPlacement());
  }
  const penButton = board.addTool(structure, {
    label: t("board.pen"), icon: "fc-pen", compact: true, run: () => board.setPenMode(!board.penMode),
  });
  penButton.setAttribute("aria-pressed", "false");
  board.showToolKey(penButton, t("board.pen"), "pen");
  const groupButton = board.addTool(structure, { label: t("board.group"), icon: "fc-group", compact: true, run: (anchor, e) => {
    if (!board.selected.size && e?.detail) board.startPlacement("group", t("board.group"), anchor);
    else board.group();
  } });
  board.showToolKey(groupButton, t("board.group"), "group");
  const connectButton = board.addTool(structure, {
    label: t("board.connection"), icon: "fc-connect", compact: true, run: () => {
      board.setConnectionMode(!board.connecting);
      board.stage.focus({ preventScroll: true });
    },
  });
  connectButton.setAttribute("aria-pressed", "false");
  board.showToolKey(connectButton, t("board.connection"), "connect");
  const moreButton = board.addTool(structure, {
    label: t("board.more"), icon: "fc-more", popup: true, compact: true,
    run: (anchor) => board.menu(anchor),
  });
  const corner = board.stage.createDiv({ cls: "fc-view-controls" });
  const mapPanel = corner.createDiv({ cls: "fc-map-panel" });
  mapPanel.id = "fc-map-" + uid();
  mapPanel.hidden = true;
  const viewTools = corner.createDiv({ cls: "fc-view-tools" });
  viewTools.setAttribute("role", "toolbar");
  viewTools.setAttribute("aria-label", t("board.viewControls"));
  // Zoom first, then fit, then the board's own views and history, each part set off by a rule.
  const part = () => viewTools.createDiv({ cls: "fc-view-group" });
  const zoom = part();
  board.addTool(zoom, { label: t("board.zoomOut"), icon: "minus", compact: true, run: () => board.zoomBy(1 / 1.25) });
  const zoomValue = (board.addTool(zoom, { label: t("board.zoomTo100"), run: () => board.zoomBy(1 / board.camera.z) })
    .querySelector(".fc-tool-label") as HTMLSpanElement);
  zoomValue.classList.add("fc-zoom-value");
  board.addTool(zoom, { label: t("board.zoomIn"), icon: "plus", compact: true, run: () => board.zoomBy(1.25) });
  board.addTool(part(), { label: t("board.fit"), icon: "fc-fit", compact: true, run: () => board.fit() });
  const views = part();
  const minimap = board.addTool(views, {
    label: t("board.minimap"), icon: "fc-minimap", compact: true, run: (anchor) => {
      mapPanel.hidden = !mapPanel.hidden;
      anchor.setAttribute("aria-expanded", String(!mapPanel.hidden));
      if (!mapPanel.hidden) board.map.update();
    },
  });
  minimap.setAttribute("aria-expanded", "false");
  minimap.setAttribute("aria-controls", mapPanel.id);
  board.addTool(views, { label: t("board.searchCanvas"), icon: "fc-search", compact: true, run: () => {
    if (board.searchPanel.hidden) board.openSearch();
    else board.closeSearch();
  } });
  board.addTool(views, {
    label: t("board.background"), icon: "fc-background", compact: true, popup: true,
    run: (anchor) => board.showPopover(anchor, t("board.background"), (el) => board.gridMenu(el)),
  });
  const history = part();
  board.addTool(history, { label: t("board.undo"), icon: "undo-2", compact: true, run: () => board.history(false) });
  board.addTool(history, { label: t("board.redo"), icon: "redo-2", compact: true, run: () => board.history(true) });
  const search = board.mountSearch(corner, viewTools);
  const status = board.stage.createSpan({ cls: "fc-status" });
  status.setAttribute("role", "status");
  const penDock = board.mountPenDock();
  return {
    creationButtons, penButton, groupButton, connectButton, moreButton,
    mapPanel, viewTools, zoomValue, status, penDock, ...search,
  };
}

export function addTool(board: Board, parent: HTMLElement, command: ToolCommand) {
  const { label, icon, compact, danger, popup } = command;
  const button = parent.createEl("button", { type: "button", cls: "fc-tool-button" });
  button.setAttribute("aria-label", label);
  button.classList.toggle("is-compact", !!compact);
  button.classList.toggle("is-danger", !!danger);
  if (popup) {
    button.setAttribute("aria-haspopup", "dialog");
    button.setAttribute("aria-expanded", "false");
  }
  toolIcon(button, icon);
  if (command.pressed !== undefined) button.setAttribute("aria-pressed", String(!!command.pressed));
  button.createSpan({ cls: "fc-tool-label", text: label });
  // A mouse command can act on the current card editor without moving its focus.
  button.addEventListener("pointerdown", (e) => { if (!button.draggable) e.preventDefault(); });
  return board.bindTool(button, command);
}

/** Runs a settings-bound command; false when it does not apply now. */
export function runShortcut(board: Board, id: string) {
  if (id.startsWith("tool-")) return board.useToolKey(id.slice(5)), true;
  if (id === "duplicate") return board.selected.size ? (board.duplicate(), true) : false;
  if (id === "group") return board.selected.size ? (board.group(), true) : false;
  if (id === "ungroup") return board.selected.size ? (board.ungroup(), true) : false;
  if (id === "search") return board.openSearch(), true;
  if (id === "zoom-in") return board.zoomBy(1.25), true;
  if (id === "zoom-out") return board.zoomBy(1 / 1.25), true;
  if (id === "zoom-reset") return board.zoomBy(1 / board.camera.z), true;
  if (id === "fit") return board.fit(), true;
  if (id === "fit-selection") return board.fitSelection(), true;
  if (id === "fit-content") return board.fitSelectedToContent();
  if (arrangeCommands().some(([command]) => command === id)) {
    if (board.selectionRoots().length < 2) return false;
    board.arrangeBy(id);
    return true;
  }
  return false;
}

export function bindTool(board: Board, button: HTMLButtonElement, { run, disabled, paint, nightPaint, line }: ToolCommand) {
  if (paint) button.style.setProperty("--fc-tool-paint", paint);
  if (paint) button.style.setProperty("--fc-night-paint", nightPaint || paint);
  if (line) button.dataset.line = line;
  button.disabled = !!disabled;
  button.onclick = (e) => {
    e.stopPropagation();
    if (button.disabled) return;
    if (board.connecting && board.toolbar.contains(button) && button !== board.connectButton)
      board.setConnectionMode(false);
    if (board.penMode && board.toolbar.contains(button) && button !== board.penButton)
      board.setPenMode(false);
    if (board.placement && board.placement.anchor !== button) board.stopPlacement();
    void run(button, e);
  };
  return button;
}

export function mountSearch(board: Board, corner: HTMLElement, viewTools: HTMLElement) {
  const panel = corner.createDiv({ cls: "fc-search-panel" });
  panel.hidden = true;
  corner.insertBefore(panel, viewTools);
  panel.setAttribute("role", "search");
  const searchInput = panel.createEl("input", { type: "search", placeholder: t("board.searchCanvas") });
  searchInput.setAttribute("aria-label", t("board.searchCanvas"));
  const searchCounter = panel.createSpan({ cls: "fc-search-count" });
  searchCounter.setAttribute("role", "status");
  board.addTool(panel, { label: t("board.previousMatch"), icon: "chevron-up", compact: true, run: () => board.navigateSearch(-1) });
  board.addTool(panel, { label: t("board.nextMatch"), icon: "chevron-down", compact: true, run: () => board.navigateSearch(1) });
  board.addTool(panel, { label: t("board.closeSearch"), icon: "x", compact: true, run: () => board.closeSearch() });
  board.bind(searchInput, "input", () => board.updateSearch(true));
  board.bind(panel, "keydown", e => {
    if (e.isComposing) return;
    if (e.key === "Escape") board.closeSearch();
    else if (e.target === searchInput && e.key === "Enter") board.navigateSearch(e.shiftKey ? -1 : 1);
    else return;
    e.preventDefault();
    e.stopPropagation();
  });
  return { searchPanel: panel, searchInput, searchCounter };
}

export function renderContext(board: Board) {
  const { mode, sections } = board.contextCommands();
  const toolbar = board.contextToolbar;
  if (mode !== toolbar.dataset.selection) {
    toolbar.dataset.selection = mode;
    toolbar.replaceChildren();
  }
  sections.forEach((commands, index) => {
    const group = (toolbar.children[index] || toolbar.createDiv({ cls: "fc-tool-section" })) as HTMLElement;
    const existing = new Map([...(group.children as HTMLCollectionOf<HTMLButtonElement>)].map((button) => [button.getAttribute("aria-label"), button]));
    commands.forEach((command, i) => {
      const button = existing.get(command.label) || board.addTool(group, { ...command, compact: true });
      button.dataset.action = command.action ?? index + "-" + i;
      board.bindTool(button, command);
      if (group.children[i] !== button) group.insertBefore(button, group.children[i] || null);
      existing.delete(command.label);
    });
    for (const button of existing.values()) button.remove();
  });
  while (toolbar.children.length > sections.length) toolbar.lastElementChild?.remove();
  board.positionContext();
}

export function positionContext(board: Board) {
  const toolbar = board.contextToolbar;
  const card = (board.selected.size === 1 && board.items.get([...board.selected][0])?.ctrl) as import("../types/card.ts").CardController | null;
  card?.repositionEditor?.();
  board.positionResizeFrame();
  const { x, y, z } = board.camera;
  const w = board.stage.clientWidth;
  const h = board.stage.clientHeight;
  const r = board.activeEdge && board.routes.get(board.activeEdge);
  const selected = board.selected.size && extent(board.nodes.filter((n) => board.selected.has(n.id)));
  const visible = (p: Point) => p.x * z + x >= 0 && p.x * z + x <= w && p.y * z + y >= 0 && p.y * z + y <= h;
  const label = r && { x: r.labelX, y: r.labelY };
  const visibleEdge = label && !visible(label) ? r.samples?.filter(visible) : null;
  const mark = visibleEdge?.[Math.floor(visibleEdge.length / 2)] || label;
  const box = mark
    ? { ...mark, w: 0, h: 0 }
    : selected;
  if (!box || board.gesture || board.connecting || board.penMode || card?.isEditing?.() || !toolbar.childElementCount) {
    toolbar.hidden = true;
    return;
  }
  const left = x + box.x * z;
  const top = y + box.y * z;
  const right = left + box.w * z;
  const bottom = top + box.h * z;
  if (right < 0 || left > w || bottom < 0 || top > h) {
    toolbar.hidden = true;
    return;
  }
  const pad = 8;
  const gap = r ? 16 : 9;
  toolbar.hidden = false;
  const width = toolbar.offsetWidth;
  const height = toolbar.offsetHeight;
  const center = (Math.max(0, left) + Math.min(w, right)) / 2;
  let above = top - gap - height;
  const below = bottom + gap;
  // Keep clear of the creation toolbar on whichever side it sits.
  const side = board.toolbar.dataset.side || "right";
  const bar = board.toolbar.hidden ? null : {
    left: board.toolbar.offsetLeft, top: board.toolbar.offsetTop,
    right: board.toolbar.offsetLeft + board.toolbar.offsetWidth, bottom: board.toolbar.offsetTop + board.toolbar.offsetHeight,
  };
  const lowX = bar && side === "left" ? bar.right + pad : pad;
  const highX = bar && side === "right" ? bar.left - width - pad : w - width - pad;
  const lowY = bar && side === "top" ? bar.bottom + pad : pad;
  const highY = bar && side === "bottom" ? bar.top - height - pad : h - height - pad;
  const place = (left: number, top: number) => ({
    x: clamp(left, lowX, Math.max(lowX, highX)),
    y: clamp(top, lowY, Math.max(lowY, highY)),
  });
  // Above a card, the toolbar goes over the titles of the groups round it (and of a picked group)
  // rather than on them: zoomed out those titles grow over the edge they sit on.
  if (!mark) {
    const x = place(center - width / 2, 0).x;
    for (const title of groupTitlesOver(board)) {
      if (title.right > x && title.left < x + width && title.bottom > above && title.top < above + height)
        above = title.top - gap - height;
    }
  }
  const nominal = place(center - width / 2, above >= pad ? above : below);
  const location = !r ? nominal : board.edgeToolbarPosition(nominal, [
    place(center - width / 2, above), place(center - width / 2, below),
    place(center - gap - width, top - height / 2), place(center + gap, top - height / 2),
  ], width, height, r, place);
  toolbar.style.left = location.x + "px";
  toolbar.style.top = location.y + "px";
}

/**
 * Where the text of the titles of the picked groups, and of the groups round the picked cards, is
 * drawn: in stage coordinates, the lowest first.
 */
function groupTitlesOver(board: Board) {
  const ids = new Set<string>();
  for (const id of board.selected) {
    if (board.items.get(id)?.node.type === "group") ids.add(id);
    for (const outer of board.groupChain(id)) ids.add(outer);
  }
  const stage = board.stage.getBoundingClientRect();
  const boxes: { left: number, right: number, top: number, bottom: number }[] = [];
  for (const id of ids) {
    const title = board.items.get(id)?.el.querySelector<HTMLElement>(".folio-group-title");
    const label = title?.querySelector(".folio-group-label");
    if (!title || !label?.textContent) continue;
    const range = board.dom.createRange();
    range.selectNodeContents(label);
    const text = range.getBoundingClientRect(), box = title.getBoundingClientRect();
    if (!text.width) continue;
    boxes.push({
      left: text.left - stage.left, right: Math.min(text.right, box.right) - stage.left,
      top: box.top - stage.top, bottom: box.bottom - stage.top,
    });
  }
  return boxes.sort((a, b) => b.bottom - a.bottom);
}

/**
 * Where an edge's toolbar covers least: never the line itself, its handles or its label if any
 * place avoids them, and as few cards as possible after that.
 */
export function edgeToolbarPosition(board: Board, nominal: Point, alternatives: Point[], width: number, height: number, route: Route | null, place: (x:number,y:number)=>Point) {
  const { x, y, z } = board.camera;
  const overlap = (a: number, b: number, c: number, d: number) => Math.max(0, Math.min(b, d) - Math.max(a, c));
  const cards = board.nodes.filter((node) => node.type !== "group");
  const screen = (p: Point) => ({ x: x + p.x * z, y: y + p.y * z });
  const marks = route ? [
    ...(route.samples || []).map(screen),
    screen({ x: route.x1, y: route.y1 }), screen({ x: route.x2, y: route.y2 }),
    screen({ x: route.bendX ?? route.labelX, y: route.bendY ?? route.labelY }), screen({ x: route.labelX, y: route.labelY }),
  ] : [];
  const candidates = [nominal, ...alternatives];
  if (marks.length) {
    // Also beside the whole line, not only beside its middle.
    const xs = marks.map((p) => p.x), ys = marks.map((p) => p.y);
    const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const mid = (nominal.x + width / 2);
    candidates.push(place(mid - width / 2, minY - 14 - height), place(mid - width / 2, maxY + 14),
      place(minX - 14 - width, (minY + maxY - height) / 2), place(maxX + 14, (minY + maxY - height) / 2));
  }
  const margin = 10;
  const score = (pos: Point) => {
    const hits = marks.filter((p) => p.x > pos.x - margin && p.x < pos.x + width + margin &&
      p.y > pos.y - margin && p.y < pos.y + height + margin).length;
    const covered = cards.reduce((sum, card) => sum +
      overlap(pos.x, pos.x + width, x + card.x * z, x + (card.x + card.width) * z) *
      overlap(pos.y, pos.y + height, y + card.y * z, y + (card.y + card.height) * z), 0);
    // Distance from the line's middle keeps the toolbar near what it acts on.
    const far = Math.hypot(pos.x + width / 2 - (nominal.x + width / 2), pos.y - nominal.y) / 100;
    return hits * 1e7 + covered + far;
  };
  let best = nominal;
  let lowest = score(best);
  for (const candidate of candidates.slice(1)) {
    const value = score(candidate);
    if (value < lowest) {
      best = candidate;
      lowest = value;
    }
  }
  return best;
}

export function showPopover(board: Board, origin: Origin, label: string, build: BuildMenu) {
  const anchor = (origin as HTMLElement).getBoundingClientRect ? (origin as HTMLElement) : null;
  const same = anchor && board.popover?.anchor === anchor;
  board.closeToolMenus();
  if (same) return;
  const el = board.host.createDiv({ cls: "fc-tool-popover" });
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", label);
  anchor?.setAttribute("aria-expanded", "true");
  board.popover = { el, anchor, x: (origin as PointerLike).clientX, y: (origin as PointerLike).clientY };
  build(el);
  board.positionPopover();
  const focus = (el.querySelector('input:not([type="color"]),button:not(:disabled)') as HTMLInputElement | HTMLButtonElement);
  focus?.focus({ preventScroll: true });
  if (focus?.type === "text") focus.select();
}

export function positionPopover(board: Board) {
  if (!board.popover) return;
  const { el, anchor, x, y } = board.popover;
  if (anchor && (!anchor.isConnected || anchor.closest("[hidden]"))) {
    board.closePopover();
    return;
  }
  const rail = anchor?.closest(".fc-tools, .fc-pen-dock") && (board.toolbar.dataset.side || "right");
  const target = anchor || (x !== undefined && y !== undefined && { left: x, top: y, bottom: y });
  if (!target) return board.closePopover();
  const context = anchor?.closest(".fc-context-tools");
  const selection = context && extent(board.selectionRoots());
  const stage = board.stage.getBoundingClientRect();
  const { x: panX, y: panY, z } = board.camera;
  const avoid = selection ? {
    left: stage.left + panX + selection.x * z,
    right: stage.left + panX + (selection.x + selection.w) * z,
    top: stage.top + panY + selection.y * z,
    bottom: stage.top + panY + (selection.y + selection.h) * z,
  } : undefined;
  const side = rail ? { right: "left", left: "right", top: "below", bottom: "above" }[(rail as import("../types/canvas.ts").Side)]
    : avoid && (anchor?.getBoundingClientRect().top ?? Infinity) < avoid.top ? "above" : "below";
  positionPopup(el, target, { within: board.host, relativeTo: board.host, side, avoid, gap: anchor ? 6 : 0 });
}
