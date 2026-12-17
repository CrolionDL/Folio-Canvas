import { t } from "../../i18n/index.ts";
import type { CanvasNode } from "../../types/canvas.ts";
import { type FixedColumns, INLINE, readTable, type TableModel } from "./model.ts";

const MIN_FONT = 10;
const MAX_FONT = 64;
const DEFAULT_FONT = 13;
const MIN_HEIGHT = 48;
const MIN_WIDTH = 80;
/** The widest a table grows to fit its cells; past it the cells wrap (`folio.tableWrap`). */
const MAX_FIT_WIDTH = 900;

type TableFit = { width: number, height: number, wrap: boolean };

function renderInline(parent: HTMLElement, text: string) {
  let rest = String(text);
  while (rest) {
    const match = INLINE.exec(rest);
    if (!match) {
      parent.append(rest);
      break;
    }
    if (match.index) parent.append(rest.slice(0, match.index));
    const [, both, bothText, bold, boldText, under, underText, em, emText, line, lineText, code, codeText, strike, strikeText] = match;
    if (both) {
      const strong = parent.createEl("strong");
      const inner = strong.createEl("em");
      renderInline(inner, bothText);
    } else if (bold || under) {
      renderInline(parent.createEl("strong"), boldText ?? underText);
    } else if (em || line) {
      renderInline(parent.createEl("em"), emText ?? lineText);
    } else if (code) {
      parent.createEl("code", { text: codeText });
    } else if (strike) {
      renderInline(parent.createEl("del"), strikeText);
    }
    rest = rest.slice(match.index + match[0].length);
  }
}

/** Shared layout for visible tables and short-lived sizing probes. */
function tableSurface(host: HTMLElement, node: CanvasNode) {
  const doc = host.ownerDocument;
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string) =>
    doc.createDocumentFragment().createEl(tag, className ? { cls: className } : undefined);
  const shell = make("div", "fc-table-card");
  shell.dataset.fcTable = "true";
  shell.tabIndex = 0;
  shell.setAttribute("aria-label", t("widget.tableCard"));
  const viewport = make("div", "fc-table-viewport");
  const table = make("table", "fc-table");
  viewport.append(table);
  shell.append(viewport);
  host.append(shell);
  const initialFontSize = Math.max(MIN_FONT, Math.min(MAX_FONT, Number(node.folio?.fontSize) || DEFAULT_FONT));

  function drawRows(model: TableModel, fontSize: number, fixedColumns: FixedColumns | null) {
    table.style.fontSize = fontSize + "px";
    table.style.width = fixedColumns ? fixedColumns.width + "px" : "";
    table.classList.toggle("is-fixed", !!fixedColumns);
    table.classList.toggle("is-wrapped", !fixedColumns && node.folio?.tableWrap === true);
    const parts = [];

    if (fixedColumns) {
      const colgroup = make("colgroup");
      for (const width of fixedColumns.cols) {
        const col = make("col");
        col.style.width = width + "px";
        colgroup.append(col);
      }
      parts.push(colgroup);
    }

    const head = make("thead");
    const body = make("tbody");
    const cells = model.grid.map((row, rowIndex) => {
      const tr = make("tr");
      (rowIndex ? body : head).append(tr);
      return row.map((value, colIndex) => {
        const cell = make(rowIndex ? "td" : "th", "fc-table-cell");
        cell.dataset.fcCell = "";
        cell.dataset.row = String(rowIndex);
        cell.dataset.col = String(colIndex);
        if (!rowIndex) {
          cell.scope = "col";
          const width = node.folio?.tableColumnWidth;
          if (!fixedColumns && typeof width === "number" && width >= 56 && width <= 640) cell.style.minWidth = width + "px";
        }
        cell.style.textAlign = model.align[colIndex] || "left";
        cell.style.backgroundColor = model.background[rowIndex][colIndex] || "";
        const valueEl = make("span", "fc-table-value");
        renderInline(valueEl, value);
        cell.append(valueEl);
        tr.append(cell);
        return cell;
      });
    });
    table.replaceChildren(...parts, head, body);
    return cells;
  }

  /** The card's padding round the table, from the stylesheet. */
  function chrome() {
    const css = doc.defaultView?.getComputedStyle(shell);
    const px = (value?: string) => parseFloat(value || "") || 0;
    return {
      x: px(css?.paddingLeft) + px(css?.paddingRight),
      y: px(css?.paddingTop) + px(css?.paddingBottom),
    };
  }

  /**
   * The card size the table's laid-out box asks for, unrounded. Read from the rendered box (not the
   * whole pixels of offsetWidth), divided by the canvas zoom, so a fraction of a pixel cannot leave a
   * scrollbar. Null while the table has no layout (a hidden or detached board).
   */
  function boxSize() {
    const rect = table.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const shown = shell.getBoundingClientRect().width;
    const scale = shell.offsetWidth && shown ? shown / shell.offsetWidth : 1;
    const pad = chrome();
    return { width: rect.width / scale + pad.x, height: rect.height / scale + pad.y };
  }

  function measure(growOnly?: boolean): {width?:number,height?:number} {
    const size = boxSize();
    if (!size) return {};
    const width = Math.ceil(size.width);
    const height = Math.max(MIN_HEIGHT, Math.ceil(size.height));
    const fields: { width?: number, height?: number } = {};
    if (width > node.width) fields.width = width;
    if (growOnly ? height > node.height : height !== node.height) fields.height = height;
    return fields;
  }

  /**
   * The whole size that fits the cells: their unwrapped width, at least `minWidth`; past `maxWidth`
   * the card stops there and the cells wrap, and the height is what the wrapped rows take.
   */
  function fit({ maxWidth = MAX_FIT_WIDTH, minWidth = MIN_WIDTH }: { maxWidth?: number | undefined, minWidth?: number } = {}): TableFit | null {
    if (table.classList.contains("is-fixed")) {
      const size = boxSize();
      return size ? { width: Math.ceil(size.width), height: Math.max(MIN_HEIGHT, Math.ceil(size.height)), wrap: false } : null;
    }
    const saved = { width: table.style.width, wrapped: table.classList.contains("is-wrapped") };
    try {
      table.classList.remove("is-wrapped");
      table.classList.add("is-measuring");
      table.style.width = "";
      const natural = boxSize();
      if (!natural) return null;
      const limit = Math.max(MIN_WIDTH, Math.floor(maxWidth));
      const floor = Math.min(limit, Math.max(MIN_WIDTH, Math.ceil(minWidth)));
      let width = Math.max(floor, Math.ceil(natural.width));
      if (width <= limit) {
        // A table narrower than its card stretches across it (min-width 100%): its rows stay as tall.
        return { width, height: Math.max(MIN_HEIGHT, Math.ceil(natural.height)), wrap: false };
      }
      width = limit;
      table.style.width = Math.max(0, width - chrome().x) + "px";
      const wrapped = boxSize();
      if (!wrapped) return null;
      // Cells that cannot wrap narrower (a long word) keep the table wider than the limit.
      width = Math.max(width, Math.ceil(wrapped.width));
      return { width, height: Math.max(MIN_HEIGHT, Math.ceil(wrapped.height)), wrap: true };
    } finally {
      table.style.width = saved.width;
      table.classList.remove("is-measuring");
      table.classList.toggle("is-wrapped", saved.wrapped);
    }
  }

  return { make, shell, viewport, table, initialFontSize, drawRows, measure, fit };
}

/** The fields that make a fitted table's card: its size, and whether its cells wrap. */
function fitFields(node: CanvasNode, size: TableFit) {
  const fields: { width: number, height: number, folio?: CanvasNode["folio"] } = { width: size.width, height: size.height };
  if (size.wrap !== (node.folio?.tableWrap === true)) {
    const folio = { ...node.folio };
    if (size.wrap) folio.tableWrap = true;
    else delete folio.tableWrap;
    fields.folio = folio;
  }
  return fields;
}

/**
 * Measure without installing controls, event listeners or observers. Without `maxWidth`, what the
 * table asks for beyond the card (as `measure`); with it, a new card's whole size: at least its
 * width, at most `maxWidth`, past which its cells wrap.
 */
function measureTable(world: HTMLElement, node: CanvasNode, maxWidth?: number) {
  const probe = world.createDiv({ cls: "fc-frame fc-measure-hidden" });
  probe.style.width = node.width + "px";
  try {
    const surface = tableSurface(probe, node);
    surface.drawRows(readTable(node), surface.initialFontSize, null);
    if (maxWidth === undefined) return surface.measure();
    const size = surface.fit({ maxWidth, minWidth: node.width });
    return size ? fitFields(node, size) : {};
  } finally {
    probe.remove();
  }
}

export { DEFAULT_FONT, fitFields as tableFitFields, MAX_FIT_WIDTH, MAX_FONT, measureTable, MIN_FONT, renderInline, tableSurface };
