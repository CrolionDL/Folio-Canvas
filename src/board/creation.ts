import { t } from "../i18n/index.ts";
import { newSwatchFields } from "../cards/appearance.ts";
import { newCalendarFields } from "../cards/calendar/model.ts";
import { newKanbanText } from "../cards/kanban/model.ts";
import { newMindmapFields } from "../cards/mindmap/model.ts";
import { tableFromGrid } from "../cards/table/model.ts";
import { measureTable } from "../cards/table/surface.ts";
import { columnContents, columnHeader, columnSlotAt, layoutColumns } from "../layout/columns.ts";
import { fitGroups } from "../layout/groups.ts";
import type { CanvasNode, CardData, Point } from "../types/canvas.ts";
import { cardIcons } from "../ui/icons.ts";
import type { Board } from "./board.ts";
import { type CardFields, type CardSeed, extent, isTextKind, svg, toolIcon, uid } from "./common.ts";

export function cardFields(board: Board, kind: string | CardSeed): CardFields {
  if (typeof kind === "object") return { width: 250, height: 140, ...kind };
  if (kind === "kanban") return { width: 910, height: 380, type: "text", text: newKanbanText(), folio: { kind } satisfies CardData<"kanban"> };
  if (kind === "calendar") return { width: 640, height: 520, ...newCalendarFields() };
  let fields: CardSeed;
  if (kind === "table") fields = tableFromGrid([[t("board.firstColumn"), t("board.secondColumn")], ["", ""]]);
  else if (kind === "mindmap") fields = newMindmapFields();
  else if (kind === "swatch") fields = newSwatchFields();
  else if (kind === "group" || kind === "column") {
    fields = {
      type: "group",
      label: kind === "group" ? t("board.group") : t("board.container"),
      ...(kind === "column" ? { folio: { kind: "column" } satisfies CardData<"column"> } : {}),
    };
  } else {
    fields = { type: "text", text: kind === "checklist" ? "- [ ] " : "", folio: board.createTextFolio(isTextKind(kind) ? kind : "note") };
  }
  return { width: kind === "mindmap" ? 360 : 250, height: 140, ...fields };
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
export function columnSlot(board: Board, e: MouseEvent, { end = false }: {end?:boolean}) {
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
  if (!end && slot.index >= members.length && members.length) return null;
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
    fitGroups(before, d.nodes, layoutColumns(before, d.nodes, new Set([id]), { drop: { id: columnId, index } }));
  });
  board.transientText = { id, depth: board.session.doc.undoStack.length };
  board.select([id]);
  board.items.get(id)?.ctrl?.edit?.();
  return id;
}

export function insertCard(board: Board, n: CanvasNode, select: boolean, center?: Point) {
  const { id } = n;
  if (n.folio?.kind === "table") Object.assign(n, measureTable(board.world, n));
  if (center) {
    n.x = board.snap(Math.round(center.x - n.width / 2));
    n.y = board.snap(Math.round(center.y - n.height / 2));
  }
  board.commit((d) => {
    (d.nodes ??= []).push(n);
    fitGroups(board.nodes, d.nodes, new Set([id]));
  });
  if (select) board.select([id]);
  board.stage.focus();
  return id;
}

export function group(board: Board) {
  const members = board.nodes.filter((n) => board.selected.has(n.id)),
    r = extent(members);
  if (!r) return board.add("group");
  const id = uid();
  board.commitNodes((d) => {
    d.nodes.unshift({
      id,
      type: "group",
      label: t("board.group"),
      x: r.x - 24,
      y: r.y - 24,
      width: r.w + 48,
      height: r.h + 48,
    });
  });
  board.select([id]);
}
