import { DocumentIssue } from "../core/document.ts";
import { t } from "../i18n/index.ts";
import { versionIssue } from "../core/schema.ts";
import { Notice } from "obsidian";
import { gridFromClipboard, tableFromGrid } from "../cards/table/model.ts";
import { MAX_FIT_WIDTH } from "../cards/table/surface.ts";
import { remapGroupExclusions } from "../layout/groups.ts";
import type { CanvasData, CanvasEdge, CanvasNode, Point } from "../types/canvas.ts";
import type { Board } from "./board.ts";
import { clipboardType, extent, isInput, isTextKind, uid } from "./common.ts";

/** The last keyboard paste on each board: pasting the same cards again at the same view steps them down. */
const lastPaste: WeakMap<Board, { bundle: string, x: number, y: number, count: number }> = new WeakMap();
const PASTE_STEP = 24;

/**
 * Where a paste with no point of its own goes: the middle of the view. Pasting the same cards there
 * again, or where they would cover the cards they were copied from, steps them down and right.
 */
function pasteCenter(board: Board, bundle: string): Point {
  const center = board.viewCenter();
  const x = Math.round(center.x), y = Math.round(center.y);
  const last = lastPaste.get(board);
  let count = last && last.bundle === bundle && last.x === x && last.y === y ? last.count + 1 : 0;
  let first: CanvasNode | undefined;
  let bounds: ReturnType<typeof extent> | undefined;
  try {
    const nodes = (JSON.parse as (input: string) => CanvasData)(bundle).nodes;
    first = nodes?.[0];
    bounds = nodes?.length ? extent(nodes) : undefined;
  } catch { /* the paste itself reports a broken bundle */ }
  const covers = (n: number) => {
    if (!first || !bounds) return false;
    const dx = Math.round(x + n * PASTE_STEP - bounds.x - bounds.w / 2), dy = Math.round(y + n * PASTE_STEP - bounds.y - bounds.h / 2);
    return board.nodes.some(node => node.x === first.x + dx && node.y === first.y + dy &&
      node.width === first.width && node.height === first.height);
  };
  while (count < 50 && covers(count)) count++;
  lastPaste.set(board, { bundle, x, y, count });
  return { x: x + count * PASTE_STEP, y: y + count * PASTE_STEP };
}

export function clip(board: Board, type: string, e: ClipboardEvent, at?: Point) {
  if (e.defaultPrevented) return;
  const item =
    board.selected.size === 1 ? board.items.get([...board.selected][0]) : null;
  // A card may take the clipboard itself: table cells, mind map topics.
  if (
    type === "paste" &&
    !at &&
    item?.ctrl?.handlePaste?.(e, Boolean(e.clipboardData?.types.includes(clipboardType)))
  )
    return;
  if ((type === "copy" || type === "cut") && item?.ctrl?.handleCopy?.(e, type === "cut")) return;
  if (isInput(e.target)) return;
  if (type === "copy" || type === "cut") {
    if (!board.selected.size || !e.clipboardData) return;
    const ids = type === "cut" ? board.selected : board.expanded(board.selected);
    const packet = board.session.doc.fragment(ids);
    e.clipboardData.setData(clipboardType, packet);
    e.clipboardData.setData("text/plain", packet);
    e.preventDefault();
    if (type === "cut") board.remove();
    return;
  }
  const plain = e.clipboardData?.getData("text/plain") || "";
  let bundle = e.clipboardData?.getData(clipboardType);
  if (!bundle && /^\s*\{/.test(plain)) {
    try {
      if (Array.isArray((JSON.parse as (input:string)=>CanvasData)(plain).nodes)) bundle = plain;
    } catch {
      /* ordinary text */
    }
  }
  if (bundle) {
    try {
      board.insertFragment(bundle, at ?? pasteCenter(board, bundle));
    } catch (error) {
      new Notice(error instanceof DocumentIssue ? t(error.code, error.params) : (error as Error).message);
    }
    e.preventDefault();
    return;
  }
  const grid = gridFromClipboard(e.clipboardData, undefined, { columns: true });
  if (grid) {
    // The view less the tool rail: the table is centred in what is left and held to most of it.
    const vp = board.openViewport(),
      id = uid();
    // Centred where it goes, no wider than most of the view: past that its cells wrap.
    const maxWidth = Math.max(320, Math.min(MAX_FIT_WIDTH, Math.floor(vp.width * 0.8)));
    board.insertCard({
      id,
      x: 0,
      y: 0,
      ...board.cardFields(tableFromGrid(grid)),
      width: Math.min(maxWidth, Math.max(250, (grid[0]?.length || 2) * 110)),
      height: 140,
    }, true, at ?? { x: vp.x + vp.width / 2, y: vp.y + vp.height / 2 }, { maxWidth });
    e.preventDefault();
  } else if (e.clipboardData?.files?.length) {
    e.preventDefault();
    void board.importFiles([...e.clipboardData.files], at || board.viewCenter());
  } else if (plain.trim()) {
    // Plain text, one line or many, is the card chosen under 粘贴文字.
    const kind = isTextKind(board.prefs.pasteText) ? board.prefs.pasteText : "note";
    const id = board.add({ type: "text", text: plain, folio: { ...board.createTextFolio(kind), autoWidth: true } }, at ?? board.viewCenter());
    board.settlePastedText(id, at ?? board.viewCenter());
    e.preventDefault();
  }
}

export function insertBundle(board: Board, payload: CanvasData, at?: Point) {
  const issue = versionIssue(payload);
  if (issue) throw new DocumentIssue(issue);
  if (!Array.isArray(payload.nodes) || !payload.nodes.length) return;
  const bounds = at && extent(payload.nodes);
  const offset = bounds ? {
    x: Math.round(at.x - bounds.x - bounds.w / 2),
    y: Math.round(at.y - bounds.y - bounds.h / 2),
  } : { x: 32, y: 32 };
  const nodes = payload.nodes;
  const ids = new Map(nodes.map((n) => [n.id, uid()]));
  const mappedId = (id: string) => {
    const next = ids.get(id);
    if (!next) throw Error(t("board.brokenPaste"));
    return next;
  };
  const existing = new Map(board.nodes.map((node) => [node.id, node]));
  const edge = (original: CanvasEdge) => {
    const mapped: CanvasEdge = { ...original, id: uid() };
    if (original.folio) mapped.folio = { ...original.folio };
    for (const end of (["from", "to"] as const)) {
      const key = (`${end}Node` as const);
      const connected = original[key];
      if (connected) mapped[key] = mappedId(connected);
      // A free end keeps its point, moved with the pasted cards.
      const free = mapped.folio?.[end];
      if (!connected && mapped.folio && free && Number.isFinite(free.x) && Number.isFinite(free.y))
        mapped.folio[end] = { ...free, x: free.x + offset.x, y: free.y + offset.y };
    }
    return mapped;
  };
  board.commit((d) => {
    (d.nodes ??= []).push(
      ...nodes.map((n) => remapGroupExclusions({
        ...n,
        id: mappedId(n.id),
        x: n.x + offset.x,
        y: n.y + offset.y,
      }, ids, existing)),
    );
    (d.edges ??= []).push(...(payload.edges || []).map(edge));
    if (payload.folio?.lines?.length) {
      d.folio ??= {};
      (d.folio.lines ??= []).push(...payload.folio.lines.map(edge));
    }
  });
  board.select(ids.values());
}
