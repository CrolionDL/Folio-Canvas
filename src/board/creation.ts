import { measureNewNote } from "../cards/content.ts";
import { styleNewCard } from "../cards/defaults.ts";
import { t } from "../i18n/index.ts";
import { newSwatchFields } from "../cards/appearance.ts";
import { structureFields } from "../cards/initial.ts";
import { MAX_FIT_WIDTH, measureTable } from "../cards/table/surface.ts";
import { columnBodyHeight, columnContents, columnHeader, columnSlotAt } from "../layout/columns.ts";
import { groupFrame } from "../layout/groups.ts";
import type { CanvasNode, CardData, Point } from "../types/canvas.ts";
import { cardIcons } from "../ui/icons.ts";
import type { Board } from "./board.ts";
import { snapSize, tableHeight } from "./grid.ts";
import { type CardFields, type CardSeed, isTextKind, svg, toolIcon, uid } from "./common.ts";

export function cardFields(board: Board, kind: string | CardSeed): CardFields {
  return styleNewCard(seedFields(board, kind), board.prefs?.cardDefaults);
}

function seedFields(board: Board, kind: string | CardSeed): CardFields {
  if (typeof kind === "object") return { width: 250, height: 140, ...kind };
  if (kind === "kanban" || kind === "calendar" || kind === "mindmap" || kind === "table")
    return structureFields(kind, board.prefs?.cardDefaults?.[kind]?.initial);
  let fields: CardSeed;
  if (kind === "swatch") fields = newSwatchFields();
  else if (kind === "group" || kind === "column") {
    fields = {
      type: "group",
      label: kind === "group" ? t("board.group") : t("board.container"),
      ...(kind === "column" ? { folio: { kind: "column" } satisfies CardData<"column"> } : {}),
    };
  } else {
    fields = { type: "text", text: kind === "checklist" ? "- [ ] " : "", folio: board.createTextFolio(isTextKind(kind) ? kind : "note") };
  }
  return { width: 250, height: 140, ...fields };
}

/** The placement ghost: a sketch of the card type with its name, so the drop target is clear. */
export function paintPlacePreview(board: Board, kind: string|Partial<CanvasNode>, label: string) {
  const el = board.placePreview;
  el.replaceChildren();
  const type = typeof kind === "string" ? kind : kind?.folio?.kind || kind?.type || "card";
  el.dataset.kind = type;
  const sample = el.createDiv({ cls: "fc-place-sample" });
  if (type === "table") for (let i = 0; i < 6; i++) sample.createDiv({ cls: "fc-place-cell" });
  else if (type === "mindmap") {
    const art = svg(board.dom, "svg", { viewBox: "0 0 120 60", preserveAspectRatio: "xMidYMid meet", fill: "none", stroke: "currentColor" });
    art.append(
      svg(board.dom, "path", { d: "M 46 30 C 60 30 58 14 72 14 M 46 30 C 60 30 58 46 72 46", "stroke-width": 1.6 }),
      svg(board.dom, "rect", { x: 14, y: 22, width: 32, height: 16, rx: 6, fill: "currentColor", "fill-opacity": 0.18, "stroke-width": 1.4 }),
      svg(board.dom, "rect", { x: 72, y: 7, width: 30, height: 14, rx: 4, "stroke-width": 1.2 }),
      svg(board.dom, "rect", { x: 72, y: 39, width: 30, height: 14, rx: 4, "stroke-width": 1.2 }));
    sample.append(art);
  } else if (type === "swatch") sample.createDiv({ cls: "fc-place-chip" });
  else if (type === "kanban") for (const count of [3, 2, 1]) {
    const column = sample.createDiv({ cls: "fc-place-kb-col" });
    for (let i = 0; i < count; i++) column.createDiv({ cls: "fc-place-kb-item" });
  }
  else if (type === "calendar") {
    sample.createDiv({ cls: "fc-place-cal-head" });
    const grid = sample.createDiv({ cls: "fc-place-cal-grid" });
    for (let i = 0; i < 35; i++) grid.createDiv({ cls: i === 17 ? "fc-place-cal-day is-today" : "fc-place-cal-day" });
  }
  else if (type === "checklist") for (const width of [70, 84, 56]) {
    const row = sample.createDiv({ cls: "fc-place-task" });
    row.createDiv({ cls: "fc-place-box" });
    row.createDiv({ cls: "fc-place-line" }).style.width = width + "%";
  }
  else if (["note", "text", "sticky", "callout"].includes(type)) for (const width of [72, 88, 54]) {
    sample.createDiv({ cls: "fc-place-line" }).style.width = width + "%";
  }
  const tag = el.createDiv({ cls: "fc-place-label" });
  toolIcon(tag, cardIcons[type]);
  tag.createSpan({ text: label || t("board.card") });
}

/**
 * The slot of a container's content stream under the pointer, when it rests on the container's
 * own free space (below its title and body, beside or between its cards), else null.
 */
/**
 * The free space of the selected container under the pointer: a gap between its cards, the space
 * above the first (its body, while it has none), or below the last. Only a container picked on its
 * own offers it, so a container passed over, or a card of it being worked on, shows nothing.
 */
/**
 * The gap of the picked container under the pointer: between two of its cards, or above the first
 * (its body, while it has none). Near a card's top or bottom edge counts too, since the gaps are
 * narrow; the end below the last card is the tab's. A container not picked offers nothing.
 */
export function columnSlot(board: Board, e: MouseEvent) {
  if (e.buttons || board.connecting || board.connectionClick || board.penMode || board.placement || board.space) return null;
  const column = board.pickedColumn();
  if (!column) return null;
  const target = (e.target as HTMLElement);
  if (!target?.closest || target.closest(".folio-group-title, .folio-column-description.has-description, .fc-resize, [data-editing='true'], [data-canvas-control], input, textarea")) return null;
  const members = columnContents(board.nodes).get(column.id) || [];
  const frame = (target.closest(".fc-frame") as HTMLElement);
  const member = frame && members.find((n) => n.id === frame.dataset.id);
  if (frame ? frame.dataset.id !== column.id && !member : target !== board.stage && target !== board.world) return null;
  const p = board.point(e);
  if (p.x < column.x || p.x > column.x + column.width || p.y < column.y + columnHeader(column) - 4 || p.y > column.y + column.height) return null;
  if (member && p.y > member.y + 8 && p.y < member.y + member.height - 8) return null;
  const slot = columnSlotAt(board.nodes, column, p.y);
  return { column, ...slot };
}

/** A borderless text card at `index` of a container's cards, being edited; left empty, it goes again. */
export function insertColumnText(board: Board, columnId: string, index: number) {
  const column = board.nodes.find((n) => n.id === columnId);
  if (!column) return null;
  const id = uid();
  const card = {
    id, ...board.cardFields("text"),
    x: column.x + 12, y: column.y + column.height, width: Math.max(40, column.width - 24), height: 34,
  };
  board.commitNodes((d) => {
    const before = board.nodes;
    d.nodes.push(card);
    board.fitGroups(before, d.nodes, board.layoutColumns(before, d.nodes, new Set([id]), { drop: { id: columnId, index } }));
  });
  board.transientText = { id, depth: board.session.doc.undoStack.length };
  board.select([id]);
  board.items.get(id)?.ctrl?.edit?.();
  return id;
}

/**
 * The body of a container written before containers held only cards becomes its first text card,
 * as one undo step, with the body's Markdown and height. Returns the card's id (null for a blank body).
 */
export function columnBodyToCard(board: Board, columnId: string) {
  const column = board.nodes.find((n) => n.id === columnId);
  const text = column?.folio?.description;
  if (!column || typeof text !== "string") return null;
  const id = text.trim() ? uid() : null;
  const fields = board.cardFields("text");
  board.commitNodes((d) => {
    const before = board.nodes;
    const index = d.nodes.findIndex((n) => n.id === columnId);
    const folio = { ...d.nodes[index].folio };
    delete folio.description;
    delete folio.descriptionHeight;
    d.nodes[index] = { ...d.nodes[index], folio };
    if (id) d.nodes.push({
      id, ...fields, text, folio: { ...fields.folio, markdown: true },
      x: column.x + 12, y: column.y + columnHeader(column), width: Math.max(40, column.width - 24),
      height: Math.max(34, columnBodyHeight(column)),
    });
    const changed = new Set([columnId, ...(id ? [id] : [])]);
    board.fitGroups(before, d.nodes, board.layoutColumns(before, d.nodes, changed, id ? { drop: { id: columnId, index: 0 } } : {}));
  });
  if (id) board.fitColumnText(id);
  return id;
}

export function fitNewNotes(board: Board, nodes: CanvasNode[]) {
  if (!board.prefs?.cardDefaults?.file?.initial?.autoHeight) return;
  const depth = board.session.doc.undoStack.length;
  for (const node of nodes) {
    if (node.type !== "file" || !/\.md$/i.test(node.file ?? "")) continue;
    const host = board.items.get(node.id)?.body;
    if (host) measureNewNote(host, height => {
      const current = board.nodes.find(n => n.id === node.id);
      if (!board.life.signal.aborted && current && current.width === node.width && current.height === node.height &&
          height !== current.height && board.session.doc.undoStack.length === depth)
        board.patch(node.id, { height }, {history:false});
    });
  }
}

/**
 * A new table settles once it is on the board: the probe it was sized with may have had no layout
 * (a board not yet shown), and fonts and styles may load after it. Grow only, folded into the
 * insert, and only while nothing else has been done.
 */
function settleNewTable(board: Board, id: string) {
  const depth = board.session.doc.undoStack.length;
  const settle = () => {
    const item = board.items.get(id);
    const ctrl = item?.ctrl as { columnGrowth?: () => number | undefined } | null | undefined;
    if (board.life.signal.aborted || !item || board.session.doc.undoStack.length !== depth) return;
    const table = item.el.querySelector<HTMLElement>(".fc-table");
    const viewport = item.el.querySelector<HTMLElement>(".fc-table-viewport");
    if (!table || !viewport || !ctrl?.columnGrowth) return;
    const height = ctrl.columnGrowth();
    // A sliver of overflow (a fraction of a pixel) widens the card by what it lacks.
    const overflow = viewport.scrollWidth - viewport.clientWidth;
    const fields: Partial<CanvasNode> = {};
    if (height && height > item.node.height) fields.height = tableHeight(board, item.node, height);
    if (overflow > 0 && overflow <= 2 && !table.classList.contains("is-wrapped")) fields.width = item.node.width + overflow;
    if (Object.keys(fields).length) board.patch(id, fields, { history: false });
  };
  const win = board.world.ownerDocument.defaultView;
  win?.requestAnimationFrame(settle);
  void board.world.ownerDocument.fonts?.ready.then(() => win?.requestAnimationFrame(settle));
}

/** The ghost and the inserted card use the same top-left grid position. */
export function placementCorner(board: Board, center: Point, size: { width: number; height: number }) {
  return {
    x: board.snap(Math.round(center.x - size.width / 2)),
    y: board.snap(Math.round(center.y - size.height / 2)),
  };
}

export function insertCard(board: Board, n: CanvasNode, select: boolean, center?: Point, options: { maxWidth?: number } = {}) {
  const { id } = n;
  const isTable = n.folio?.kind === "table";
  // Wider than its cells' unwrapped width it never is; past the limit its cells wrap.
  if (isTable) Object.assign(n, measureTable(board.world, n, options.maxWidth ?? Math.max(n.width, MAX_FIT_WIDTH)));
  Object.assign(n, snapSize(board, n, n));
  if (center) Object.assign(n, placementCorner(board, center, n));
  board.commit((d) => {
    (d.nodes ??= []).push(n);
    board.fitGroups(board.nodes, d.nodes, new Set([id]));
  });
  if (select) board.select([id]);
  fitNewNotes(board,[n]);
  if (isTable) settleNewTable(board, id);
  board.stage.focus();
  return id;
}

export function group(board: Board) {
  const members = board.nodes.filter((n) => board.selected.has(n.id)),
    r = groupFrame(members, board.gridStep);
  if (!r) return board.add("group");
  const id = uid();
  board.commitNodes((d) => {
    d.nodes.unshift({
      id,
      ...board.cardFields("group"),
      ...r,
    });
  });
  board.select([id]);
}
