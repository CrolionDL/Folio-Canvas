import { fitNewNotes } from "./creation.ts";
import { styleNewCard } from "../cards/defaults.ts";
import { t } from "../i18n/index.ts";
import { FuzzySuggestModal, Notice } from "obsidian";
import { layoutColumns } from "../layout/columns.ts";
import { fitGroups } from "../layout/groups.ts";
import { attachmentName, fitSize, layoutRow, measureMedia, mediaKind } from "../media/attachments.ts";
import {
  cardFor, cropFromFrame, cropOf, dragFrame, flipOf, flipTransform, isCropped, ratioFrame, viewBox,
  visiblePart, wholeRect,
} from "../media/crop.ts";
import type { CanvasNode, Point } from "../types/canvas.ts";
import type { ViewWindow } from "../types/host.ts";
import { art } from "../ui/art.ts";
import { optionStrip } from "../ui/controls.ts";
import type { Board } from "./board.ts";
import { type ElectronWindow, clamp, uid } from "./common.ts";

/**
 * Store outside files as attachments next to this canvas, then add them as cards. With `reuse`, a
 * file that is already in the vault is shown from its place instead of being copied.
 */
export async function importFiles(board: Board, files: File[], at: Point, { reuse = false } = {}) {
  const app = board.view.app;
  const manager = app?.fileManager;
  if (!app?.vault?.createBinary || !manager?.getAvailablePathForAttachment) {
    new Notice(t("widget.canTSaveAttachmentsInThis"));
    return;
  }
  const win = board.dom.defaultView;
  const saved = [];
  for (const file of files) {
    try {
      const kind = mediaKind(attachmentName(file));
      const natural = await measureMedia(win, kind, file);
      const present = reuse ? board.vaultPathOf(file) : "";
      const path = present || await manager.getAvailablePathForAttachment(attachmentName(file), board.session.file.path);
      const created = present ? null : await app.vault.createBinary(path, await file.arrayBuffer());
      saved.push({ path: created?.path || path, size: fitSize(kind, natural?.width, natural?.height, board.prefs.cardDefaults?.image?.initial) });
    } catch (error) {
      console.error(error);
      new Notice(t("widget.addFailed") + (file.name || t("widget.clipboardContent")));
    }
  }
  if (!board.life.signal.aborted) board.placeFiles(saved, at);
}

export function placeFiles(board: Board, entries: {path:string,size:ReturnType<typeof fitSize>}[], at: Point) {
  if (!entries.length) return;

  // New pictures show just the picture; the file name stays one setting away.
  const nodes: CanvasNode[] = entries.map(entry => styleNewCard<CanvasNode>({
    id: uid(), type: "file", file: entry.path, x: 0, y: 0, ...entry.size,
    ...(mediaKind(entry.path) === "image" && { folio: { showName: false } }),
  }, board.prefs.cardDefaults));
  layoutRow(nodes, at).forEach((rect,i) => Object.assign(nodes[i], rect));
  const ids = new Set(nodes.map((node) => node.id));
  board.commit((d) => {
    (d.nodes ??= []).push(...nodes);
    fitGroups(board.nodes, d.nodes, ids);
  });
  board.select([...ids]);
  fitNewNotes(board,nodes);
  board.stage.focus({ preventScroll: true });
}

/**
 * Runs one of `arrangeCommands` on the selected cards (groups move with their members; a stack
 * takes the cards only). Running the same sort on the same cards again reverses its order.
 */
/**
 * Crop mode for a picture card: the whole picture shows around the card with what is cut away
 * dimmed, and the frame's edges, corners and inside are dragged to choose the part shown. Enter, a
 * press outside or Finish applies; Escape or Cancel leaves it as it was. Only folio.crop and the card's
 * box change, so the shown part stays where it was on the board.
 */
export function startCrop(board: Board, id: string) {
  board.finishCrop(true);
  const node = board.nodes.find((n) => n.id === id);
  const item = board.items.get(id);
  const picture = (item?.el.querySelector("img.folio-file-preview") as HTMLImageElement);
  if (!node || !item || !picture?.naturalWidth) return false;
  if (!board.selected.has(id) || board.selected.size !== 1) board.select([id]);
  const z = board.camera.z;
  const outer = item.el.getBoundingClientRect(), r = picture.getBoundingClientRect();
  const box = { x: node.x + (r.left - outer.left) / z, y: node.y + (r.top - outer.top) / z, w: r.width / z, h: r.height / z };
  const fit = getComputedStyle(picture).objectFit === "cover" ? "cover" : "contain";
  const natural = { w: picture.naturalWidth, h: picture.naturalHeight };
  const flip = flipOf(node);
  const seen = visiblePart(box, natural, cropOf(node), fit);
  const whole = wholeRect(seen.shown, seen.crop, flip);
  const state: {id:string,node:CanvasNode,box:typeof box,flip:typeof flip,whole:typeof whole,frame:typeof whole,start:typeof whole,ratio:number,cleanup?:()=>void,layer?:HTMLElement,seen?:typeof seen} = { id, node, box, flip, whole, frame: { ...seen.shown }, start: { ...seen.shown }, ratio: 0 };
  board.closeToolMenus();
  board.stage.classList.add("is-cropping");
  item.el.classList.add("is-cropping");

  const layer = board.world.createDiv({ cls: "fc-crop" });
  Object.assign(layer.style, { left: whole.x + "px", top: whole.y + "px", width: whole.w + "px", height: whole.h + "px" });
  const full = layer.createEl("img", { cls: "fc-crop-picture" });
  full.src = picture.currentSrc || picture.src;
  full.alt = "";
  full.draggable = false;
  full.style.transform = flipTransform(flip);
  const hole = layer.createDiv({ cls: "fc-crop-shade" }).createDiv({ cls: "fc-crop-hole" });
  const frame = layer.createDiv({ cls: "fc-crop-frame" });
  frame.setAttribute("aria-label", t("widget.cropArea"));
  for (const line of ["v1", "v2", "h1", "h2"]) frame.createDiv({ cls: "fc-crop-third" }).dataset.line = line;
  const sides = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
  for (const side of sides) {
    const handle = frame.createDiv({ cls: "fc-crop-handle" });
    handle.dataset.side = side;
    handle.addEventListener("pointerdown", (e) => drag(side, e));
  }
  frame.addEventListener("pointerdown", (e) => drag("move", e));
  const paint = () => {
    const f = state.frame;
    const place = { left: f.x - whole.x + "px", top: f.y - whole.y + "px", width: f.w + "px", height: f.h + "px" };
    Object.assign(frame.style, place);
    Object.assign(hole.style, place);
  };
  const drag = (side: string, e: PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const from = { ...state.frame }, at = board.point(e);
    const win = (board.stage.ownerDocument.defaultView as ViewWindow);
    const move = (ev: PointerEvent) => {
      const p = board.point(ev);
      // Shift keeps the frame's proportions from a corner when no ratio is chosen.
      const ratio = state.ratio || (ev.shiftKey && side.length === 2 ? from.w / from.h : 0);
      state.frame = dragFrame(from, side, p.x - at.x, p.y - at.y, whole, { ratio, min: 12 / board.camera.z });
      paint();
    };
    const up = () => {
      win.removeEventListener("pointermove", move);
      win.removeEventListener("pointerup", up);
      win.removeEventListener("pointercancel", up);
    };
    win.addEventListener("pointermove", move);
    win.addEventListener("pointerup", up);
    win.addEventListener("pointercancel", up);
  };

  const bar = layer.createDiv({ cls: "fc-crop-bar" });
  bar.addEventListener("pointerdown", (e) => e.stopPropagation());
  const ratios: [string,string,number,number][] = [["free", t("widget.free"), 0, 0], ["original", t("widget.original"), natural.w, natural.h], ["1:1", "1:1", 1, 1],
    ["4:3", "4:3", 4, 3], ["3:4", "3:4", 3, 4], ["16:9", "16:9", 16, 9]];
  optionStrip(bar, {
    field: "cropRatio", value: "free", compact: true,
    options: ratios.map(([value, label, w, h]) => ({ value, label: value === "free" ? t("widget.freeAspectRatio") : value === "original" ? t("widget.originalAspectRatio") : label, art: art.aspect(w, h), text: label })),
    onChange: (value) => {
      const ratio = ratios.find(([key]) => key === value);
      if (!ratio) return;
      const [, , w, h] = ratio;
      state.ratio = w && h ? w / h : 0;
      if (state.ratio) state.frame = ratioFrame(whole, state.ratio, state.frame);
      paint();
    },
  });
  const actions = bar.createDiv({ cls: "fc-crop-actions" });
  const action = (label: string, run: ()=>void, cls: string = "") => {
    const b = actions.createEl("button", { cls: "fc-crop-action " + cls, text: label });
    b.type = "button";
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      run();
    });
    return b;
  };
  action(t("widget.reset"), () => {
    state.ratio = 0;
    (bar.querySelector('[data-appearance-field="cropRatio"] button[data-value="free"]') as HTMLButtonElement)?.click();
    state.frame = { ...whole };
    paint();
  });
  action(t("widget.cancel"), () => board.finishCrop(false));
  action(t("widget.finish"), () => board.finishCrop(true), "mod-cta");
  paint();

  // A press anywhere else on the board applies the crop.
  const outside = (e: PointerEvent) => {
    if (!layer.contains((e.target as Node | null))) board.finishCrop(true);
  };
  board.stage.addEventListener("pointerdown", outside, true);
  state.cleanup = () => {
    board.stage.removeEventListener("pointerdown", outside, true);
    layer.remove();
    board.stage.classList.remove("is-cropping");
    board.items.get(id)?.el.classList.remove("is-cropping");
  };
  state.layer = layer;
  state.seen = seen;
  board.cropping = state;
  board.stage.focus({ preventScroll: true });
  return true;
}

/** The system's own file dialog: the chosen files, or none when it was closed. */
export function pickFiles(board: Board, accept = "", multiple = true): Promise<File[]> {
  return new Promise((resolve) => {
    const input = board.dom.body.createEl("input", { type: "file" });
    if (accept) input.accept = accept;
    input.multiple = multiple;
    input.hidden = true;
    let done = false;
    const finish = (files: File[]) => {
      if (done) return;
      done = true;
      input.remove();
      resolve(files);
    };
    input.addEventListener("change", () => finish([...input.files || []]));
    input.addEventListener("cancel", () => finish([]));
    input.click();
  });
}

/** The note tool: a card for a note already in the vault, at `at` or in the middle of the view. */
export async function addVaultNote(board: Board, at?: Point) {
  const path = await board.pickVaultFile("", true);
  if (path && !board.life.signal.aborted) await board.addFileReference(path, at);
}

/** The file tool: files chosen in the system dialog, saved as attachments unless the vault has them. */
export async function addFiles(board: Board, at?: Point) {
  const files = await board.pickFiles();
  if (files.length && !board.life.signal.aborted) await board.importFiles(files, at || board.viewCenter(), { reuse: true });
}

/** A picked file's place in the vault, when it is already there (Electron knows its path). */
export function vaultPathOf(board: Board, file: File) {
  try {
    const win = board.dom.defaultView;
    const absolute = (win as ElectronWindow).require?.("electron")?.webUtils?.getPathForFile?.(file) || (file as File & {path?:string}).path || "";
    const base = (board.view.app?.vault?.adapter as import("obsidian").FileSystemAdapter & {basePath?:string})?.getBasePath?.() || (board.view.app?.vault?.adapter as import("obsidian").FileSystemAdapter & {basePath?:string})?.basePath || "";
    if (!absolute || !base) return "";
    const normal = (value: string) => value.replace(/\\/g, "/").replace(/\/+$/, "");
    const root = normal(base) + "/";
    const full = normal(absolute);
    if (!full.startsWith(root)) return "";
    const inside = full.slice(root.length);
    return board.view.app.vault.getAbstractFileByPath?.(inside) ? inside : "";
  } catch {
    return "";
  }
}

/**
 * Change file: pick another file with the system dialog. A file from outside the vault is saved as an
 * attachment first. A bare picture keeps its width and takes the new picture's proportions.
 */
export async function replaceFile(board: Board, id: string) {
  const node = board.nodes.find((n) => n.id === id);
  if (!node || node.type !== "file") return;
  const kind = mediaKind(node.file || "");
  // Notes and other attachments are chosen from the vault, as Obsidian's own file picker does;
  // pictures and videos come from the system dialog and are saved as attachments when needed.
  if (kind !== "image" && kind !== "video") {
    const chosen = await board.pickVaultFile(node.file);
    if (chosen && !board.life.signal.aborted) board.applyReplacement(id, chosen, null);
    return;
  }
  const file = await board.pickFile(kind === "image" ? "image/*" : "video/*");
  if (!file || board.life.signal.aborted) return;
  const app = board.view.app;
  let path = board.vaultPathOf(file);
  try {
    if (!path) {
      const manager = app?.fileManager;
      if (!app?.vault?.createBinary || !manager?.getAvailablePathForAttachment) {
        new Notice(t("widget.canTSaveAttachmentsInThis"));
        return;
      }
      path = await manager.getAvailablePathForAttachment(attachmentName(file), board.session.file.path);
      path = (await app.vault.createBinary(path, await file.arrayBuffer()))?.path || path;
    }
  } catch (error) {
    console.error(error);
    new Notice(t("widget.addFailed") + file.name);
    return;
  }
  const natural = mediaKind(path) === "image" ? await measureMedia(board.dom.defaultView, "image", file) : null;
  if (board.life.signal.aborted) return;
  board.applyReplacement(id, path, natural);
}

/** Obsidian's fuzzy file picker over the vault, or over its notes only; resolves to the chosen path, or null. */
export function pickVaultFile(board: Board, current: string, notesOnly = false): Promise<string | null> {
  const session = board.session;
  return new Promise((resolve) => {
    let chosen: string|null = null;
    class FilePicker extends FuzzySuggestModal<import("obsidian").TFile> {
      getItems() {
        return this.app.vault.getFiles().filter((f) => f.path !== session.file?.path && f.path !== current
          && (!notesOnly || f.extension.toLowerCase() === "md"));
      }
      getItemText(file: import("obsidian").TFile) {
        return file.path;
      }
      onChooseItem(file: import("obsidian").TFile) {
        chosen = file.path;
      }
      onClose() {
        super.onClose?.();
        // Obsidian closes the picker before it reports the choice.
        window.setTimeout(() => resolve(chosen), 0);
      }
    }
    const modal = new FilePicker(board.view.app);
    modal.setPlaceholder?.(notesOnly ? t("widget.chooseAVaultNote") : t("widget.chooseAVaultNoteOrAttachment"));
    modal.open();
  });
}

export function applyReplacement(board: Board, id: string, path: string, natural: {width:number,height:number}|null) {
  board.commitNodes((d) => {
    const target = d.nodes.find((n) => n.id === id);
    if (!target) return;
    target.file = path;
    delete target.subpath;
    if (target.folio) {
      // The old crop was of the old picture.
      delete target.folio.crop;
      if (!Object.keys(target.folio).length) delete target.folio;
    }
    if (natural?.width && natural?.height && target.folio?.showName === false) {
      const extra = Number(target.folio?.captionHeight) || 0;
      target.height = Math.max(24, Math.round(target.width * natural.height / natural.width + extra));
    }
    fitGroups(board.nodes, d.nodes, new Set([id]));
  });
}

/** A closer look at a picture: over the board (and no larger), on a dim backdrop. */
export function viewImage(board: Board, id: string, image: {src:string,alt:string}) {
  board.closeViewer();
  const node = board.nodes.find((n) => n.id === id);
  if (!node || !image?.src) return;
  if (board.penMode) board.setPenMode(false);
  if (board.connecting) board.setConnectionMode(false);
  board.stopPlacement();
  board.closeToolMenus();
  const layer = board.stage.createDiv({ cls: "fc-viewer" });
  layer.setAttribute("role", "dialog");
  // Named by its own file-name label: an aria-label here would show as a hover tooltip in Obsidian.
  layer.setAttribute("aria-labelledby", "fc-viewer-name-" + id);
  layer.dataset.canvasControl = "true";
  const stagePicture = layer.createDiv({ cls: "fc-viewer-stage" });
  const picture = stagePicture.createEl("img", { cls: "fc-viewer-picture" });
  picture.src = image.src;
  picture.alt = image.alt || "";
  picture.draggable = false;
  const box = viewBox(cropOf(node));
  if (box) picture.style.setProperty("object-view-box", box);
  const flip = flipTransform(flipOf(node));
  const bar = layer.createDiv({ cls: "fc-viewer-bar" });
  bar.createSpan({ cls: "fc-viewer-name", text: image.alt || "", attr: { id: "fc-viewer-name-" + id } });
  const scaleLabel = bar.createSpan({ cls: "fc-viewer-scale" });
  const close = board.addTool(layer, { label: t("widget.close"), icon: "x", compact: true, run: () => board.closeViewer() });
  close.classList.add("fc-viewer-close");
  // Zoom and pan of the picture inside the viewer (not the board).
  const state = { scale: 1, x: 0, y: 0, fitted: 1 };
  const paint = () => {
    picture.style.transform = `translate(${state.x}px, ${state.y}px) scale(${state.scale})${flip ? " " + flip : ""}`;
    scaleLabel.textContent = Math.round(state.scale * state.fitted * 100) + "%";
  };
  const measure = () => {
    const natural = picture.naturalWidth || 1;
    state.fitted = picture.getBoundingClientRect().width / Math.max(0.01, state.scale) / natural;
  };
  const zoomAt = (factor: number, cx?: number, cy?: number) => {
    const rect = stagePicture.getBoundingClientRect();
    const ox = (cx ?? rect.left + rect.width / 2) - (rect.left + rect.width / 2);
    const oy = (cy ?? rect.top + rect.height / 2) - (rect.top + rect.height / 2);
    const next = clamp(state.scale * factor, 0.2, 12);
    const k = next / state.scale;
    state.x = ox - (ox - state.x) * k;
    state.y = oy - (oy - state.y) * k;
    state.scale = next;
    paint();
  };
  const fit = () => {
    state.scale = 1;
    state.x = state.y = 0;
    paint();
  };
  board.viewer = { layer, zoom: (factor: number) => zoomAt(/** @type {number} */ factor), fit };
  picture.addEventListener("load", () => { measure(); paint(); }, { once: true });
  if (picture.complete) { measure(); paint(); }
  layer.addEventListener("wheel", (e) => {
    e.preventDefault();
    e.stopPropagation();
    zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002)), e.clientX, e.clientY);
  }, { passive: false });
  layer.addEventListener("dblclick", (e) => {
    e.stopPropagation();
    if (state.scale !== 1) fit();
    else zoomAt(Math.max(2, 1 / state.fitted), e.clientX, e.clientY);
  });
  layer.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    if (e.button !== 0 || (e.target as Element).closest(".fc-viewer-close")) return;
    const start = { x: e.clientX, y: e.clientY, ox: state.x, oy: state.y };
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) > 3) moved = true;
      if (!moved) return;
      state.x = start.ox + ev.clientX - start.x;
      state.y = start.oy + ev.clientY - start.y;
      layer.classList.add("is-panning");
      paint();
    };
    const up = (ev: PointerEvent) => {
      board.dom.removeEventListener("pointermove", move);
      board.dom.removeEventListener("pointerup", up);
      layer.classList.remove("is-panning");
      // A click on the backdrop (not on the picture) closes the viewer.
      if (!moved && ev.target === layer || !moved && ev.target === stagePicture) board.closeViewer();
    };
    board.dom.addEventListener("pointermove", move);
    board.dom.addEventListener("pointerup", up);
  });
  layer.addEventListener("contextmenu", (e) => e.stopPropagation());
  board.stage.classList.add("is-viewing");
  layer.tabIndex = -1;
  layer.focus({ preventScroll: true });
}

export function finishCrop(board: Board, apply: boolean) {
  const state = board.cropping;
  if (!state) return false;
  board.cropping = null;
  (state as typeof state & {cleanup:()=>void}).cleanup();
  if (!apply) return true;
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-3;
  const f = state.frame, s = state.start;
  if (near(f.x, s.x) && near(f.y, s.y) && near(f.w, s.w) && near(f.h, s.h)) return true;
  const node = board.nodes.find((n) => n.id === state.id);
  if (!node) return true;
  const next = cropFromFrame(state.whole, f, state.flip);
  const tidy = (value: number) => Math.round(value * 1e6) / 1e6;
  const folio = { ...node.folio };
  // A frame that shows the whole picture is stored as no crop at all.
  if (!isCropped({ folio: { crop: next } })) delete folio.crop;
  else folio.crop = { x: tidy(next.x), y: tidy(next.y), w: tidy(next.w), h: tidy(next.h) };
  const fields = { ...cardFor(node, state.box, f), folio };
  // A plain commit (not patch): the card draws itself again with the new crop.
  board.commitNodes((d) => {
    const before = board.nodes;
    const target = d.nodes.find((n) => n.id === state.id);
    if (!target) return false;
    Object.assign(target, fields);
    fitGroups(before, d.nodes, layoutColumns(before, d.nodes, new Set([state.id])));
  });
  return true;
}
