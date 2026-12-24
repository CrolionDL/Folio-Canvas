import type { Board } from "./board.ts";
import { arrows, isInput } from "./common.ts";
import { comboOf, commandFor } from "./shortcuts.ts";

export function select(board: Board, ids: Iterable<string>, edge: string|null, edges: Iterable<string>) {
  const next = new Set(ids), lines = new Set(edges);
  if (board.cropping && !(next.size === 1 && next.has(board.cropping.id))) board.finishCrop(true);
  if (edge !== board.activeEdge || lines.size !== board.pickedEdges.size || next.size !== board.selected.size ||
    [...next].some((id) => !board.selected.has(id))) board.closeToolMenus();
  board.selected = next;
  board.stage.classList.toggle("has-multi-selection", next.size > 1);
  board.activeEdge = edge;
  board.pickedEdges = lines;
  for (const [id, item] of board.items) {
    item.el.classList.toggle("is-picked", board.selected.has(id));
    item.ctrl?.syncSelection?.();
    item.ctrl?.update?.(item.node, board.selected.has(id));
  }
  board.lines();
  board.renderContext();
}

export function keys(board: Board, e: KeyboardEvent) {
  if (e.defaultPrevented || e.isComposing || isInput(e.target)) return;
  if (board.viewer) {
    // The picture viewer takes the keys while it is open: Esc closes it, + − 0 zoom.
    const step = { "=": 1.25, "+": 1.25, "-": 0.8, "_": 0.8 }[e.key];
    if (e.key === "Escape") board.closeViewer();
    else if (step) board.viewer.zoom(step);
    else if (e.key === "0") board.viewer.fit();
    else if (!(e.metaKey || e.ctrlKey)) return;
    e.preventDefault();
    e.stopPropagation();
    return;
  }
  if (board.cropping) {
    // Enter and Escape belong to the crop; other keys wait until it ends.
    if (e.key === "Enter") board.finishCrop(true);
    else if (e.key === "Escape") board.finishCrop(false);
    else if (!(e.metaKey || e.ctrlKey)) return;
    e.preventDefault();
    e.stopPropagation();
    return;
  }
  if (e.key !== "Escape" && board.isCanvasTool(e.target)) return;
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();
  const combo = comboOf(e);
  // Cmd/Ctrl with "+" is often typed with Shift held.
  const command = commandFor(combo, board.shortcuts) || (combo === "Mod+Shift+=" ? commandFor("Mod+=", board.shortcuts) : null);
  if (mod && !e.altKey && (key === "z" || key === "y")) board.history(key === "y" || e.shiftKey);
  else if (mod && e.key.toLowerCase() === "a")
    board.select(board.nodes.map((n) => n.id));
  else if (command && !(command.startsWith("tool-") && e.repeat) && board.runShortcut(command)) {
    // A handled shortcut consumes the event below, without also running a built-in key.
  }
  else if (!mod && !e.altKey && arrows[e.key] && board.selected.size) board.nudge(arrows[e.key], e.shiftKey ? 10 : 1);
  else if (e.key === "Delete" || e.key === "Backspace") board.remove();
  else if (e.key === "Enter" && board.selected.size === 1)
    board.items.get([...board.selected][0])?.ctrl?.edit?.();
  else if (e.key === "Escape") {
    if (board.placement) board.stopPlacement();
    else if (board.penMode) board.setPenMode(false);
    else if (board.connecting) board.setConnectionMode(false);
    else board.select([]);
    board.stage.focus({ preventScroll: true });
  } else if (e.code === "Space") board.space = true;
  else return;
  e.preventDefault();
  e.stopPropagation();
  return true;
}
