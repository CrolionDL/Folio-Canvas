import { t } from "../i18n/index.ts";
import type { CanvasNode } from "../types/canvas.ts";
import { art } from "../ui/art.ts";
import { optionStrip } from "../ui/controls.ts";
import type { Board } from "./board.ts";
import { LIVE_ZOOM, backgroundStrip, boardBackground, creationTools, extent, themeStrip } from "./common.ts";
import { applyCanvasTheme } from "./theme-scope.ts";

export function fit(board: Board, nodes: CanvasNode[]) {
  const w = board.stage.clientWidth,
    h = board.stage.clientHeight;
  if (w < 50 || h < 50) return;
  if (board.pendingViewport) {
    const vp = board.pendingViewport;
    board.pendingViewport = null;
    board.restoreViewport(vp);
    return;
  }
  board.stageSize = { width: w, height: h };
  const r = extent(nodes);
  // The tool rail and the view controls float over the stage: the content goes in the room beside them.
  const { left, right, top, bottom: rail } = board.railInsets();
  const controls = board.viewTools?.offsetHeight
    ? board.stage.getBoundingClientRect().bottom - board.viewTools.getBoundingClientRect().top : 0;
  // A low pane keeps its height for the content.
  const bottom = h < 300 ? rail : Math.max(rail, controls);
  const z = r
    ? Math.max(
        0.04,
        Math.min(
          1.5,
          Math.max(1, w - left - right - 60) / Math.max(1, r.w),
          Math.max(1, h - top - bottom - 60) / Math.max(1, r.h),
        ),
      )
    : 1;
  board.camera.z = z;
  board.center(r ? r.x + r.w / 2 + (right - left) / 2 / z : 0, r ? r.y + r.h / 2 + (bottom - top) / 2 / z : 0);
  board.fitted = true;
}

/** Brings this board in line with the shared preferences (grid, blank drag, toolbar tools). */
export function applyPreferences(board: Board) {
  const ink = board.prefs.cardDefaults?.drawing?.ink ?? "";
  if (board.penDock && (board.penDock.dataset.defaultInk ?? "") !== ink) {
    board.penDock.dataset.defaultInk = ink;
    board.pen.color = ink;
    const dot = board.penDock.querySelector<HTMLElement>(".fc-pen-ink-dot");
    if (dot) dot.style.background = ink || "var(--text-normal)";
  }
  board.paintGrid();
  board.stage.dataset.blankDrag = board.prefs.blankDrag === "pan" ? "pan" : "select";
  // On the host, so the board's popovers take the same look as its cards.
  applyCanvasTheme(board.host, board.prefs.canvasTheme);
  if (board.prefs.colorScheme === "theme") board.host.dataset.folioColors = "theme";
  else delete board.host.dataset.folioColors;
  board.host.dataset.folioMenus = board.prefs.menuColors;
  for (const [kind, button] of board.creationButtons || []) button.hidden = board.toolHidden(kind);
  const section = (board.toolbar?.querySelector(".fc-tools-create") as HTMLElement | null | undefined);
  if (section) section.hidden = creationTools().every(([kind]) => board.toolHidden(kind));
  // More holds the tools kept off the rail; with none, it goes.
  if (board.moreButton) board.moreButton.hidden = !creationTools().some(([kind]) => board.toolHidden(kind));
  if (section && board.creationButtons) {
    const sorted = board.orderedTools().map(([kind]) => board.creationButtons.get(kind)).filter(button => button !== undefined);
    if (sorted.some((button, i) => section.children[i] !== button)) section.append(...sorted);
  }
  for (const tool of board.toolKeyButtons?.keys() || []) board.paintToolKey(tool);
  if (board.toolbar) {
    board.toolbar.dataset.side = ["left", "right", "top", "bottom"].includes(board.prefs.toolbarSide) ? board.prefs.toolbarSide : "right";
    board.toolbar.dataset.size = ["compact", "normal", "large"].includes(board.prefs.toolbarSize) ? board.prefs.toolbarSize : "normal";
    board.stage.dataset.toolbarSide = board.toolbar.dataset.side;
  }
  board.positionPenDock();
}

/**
 * How the grid is drawn at this zoom. `step` is the step drawn in full, a power-of-two multiple of the
 * one that is set. `fine` tells how strongly the points between those show: they fade as they crowd, so
 * that cards on the grid stay on points that can be seen, and go when they would only be a haze.
 */
export function gridDetail(board: Board) {
  let multiplier = 1;
  while (20 * board.camera.z * multiplier < 12) multiplier *= 2;
  const step = board.gridSize * multiplier;
  const between = multiplier > 1 ? board.gridSize * board.camera.z : 0;
  return { step, fine: Math.max(0, Math.min(1, (between - 3) / 9)) };
}

/** The background grid follows the camera; at small zooms it thins out by doubling its step. */
export function paintGrid(board: Board) {
  const style = ["dots", "lines", "none"].includes(board.prefs.grid) ? board.prefs.grid : "dots";
  board.stage.dataset.grid = style;
  const ground = boardBackground(board.prefs.background);
  if (board.groundPainted !== ground) {
    board.stage.style.backgroundColor = ground;
    board.stage.dataset.background = board.prefs.background ? (board.prefs.background.startsWith("#") ? "custom" : board.prefs.background) : "theme";
    board.groundPainted = ground;
  }
  board.stage.dataset.snap = String(!!board.prefs.snap);
  const { x, y, z } = board.camera;
  const detail = gridDetail(board);
  const step = detail.step * z;
  const own = board.gridSize * z;
  // Set the background itself: a custom property here would be inherited by every card, and
  // changing it on each pan step would restyle the whole board.
  const layer = (pitch: number) => {
    const shift = style === "dots" ? pitch / 2 : 0;
    const offset = (value: number) => ((((value - shift) % pitch) + pitch) % pitch).toFixed(2) + "px";
    const side = pitch.toFixed(2) + "px";
    // Dots are one image, squares two (see .fc-stage[data-grid] in board.css).
    const images = style === "lines" ? 2 : 1;
    return { size: Array<string>(images).fill(side + " " + side), position: Array<string>(images).fill(offset(x) + " " + offset(y)) };
  };
  const layers = [layer(step), ...(detail.fine ? [layer(own)] : [])];
  const size = layers.flatMap((item) => item.size).join(", ");
  const position = layers.flatMap((item) => item.position).join(", ");
  // Three strengths, set as an attribute (see .fc-stage[data-grid-fine]).
  const fine = detail.fine ? String(Math.ceil(detail.fine * 3)) : "";
  const css = board.stage.style;
  if (board.gridPainted?.size !== size) css.backgroundSize = size;
  if (board.gridPainted?.position !== position) css.backgroundPosition = position;
  if (fine) board.stage.dataset.gridFine = fine;
  else delete board.stage.dataset.gridFine;
  board.gridPainted = { size, position };
}

/** Background: the canvas theme, the board's colour, then its grid (style, pitch) and snapping. */
export function gridMenu(board: Board, el: HTMLElement) {
  el.classList.add("fc-background-panel");
  themeStrip(el, board.prefs.canvasTheme, (value) => board.setPreference("canvasTheme", value));
  backgroundStrip(el, board.prefs.background || "", (value) => board.setPreference("background", value));
  optionStrip(el, {
    title: t("board.grid"), field: "grid", value: board.prefs.grid, tiles: true,
    options: [["dots", t("board.dots")], ["lines", t("board.squares")], ["none", t("board.none")]]
      .map(([value, label]) => ({ value, label, art: art.grid(value), text: label })),
    onChange: (value) => board.setPreference("grid", value),
  });
  optionStrip(el, {
    title: t("board.gridSpacing"), field: "gridSize", value: board.gridSize, tiles: true,
    options: [16, 20, 24, 32].map((value) => ({ value, label: t("board.pixels", { value }), text: String(value), art: art.pitch(value) })),
    onChange: (value) => {
      board.setPreference("gridSize", value);
      offer();
    },
  });
  optionStrip(el, {
    title: t("board.snapToGrid"), field: "snap", value: !!board.prefs.snap, tiles: true,
    options: ([[false, t("board.off")], [true, t("board.on")]] as [boolean, string][]).map(([value, label]) => ({ value, label, art: art.snap(value), text: label })),
    onChange: (value) => {
      board.setPreference("snap", value);
      offer();
    },
  });
  // Cards placed before snapping was on stay where they are until this is pressed.
  const row = el.createDiv({ cls: "fc-align-grid" });
  const offer = () => {
    row.replaceChildren();
    const count = board.prefs.snap ? board.offGrid().size : 0;
    row.hidden = !count;
    if (!count) return;
    row.createDiv({ cls: "fc-option-note", text: t("board.offGrid", { count }) });
    row.createEl("button", { text: t("board.alignAll") }).addEventListener("click", () => {
      board.alignToGrid();
      offer();
    });
  };
  offer();
}

export function transform(board: Board) {
  const { x, y, z } = board.camera;
  board.paintGrid();
  board.closeToolMenus();
  board.world.style.transform =
    "translate(" + x + "px," + y + "px) scale(" + z + ")";
  const arrowZoom = Math.max(z, 0.55);
  board.edgeLayer.style.setProperty("--fc-arrow-scale", String(1 / arrowZoom));
  board.edgeLayer.style.setProperty("--fc-arrow-stroke-scale", String(z / arrowZoom));
  const percent = Math.round(z * 100) + "%";
  if (board.zoomValue.textContent !== percent) board.zoomValue.textContent = percent;
  if (!board.mapPanel.hidden) board.map.update();
  board.clearConnectionPreview();
  if (board.appliedZoom !== z) board.scheduleZoomStyles();
  board.positionContext();
  if (board.fitted) board.view.app.workspace?.requestSaveLayout?.();
}

export function applyZoomStyles(board: Board) {
  window.clearTimeout(board.zoomTimer);
  board.zoomTimer = undefined;
  const z = board.camera.z;
  board.appliedZoom = z;
  board.world.style.setProperty("--fc-zoom", String(z));
  if (board.liveZoomed) {
    for (const el of board.world.querySelectorAll(LIVE_ZOOM)) (el as HTMLElement).style.removeProperty("--fc-zoom");
    board.liveZoomed = false;
  }
  board.positionContext();
  // Edge handles are sized in screen pixels; their routes stay in canvas coordinates.
  if (board.activeEdge && !board.gesture) board.lines();
}
