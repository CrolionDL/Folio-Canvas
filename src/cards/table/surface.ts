import { t } from "../../i18n/index.ts";
import type { CanvasNode } from "../../types/canvas.ts";
import { type FixedColumns, INLINE, readTable, type TableModel } from "./model.ts";

const MIN_FONT = 10;
const MAX_FONT = 64;
const DEFAULT_FONT = 13;
const MIN_HEIGHT = 48;

function renderInline(parent: HTMLElement, text: string) {
  const doc = parent.ownerDocument;
  let rest = String(text);
  while (rest) {
    const match = INLINE.exec(rest);
    if (!match) {
      parent.append(rest);
      break;
    }
    if (match.index) parent.append(rest.slice(0, match.index));
    const [, both, bothText, bold, boldText, under, underText, em, emText, line, lineText, code, codeText, strike, strikeText] = match;
    let el;
    if (both) {
      el = doc.createElement("strong");
      const inner = doc.createElement("em");
      renderInline(inner, bothText);
      el.append(inner);
    } else if (bold || under) {
      el = doc.createElement("strong");
      renderInline(el, boldText ?? underText);
    } else if (em || line) {
      el = doc.createElement("em");
      renderInline(el, emText ?? lineText);
    } else if (code) {
      el = doc.createElement("code");
      el.textContent = codeText;
    } else if (strike) {
      el = doc.createElement("del");
      renderInline(el, strikeText);
    }
    parent.append((el as HTMLElement));
    rest = rest.slice(match.index + match[0].length);
  }
}

/** Shared layout for visible tables and short-lived sizing probes. */
function tableSurface(host: HTMLElement, node: CanvasNode) {
  const doc = host.ownerDocument;
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string) => {
    const el = doc.createElement(tag);
    if (className) el.className = className;
    return el;
  };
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

  function measure(growOnly?: boolean): {width?:number,height?:number} {
    if (!table.offsetHeight || !table.offsetWidth) return {};
    const width = Math.ceil(table.offsetWidth + 12);
    const height = Math.max(MIN_HEIGHT, Math.ceil(table.offsetHeight + 18));
    const fields: { width?: number, height?: number } = {};
    if (width > node.width) fields.width = width;
    if (growOnly ? height > node.height : height !== node.height) fields.height = height;
    return fields;
  }

  return { make, shell, viewport, table, initialFontSize, drawRows, measure };
}

/** Measure without installing controls, event listeners or observers. */
function measureTable(world: HTMLElement, node: CanvasNode) {
  const probe = world.ownerDocument.createElement("div");
  probe.className = "fc-frame fc-measure-hidden";
  probe.style.width = node.width + "px";
  world.append(probe);
  try {
    const surface = tableSurface(probe, node);
    surface.drawRows(readTable(node), surface.initialFontSize, null);
    return surface.measure();
  } finally {
    probe.remove();
  }
}

export { DEFAULT_FONT, MAX_FONT, measureTable, MIN_FONT, renderInline, tableSurface };
