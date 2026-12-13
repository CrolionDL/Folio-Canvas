/** @typedef {import("./types").ViewWindow} ViewWindow */
/** @typedef {"all" | "structure" | "format" | "fill"} TableSection */
/** @typedef {import("./types").CanvasNode} CanvasNode */
/** @typedef {{row:number, col:number}} CellPoint */
/** @typedef {{top:number, bottom:number, left:number, right:number}} CellRange */
/** @typedef {{grid:string[][], align:(string|null)[], background:(string|null)[][]}} TableModel */
/** @typedef {import("./popup").PopupAnchor} MenuAnchor */

import { positionPopup } from "./popup.js";
import { surfaceColors } from "./cards.js";
const MIN_FONT = 10;
const MAX_FONT = 64;
const DEFAULT_FONT = 13;
const MIN_HEIGHT = 48;

// Inline Markdown shown in cells: bold, italic, code and strikethrough. Source text is unchanged.
const INLINE = /(\*\*\*(?=\S)([\s\S]*?\S)\*\*\*)|(\*\*(?=\S)([\s\S]*?\S)\*\*)|(__(?=\S)([\s\S]*?\S)__)|(\*(?=[^\s*])([\s\S]*?[^\s*])\*)|(_(?=\S)([\s\S]*?\S)_)|(`([^`]+)`)|(~~(?=\S)([\s\S]*?\S)~~)/;

/** @param {HTMLElement} parent @param {string} text */
function renderInline(parent, text) {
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
    parent.append(/** @type {HTMLElement} */ (el));
    rest = rest.slice(match.index + match[0].length);
  }
}

/** Whether a cell's whole text carries the mark: `**` for bold, `*` for italic. */
/** @param {string} value @param {string} mark */
function cellHasMark(value, mark) {
  const text = String(value).trim();
  if (mark === "**") return text.length > 4 && /^\*\*[\s\S]*\*\*$/.test(text) || /^__[\s\S]+__$/.test(text);
  return text.length > 2 && (/^\*\*\*[\s\S]+\*\*\*$/.test(text) || /^\*(?!\*)[\s\S]*[^*]\*$/.test(text) || /^_(?!_)[\s\S]*[^_]_$/.test(text));
}

/** @param {string} value @param {string} mark @param {boolean} on */
function toggleCellMark(value, mark, on) {
  const source = String(value);
  const text = source.trim();
  if (!text) return source;
  const lead = source.slice(0, source.indexOf(text));
  const tail = source.slice(source.indexOf(text) + text.length);
  if (!on === !cellHasMark(text, mark)) return source;
  let next;
  if (on) next = mark + text + mark;
  else if (mark === "**") next = text.slice(2, -2);
  else next = text.startsWith("***") ? text.slice(1, -1) : text.slice(1, -1);
  return lead + next + tail;
}

/** @param {string[][]} rows */
function rectangularGrid(rows) {
  const width = rows.reduce((max, row) => Math.max(max, row.length), 0);
  return rows.map(row => Array.from({ length: width }, (_, col) => String(row[col] ?? "").replace(/\r\n?/g, "\n")));
}

/** @param {string[][]} rows */
function trimGrid(rows) {
  let height = 0;
  let width = 0;
  rows.forEach((row, index) => {
    for (let end = row.length; end > 0; end--) {
      if (row[end - 1] === "") continue;
      height = index + 1;
      width = Math.max(width, end);
      break;
    }
  });

  return rectangularGrid(rows.slice(0, height).map(row => row.slice(0, width)));
}

/** @param {string} value */
function parseTsv(value) {
  const text = String(value).replace(/^\uFEFF/, "");
  /** @type {string[][]} */
  const rows = [[]];
  let field = "";
  let quoted = false;
  let quoteStart = 0;

  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    const next = text[index + 1];

    if (quoted) {
      if (char === '"' && next === '"') {
        field += '"';
        index++;
      } else if (char === '"' && (next === undefined || /[\t\r\n]/.test(next))) {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"' && field === "") {
      quoted = true;
      quoteStart = index;
    } else if (char === "\t" || char === "\n" || char === "\r") {
      /** @type {string[]} */ (rows.at(-1)).push(field);
      field = "";
      if (char !== "\t") {
        if (char === "\r" && next === "\n") index++;
        rows.push([]);
      }
    } else {
      field += char;
    }
  }

  /** @type {string[]} */ (rows.at(-1)).push(quoted ? text.slice(quoteStart) : field);
  return trimGrid(rows);
}

/** @param {Node} element @returns {string} */
function readHtmlCell(element) {
  if (element.nodeType === 3) return element.nodeValue || "";
  if (element.nodeType !== 1) return "";
  if (/** @type {Element} */ (element).tagName === "BR") return "\n";
  if (["SCRIPT", "STYLE", "TEMPLATE"].includes(/** @type {Element} */ (element).tagName)) return "";
  return Array.from(element.childNodes, readHtmlCell).join("");
}

/** @param {string} html @param {DOMParser} [parser] */
function parseHtmlTable(html, parser) {
  const domParser = parser || (typeof DOMParser === "function" ? new DOMParser() : null);
  if (!html || !domParser) return [];

  const doc = domParser.parseFromString(html, "text/html");
  const table = doc.querySelector("table");
  if (!table) return [];

  const rows = Array.from(table.rows, row => {
    /** @type {string[]} */
    const values = [];
    for (const cell of row.cells) {
      values.push(readHtmlCell(cell).replace(/\u00a0/g, " "));
      for (let offset = 1; offset < cell.colSpan; offset++) values.push("");
    }
    return values;
  });
  return trimGrid(rows);
}

/** @param {string[][]} grid */
function isMultipleCells(grid) {
  return grid.length > 1 || (grid[0]?.length || 0) > 1;
}

/** @param {DataTransfer|null} dataTransfer @param {DOMParser} [parser] */
function gridFromClipboard(dataTransfer, parser) {
  if (!dataTransfer) return null;

  const fromHtml = parseHtmlTable(dataTransfer.getData("text/html"), parser);
  if (fromHtml.length) return isMultipleCells(fromHtml) ? fromHtml : null;

  const fromText = parseTsv(dataTransfer.getData("text/plain"));
  return isMultipleCells(fromText) ? fromText : null;
}

/** @param {string[][]} grid */
function gridToTsv(grid) {
  return grid.map(row => row.map(value => {
    const cell = String(value ?? "");
    return /[\t\r\n"]/.test(cell) ? '"' + cell.replace(/"/g, '""') + '"' : cell;
  }).join("\t")).join("\r\n");
}

/** @param {string} value */
function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>]/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[/** @type {"&" | "<" | ">"} */ (char)]);
}

/** @param {string[][]} grid */
function gridToHtml(grid) {
  const rows = grid.map(row => "<tr>" + row.map(value =>
    '<td style="white-space:pre-wrap">' + escapeHtml(value).replace(/\r\n?|\n/g, "<br>") + "</td>"
  ).join("") + "</tr>");
  return "<table><tbody>" + rows.join("") + "</tbody></table>";
}

/** @param {string} line */
function markdownCells(line) {
  const cells = [];
  let cell = "";
  let leadingPipe = false;
  let trailingPipe = false;

  for (let index = 0; index < line.length; index++) {
    const char = line[index];
    const next = line[index + 1];
    trailingPipe = false;

    if (char === "\\" && (next === "\\" || next === "|")) {
      cell += next;
      index++;
    } else if (char === "|") {
      if (index === 0) leadingPipe = true;
      cells.push(cell);
      cell = "";
      trailingPipe = true;
    } else {
      cell += char;
    }
  }

  if (!trailingPipe) cells.push(cell);
  return leadingPipe ? cells.slice(1) : cells;
}

/** @param {string} cell */
function decodeMarkdownCell(cell) {
  return cell.replace(/^[ \t]+|[ \t]+$/g, "").replace(/<br\s*\/?>|&(amp|lt|gt|#32|#9);/gi, (token, /** @type {string} */ entity) => {
    if (!entity) return "\n";
    return /** @type {Record<string,string>} */ (({ amp: "&", lt: "<", gt: ">", "#32": " ", "#9": "\t" }))[entity.toLowerCase()] || token;
  });
}

/** @param {string} cell */
function encodeMarkdownCell(cell) {
  return escapeHtml(cell)
    .replace(/\\/g, "\\\\")
    .replace(/\|/g, "\\|")
    .replace(/^[ \t]+|[ \t]+$/g, padding => padding.replace(/ /g, "&#32;").replace(/\t/g, "&#9;"))
    .replace(/\n/g, "<br>");
}

/** @param {string|undefined} value */
function parseMarkdownTable(value) {
  const lines = String(value ?? "").trim().split(/\r\n?|\n/).map(line => line.trim());
  const separator = lines[1] ? markdownCells(lines[1]).map(cell => cell.trim()) : [];
  const header = markdownCells(lines[0]).map(decodeMarkdownCell);
  if (!separator.length || separator.length !== header.length ||
      !separator.every(cell => /^:?-+:?$/.test(cell))) {
    return {
      grid: [[""], [String(value ?? "").replace(/\r\n?/g, "\n")]],
      align: [null]
    };
  }

  const align = separator.map(cell => {
    if (cell.endsWith(":")) return cell.startsWith(":") ? "center" : "right";
    return cell.startsWith(":") ? "left" : null;
  });
  const body = lines.slice(2).filter(line => line.length).map(line => markdownCells(line).map(decodeMarkdownCell));
  const grid = rectangularGrid([header, ...body]);
  if (grid.length === 1) grid.push(/** @type {string[]} */ (Array(grid[0].length)).fill(""));
  return { grid, align: grid[0].map((_, col) => align[col] || null) };
}

/** @param {string[][]} grid @param {(string|null)[]} [align] */
function gridToMarkdown(grid, align) {
  const separator = grid[0].map((_, col) => /** @type {Record<string,string>} */ ({
    left: ":---", center: ":---:", right: "---:"
  })[/** @type {string} */ (align?.[col])] || "---");
  /** @type {(cells:string[])=>string} */
  const row = cells => "| " + cells.join(" | ") + " |";
  return [row(grid[0].map(encodeMarkdownCell)), row(separator),
    ...grid.slice(1).map(cells => row(cells.map(encodeMarkdownCell)))].join("\n");
}

/** @param {string[][]} input @returns {{type:"text",text:string,folio:{kind:"table"}}} */
function tableFromGrid(input) {
  const grid = rectangularGrid(input);
  if (!grid.length || !grid[0].length) grid.splice(0, grid.length, [""], [""]);
  if (grid.length === 1) grid.push(/** @type {string[]} */ (Array(grid[0].length)).fill(""));
  return { type: "text", text: gridToMarkdown(grid), folio: { kind: "table" } };
}

/** @param {Pick<CanvasNode,"text"|"folio">} node @returns {TableModel} */
function readTable(node) {
  const model = /** @type {TableModel} */ (parseMarkdownTable(node.text));
  model.background = model.grid.map((row, index) => row.map((_, col) =>
    typeof node.folio?.cellBg?.[index]?.[col] === "string" ? node.folio.cellBg[index][col] : null
  ));
  return model;
}

/** @param {TableModel} model */
function appendEmptyRow(model) {
  model.grid.push(/** @type {string[]} */ (Array(model.align.length)).fill(""));
  model.background.push(/** @type {(string|null)[]} */ (Array(model.align.length)).fill(null));
}

/** @param {TableModel} model */
function appendEmptyColumn(model) {
  model.align.push(null);
  for (const row of model.grid) row.push("");
  for (const row of model.background) row.push(null);
}

/** @param {TableModel} model @param {string[][]} grid @param {number} top @param {number} left @param {boolean} replace */
function pasteGrid(model, grid, top, left, replace) {
  if (replace) return readTable(tableFromGrid(grid));

  while (model.align.length < left + grid[0].length) appendEmptyColumn(model);
  while (model.grid.length < top + grid.length) appendEmptyRow(model);
  grid.forEach((row, rowIndex) => row.forEach((cell, colIndex) => {
    model.grid[top + rowIndex][left + colIndex] = cell;
  }));
  return model;
}

/** @param {TableModel} model @param {number} top @param {number} bottom */
function deleteRows(model, top, bottom) {
  const firstBodyRow = Math.max(1, top);
  if (bottom < firstBodyRow) return;
  const length = bottom - firstBodyRow + 1;
  model.grid.splice(firstBodyRow, length);
  model.background.splice(firstBodyRow, length);
  if (model.grid.length === 1) appendEmptyRow(model);
}

/** @param {TableModel} model @param {number} left @param {number} right */
function deleteColumns(model, left, right) {
  const length = right - left + 1;
  model.align.splice(left, length);
  for (const row of model.grid) row.splice(left, length);
  for (const row of model.background) row.splice(left, length);
  if (!model.align.length) appendEmptyColumn(model);
}

/** @typedef {{width:number, cols:number[]}} FixedColumns */

/** Shared layout for visible tables and short-lived sizing probes.
 * @param {HTMLElement} host @param {CanvasNode} node
 */
function tableSurface(host, node) {
  const doc = host.ownerDocument;
  /** @template {keyof HTMLElementTagNameMap} K @param {K} tag @param {string} [className] */
  const make = (tag, className) => {
    const el = doc.createElement(tag);
    if (className) el.className = className;
    return el;
  };
  const shell = make("div", "fc-table-card");
  shell.dataset.fcTable = "true";
  shell.tabIndex = 0;
  shell.setAttribute("aria-label", "表格卡片");
  const viewport = make("div", "fc-table-viewport");
  const table = make("table", "fc-table");
  viewport.append(table);
  shell.append(viewport);
  host.append(shell);
  const initialFontSize = Math.max(MIN_FONT, Math.min(MAX_FONT, Number(node.folio?.fontSize) || DEFAULT_FONT));

  /** @param {TableModel} model @param {number} fontSize @param {FixedColumns | null} fixedColumns */
  function drawRows(model, fontSize, fixedColumns) {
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
        if (!rowIndex) cell.scope = "col";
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

  /** @param {boolean} [growOnly] @returns {{width?:number,height?:number}} */
  function measure(growOnly) {
    if (!table.offsetHeight || !table.offsetWidth) return {};
    const width = Math.ceil(table.offsetWidth + 12);
    const height = Math.max(MIN_HEIGHT, Math.ceil(table.offsetHeight + 18));
    const fields = {};
    if (width > node.width) fields.width = width;
    if (growOnly ? height > node.height : height !== node.height) fields.height = height;
    return fields;
  }

  return { make, shell, viewport, table, initialFontSize, drawRows, measure };
}

/** Measure without installing controls, event listeners or observers.
 * @param {HTMLElement} world @param {CanvasNode} node
 */
function measureTable(world, node) {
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

/**
 * @param {HTMLElement} host
 * @param {import("./types").CanvasNode} node
 * @param {import("./types").CardContext} ctx
 */
function renderTable(host, node, ctx) {
  const doc = host.ownerDocument;
  const win = /** @type {ViewWindow} */ (doc.defaultView);
  const { make, shell, viewport, table, initialFontSize, drawRows, measure } = tableSurface(host, node);
  const handle = make("div", "fc-table-drag");
  handle.title = "拖动表格卡片";
  const menuButton = make("button", "fc-table-more");
  menuButton.type = "button";
  menuButton.textContent = "⋯";
  menuButton.title = "表格选项";
  menuButton.setAttribute("aria-label", "表格选项");
  menuButton.setAttribute("aria-expanded", "false");
  const addRow = makeAdder("row", "在底部添加行", () => mutate(() => insertRow(model.grid.length)));
  const addColumn = makeAdder("column", "在右侧添加列", () => mutate(() => insertColumn(model.align.length)));
  shell.append(handle, addRow, addColumn, menuButton);

  let model = readTable(node);
  let fontSize = initialFontSize;
  let hasFontSize = node.folio?.fontSize != null;
  /** @type {HTMLTableCellElement[][]} */
  let cells = [];
  let active = { row: 0, col: 0 };
  /** @type {{ anchor: CellPoint, focus: CellPoint } | null} */
  let selection = null;
  let selected = false;
  /** @type {{ input: HTMLTextAreaElement, point: CellPoint } | null} */
  let editor = null;
  let editNeedsFit = false;
  /** @type {FixedColumns | null} */
  let fixedColumns = null;
  /** @type {{ id:number, x:number, y:number, point:CellPoint, extend:boolean, moved:boolean, shift:boolean, column:boolean, anchor:CellPoint } | null} */
  let pointer = null;
  /** @type {HTMLElement | null} */
  let menu = null;
  /** @type {HTMLElement | null} */
  let menuAnchor = null;
  /** @type {HTMLElement | null} */
  let cellBar = null;
  let disposed = false;
  const resize = win.ResizeObserver ? new win.ResizeObserver(positionAdders) : null;
  resize?.observe(viewport);
  resize?.observe(table);
  viewport.addEventListener("scroll", positionAdders);

  /** @param {string} axis @param {string} label @param {()=>void} run */
  function makeAdder(axis, label, run) {
    const button = make("button", "fc-table-add fc-table-add-" + axis);
    button.type = "button";
    button.setAttribute("aria-label", label);
    button.tabIndex = -1;
    button.dataset.canvasControl = "true";
    button.textContent = "+";
    button.addEventListener("pointerdown", event => event.preventDefault());
    button.addEventListener("click", event => {
      event.stopPropagation();
      chooseCard();
      run();
      shell.focus({ preventScroll: true });
    });
    return button;
  }

  function positionAdders() {
    const right = table.offsetWidth - viewport.scrollLeft;
    const bottom = table.offsetHeight - viewport.scrollTop;
    const left = viewport.offsetLeft;
    const top = viewport.offsetTop;
    addRow.hidden = bottom <= 0 || bottom > viewport.clientHeight + 1;
    addColumn.hidden = right <= 0 || right > viewport.clientWidth + 1;
    Object.assign(addRow.style, {
      left: left + "px", top: top + bottom + "px", width: Math.max(0, Math.min(right, viewport.clientWidth)) + "px",
    });
    Object.assign(addColumn.style, {
      left: left + right + "px", top: top + "px", height: Math.max(0, Math.min(bottom, viewport.clientHeight)) + "px",
    });
  }

  function allCells() {
    return { top: 0, left: 0, bottom: model.grid.length - 1, right: model.align.length - 1 };
  }

  function getRange() {
    const anchor = selection?.anchor || active;
    const focus = selection?.focus || active;
    return {
      top: Math.min(anchor.row, focus.row), left: Math.min(anchor.col, focus.col),
      bottom: Math.max(anchor.row, focus.row), right: Math.max(anchor.col, focus.col)
    };
  }

  /** @param {CellRange} range @param {CellPoint} point */
  function includes(range, point) {
    return point.row >= range.top && point.row <= range.bottom &&
      point.col >= range.left && point.col <= range.right;
  }

  /** @param {CellPoint} point */
  function clamp(point) {
    return {
      row: Math.max(0, Math.min(point.row, model.grid.length - 1)),
      col: Math.max(0, Math.min(point.col, model.align.length - 1))
    };
  }

  /** @param {CellPoint} a @param {CellPoint} b */
  function samePoint(a, b) {
    return a.row === b.row && a.col === b.col;
  }

  /** @param {EventTarget | null} target */
  function pointAt(target) {
    const cell = /** @type {Element | null} */ (target)?.closest?.("[data-fc-cell]");
    if (!cell || !table.contains(cell)) return null;
    return { row: Number(/** @type {HTMLElement} */ (cell).dataset.row), col: Number(/** @type {HTMLElement} */ (cell).dataset.col) };
  }

  /** @param {CellPoint} anchor @param {CellPoint} focus */
  function setSelection(anchor, focus) {
    const next = clamp(focus);
    active = next;
    selection = { anchor: clamp(anchor), focus: next };
    paintSelection();
  }

  /** @param {CellRange} range */
  function selectRange({ top, left, bottom, right }) {
    setSelection({ row: top, col: left }, { row: bottom, col: right });
  }

  function paintSelection() {
    const range = selection && getRange();
    cells.forEach((row, rowIndex) => row.forEach((cell, colIndex) => {
      const point = { row: rowIndex, col: colIndex };
      cell.classList.toggle("is-selected", selected && !!range && includes(range, point));
      cell.classList.toggle("is-active", selected && !!range && samePoint(active, point));
    }));
    updateCellBar();
  }

  /** @param {CellRange} [range] */
  function rangeValues(range = getRange()) {
    const values = [];
    for (let row = range.top; row <= range.bottom; row++)
      for (let col = range.left; col <= range.right; col++) values.push(model.grid[row][col]);
    return values;
  }

  /** @param {string} mark */
  function hasMark(mark) {
    const filled = rangeValues().filter(value => String(value).trim());
    return filled.length > 0 && filled.every(value => cellHasMark(value, mark));
  }

  /** @param {string} mark */
  function toggleMark(mark) {
    const on = !hasMark(mark);
    mutate(({ top, bottom, left, right }) => {
      for (let row = top; row <= bottom; row++)
        for (let col = left; col <= right; col++) model.grid[row][col] = toggleCellMark(model.grid[row][col], mark, on);
    });
  }

  /** @param {HTMLElement} parent @param {string} label @param {string} icon @param {(anchor:HTMLElement)=>void} run @param {string} [fallback] */
  function cellBarButton(parent, label, icon, run, fallback) {
    const button = make("button", "fc-cellbar-button");
    button.type = "button";
    button.setAttribute("aria-label", label);
    ctx.icon?.(button, icon);
    if (!button.querySelector("svg")) button.textContent = fallback || label;
    button.addEventListener("pointerdown", event => { event.preventDefault(); event.stopPropagation(); });
    button.addEventListener("click", event => {
      event.stopPropagation();
      run(button);
    });
    parent.append(button);
    return button;
  }

  /**
   * The floating cell bar: formatting for the selected cells, above them, like the text format bar.
   * It shows while cells are selected, and hides while a cell is edited or the pointer is down.
   */
  function updateCellBar() {
    const show = !disposed && selected && !!selection && !editor && !pointer && !menu;
    if (!show) {
      cellBar?.remove();
      cellBar = null;
      return;
    }
    if (!cellBar) {
      cellBar = make("div", "fc-cellbar");
      cellBar.setAttribute("role", "toolbar");
      cellBar.setAttribute("aria-label", "单元格格式");
      cellBar.addEventListener("pointerdown", event => event.stopPropagation());
      doc.body.append(cellBar);
    }
    const range = getRange();
    cellBar.replaceChildren();
    const group = () => {
      const el = make("div", "fc-cellbar-group");
      /** @type {HTMLElement} */ (cellBar).append(el);
      return el;
    };
    const marks = group();
    const bold = cellBarButton(marks, "粗体", "bold", () => toggleMark("**"), "B");
    bold.setAttribute("aria-pressed", String(hasMark("**")));
    const italic = cellBarButton(marks, "斜体", "italic", () => toggleMark("*"), "I");
    italic.setAttribute("aria-pressed", String(hasMark("*")));
    const aligns = group();
    const columns = model.align.slice(range.left, range.right + 1).map(value => value || "left");
    for (const [value, label] of [["left", "居左"], ["center", "居中"], ["right", "居右"]]) {
      const button = cellBarButton(aligns, label, "align-" + value,
        () => mutate(({ left, right }) => model.align.fill(value, left, right + 1)), label.slice(1));
      button.setAttribute("aria-pressed", String(columns.every(align => align === value)));
    }
    const fills = group();
    const current = model.background[active.row]?.[active.col];
    const fill = cellBarButton(fills, "单元格底色", "paint-bucket", anchor => toggleCellMenu(anchor, "fill"), "底色");
    fill.classList.add("has-chip");
    const chip = make("span", "fc-cellbar-chip");
    if (current) chip.style.background = current;
    chip.classList.toggle("is-empty", !current);
    fill.append(chip);
    const size = group();
    size.classList.add("fc-cellbar-size");
    /** @type {(delta:number)=>void} */
    const step = delta => mutate(() => {
      fontSize = Math.max(MIN_FONT, Math.min(MAX_FONT, fontSize + delta));
      hasFontSize = true;
    });
    cellBarButton(size, "缩小字号", "minus", () => step(-1), "−");
    const value = make("span", "fc-cellbar-value");
    value.textContent = String(fontSize);
    value.title = "表格字号";
    size.append(value);
    cellBarButton(size, "放大字号", "plus", () => step(1), "+");
    const more = group();
    cellBarButton(more, "行列", "table-2", anchor => toggleCellMenu(anchor, "structure"), "行列");
    positionCellBar();
  }

  /** @param {HTMLElement} anchor @param {TableSection} section */
  function toggleCellMenu(anchor, section) {
    if (menu && menuAnchor === anchor) return closeMenu();
    openMenu(anchor, section);
    menuAnchor = anchor;
  }

  function positionCellBar() {
    if (!cellBar || !selection) return;
    const range = getRange();
    const first = cells[range.top]?.[range.left]?.getBoundingClientRect();
    const last = cells[range.bottom]?.[range.right]?.getBoundingClientRect();
    if (!first || !last) return;
    /** @type {CellRange & {width?:number,height?:number}} */
    const box = { left: first.left, top: first.top, right: last.right, bottom: last.bottom };
    box.width = box.right - box.left;
    box.height = box.bottom - box.top;
    const view = host.closest(".fc-view") || host.closest(".fc-stage");
    // Centre over the selection, above it when there is room.
    const anchor = { ...box, left: box.left + box.width / 2 - cellBar.offsetWidth / 2 };
    anchor.right = anchor.left + cellBar.offsetWidth;
    positionPopup(cellBar, anchor, { within: view, side: "above", gap: 8 });
    const stage = host.closest(".fc-stage")?.getBoundingClientRect();
    cellBar.hidden = !!stage && (box.bottom < stage.top || box.top > stage.bottom || box.right < stage.left || box.left > stage.right);
  }

  /** @param {CellPoint} point */
  function revealCell(point) {
    const cellBounds = cells[point.row][point.col].getBoundingClientRect();
    const viewportBounds = viewport.getBoundingClientRect();
    const zoom = ctx.zoom?.() || 1;
    const right = viewportBounds.left + viewport.clientWidth * zoom;
    const bottom = viewportBounds.top + viewport.clientHeight * zoom;
    if (cellBounds.left < viewportBounds.left) viewport.scrollLeft += (cellBounds.left - viewportBounds.left) / zoom;
    else if (cellBounds.right > right) viewport.scrollLeft += (cellBounds.right - right) / zoom;
    if (cellBounds.top < viewportBounds.top) viewport.scrollTop += (cellBounds.top - viewportBounds.top) / zoom;
    else if (cellBounds.bottom > bottom) viewport.scrollTop += (cellBounds.bottom - bottom) / zoom;
  }

  function draw() {
    cells = drawRows(model, fontSize, fixedColumns);
    paintSelection();
    positionAdders();
  }

  function persist(growOnly = false) {
    /** @type {import("./types").FolioNodeData} */
    const folio = { ...node.folio, kind: "table" };
    if (hasFontSize) folio.fontSize = fontSize;
    if (folio.cellBg || model.background.some(row => row.some(Boolean))) folio.cellBg = model.background.map(row => row.slice());
    ctx.patch({ text: gridToMarkdown(model.grid, model.align), folio, ...measure(growOnly) });
  }

  /** @param {boolean} growOnly */
  function fit(growOnly) {
    const fields = measure(growOnly);
    if (Object.keys(fields).length) ctx.patch(fields, { history: false });
  }

  /** @param {boolean} growCard */
  function fitEditor(growCard) {
    if (!editor) return;
    const { input } = editor;
    // Measured at its natural height: the field's one row, or its text if that is taller.
    input.style.removeProperty("height");
    const scrollHeight = input.scrollHeight;
    input.style.height = Math.max(scrollHeight, fontSize * 1.45) + "px";
    if (growCard) fit(true);
  }

  function freezeColumns() {
    const zoom = ctx.zoom?.() || 1;
    const width = table.getBoundingClientRect().width / zoom;
    if (!width) return;
    fixedColumns = {
      width,
      cols: cells[0].map(cell => cell.getBoundingClientRect().width / zoom)
    };
  }

  /** @param {CellPoint|null} [next] @param {{defer?:boolean,focus?:boolean}} [options] */
  function finishEdit(next, options = {}) {
    if (!editor) return;
    const current = editor;
    editor = null;
    const { row, col } = current.point;
    const value = current.input.value;
    const changed = model.grid[row][col] !== value;
    model.grid[row][col] = value;
    if (!next) fixedColumns = null;
    draw();

    if (changed && !options.defer) persist(!!next);
    else if (!next && !options.defer && editNeedsFit) fit(false);
    if (!next) editNeedsFit = false;

    if (next) beginEdit(next);
    else {
      ctx.onEdit?.();
      if (options.focus) shell.focus({ preventScroll: true });
    }
  }

  /** @param {CellPoint} point */
  function beginEdit(point) {
    if (!fixedColumns) {
      freezeColumns();
      if (fixedColumns) draw();
    }
    setSelection(point, point);
    const input = make("textarea", "fc-table-editor");
    input.rows = 1;
    input.cols = 1;
    input.spellcheck = false;
    input.setAttribute("aria-label", "第 " + (point.row + 1) + " 行，第 " + (point.col + 1) + " 列");
    input.value = model.grid[point.row][point.col];
    editor = { input, point };
    updateCellBar();
    const cell = cells[point.row][point.col];
    cell.replaceChildren(input);
    cell.classList.add("has-editor");
    fitEditor(false);
    revealCell(point);
    input.focus({ preventScroll: true });
    input.setSelectionRange(input.value.length, input.value.length);
    ctx.onEdit?.();

    input.addEventListener("input", () => {
      if (editor?.input !== input) return;
      editNeedsFit = true;
      fitEditor(true);
    });
    input.addEventListener("blur", () => {
      queueMicrotask(() => {
        if (disposed || editor?.input !== input || menu?.contains(doc.activeElement)) return;
        finishEdit();
      });
    });
  }

  function chooseCard() {
    ctx.select();
    syncSelection();
  }

  function syncSelection() {
    const next = ctx.isSelected();
    if (selected === next) return;
    selected = next;
    shell.classList.toggle("is-card-selected", selected);
    addRow.tabIndex = addColumn.tabIndex = selected ? 0 : -1;
    if (!selected) {
      selection = null;
      active = { row: 0, col: 0 };
      stopPointer();
      closeMenu();
      finishEdit();
    }
    paintSelection();
  }

  /** @param {PointerEvent} event */
  function onPointerDown(event) {
    if (event.button !== 0 || ctx.boardOwnsPointer?.()) return;
    if (!ctx.isSelected() && (event.shiftKey || event.ctrlKey || event.metaKey)) return;
    event.stopPropagation();
    if (/** @type {Element} */ (event.target) === editor?.input || /** @type {Element} */ (event.target).closest("button")) return;

    if (!ctx.isSelected()) {
      // The board decides what the press picks (a container holding the table, or the table).
      ctx.move(event);
      syncSelection();
      return;
    }

    const point = pointAt(event.target);
    if (!point) {
      finishEdit();
      ctx.move(event);
      return;
    }

    const cellRange = selection && getRange();
    const extend = event.shiftKey || (!!cellRange && includes(cellRange, point) && !event.ctrlKey && !event.metaKey);
    stopPointer();
    pointer = {
      id: event.pointerId, x: event.clientX, y: event.clientY, point, extend, moved: false,
      shift: event.shiftKey, column: event.ctrlKey || event.metaKey,
      anchor: event.shiftKey ? selection?.anchor || active : point
    };
    doc.addEventListener("pointermove", onPointerMove, true);
    doc.addEventListener("pointerup", onPointerEnd, true);
    doc.addEventListener("pointercancel", onPointerEnd, true);
    updateCellBar();
    // ⌘/Ctrl picks a column here; handed to the board it would toggle the card out of the selection.
    if (extend || pointer.column) event.preventDefault();
    else ctx.move(event);
  }

  /** @param {PointerEvent} event */
  function onPointerMove(event) {
    if (!pointer || pointer.id !== event.pointerId) return;
    if (!pointer.moved && Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) >= 3) pointer.moved = true;
    if (!pointer.moved || !pointer.extend) return;

    const point = pointAt(doc.elementFromPoint(event.clientX, event.clientY));
    if (!point) return;
    if (editor) finishEdit();
    setSelection(pointer.anchor, point);
  }

  /** @param {PointerEvent} event */
  function onPointerEnd(event) {
    if (!pointer || pointer.id !== event.pointerId) return;
    const current = pointer;
    stopPointer();
    if (event.type === "pointercancel" || current.moved) return;

    if (editor && !samePoint(editor.point, current.point)) finishEdit();
    if (current.shift) setSelection(current.anchor, current.point);
    else if (current.column) selectRange({ ...allCells(), left: current.point.col, right: current.point.col });
    else setSelection(current.point, current.point);
    if (!editor) shell.focus({ preventScroll: true });
  }

  function stopPointer() {
    if (!pointer) return;
    pointer = null;
    doc.removeEventListener("pointermove", onPointerMove, true);
    doc.removeEventListener("pointerup", onPointerEnd, true);
    doc.removeEventListener("pointercancel", onPointerEnd, true);
    if (!disposed) updateCellBar();
  }

  /** @param {ClipboardEvent} event */
  function handleCopy(event) {
    if (!ctx.isSelected() || editor || !event.clipboardData) return false;
    const { top, left, bottom, right } = selection ? getRange() : allCells();
    const grid = model.grid.slice(top, bottom + 1).map(row => row.slice(left, right + 1));
    event.clipboardData.setData("text/plain", gridToTsv(grid));
    event.clipboardData.setData("text/html", gridToHtml(grid));
    event.preventDefault();
    event.stopPropagation();
    return true;
  }

  /** @param {ClipboardEvent} event */
  function handlePaste(event) {
    if (!ctx.isSelected()) return false;
    const grid = gridFromClipboard(event.clipboardData);
    if (!grid) return false;

    const range = getRange();
    const full = allCells();
    const replace = !editor && !!selection && range.top === 0 && range.left === 0 &&
      range.bottom === full.bottom && range.right === full.right;
    const top = editor?.point.row ?? range.top;
    const left = editor?.point.col ?? range.left;
    editor = null;
    editNeedsFit = false;
    fixedColumns = null;
    model = pasteGrid(model, grid, top, left, replace);
    selection = null;
    draw();
    selectRange({ top, left, bottom: top + grid.length - 1, right: left + grid[0].length - 1 });
    persist();
    shell.focus({ preventScroll: true });
    event.preventDefault();
    event.stopPropagation();
    return true;
  }

  /** @param {KeyboardEvent} event */
  function onKeyDown(event) {
    if (event.isComposing) {
      event.stopPropagation();
      return;
    }

    let next = null;
    if (editor) {
      event.stopPropagation();
      const { row, col } = editor.point;
      if (event.key === "Escape") {
        event.preventDefault();
        finishEdit(null, { focus: true });
      } else if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        next = row < model.grid.length - 1 ? { row: row + 1, col } : null;
        finishEdit(next, { focus: true });
      } else if (event.key === "Tab") {
        event.preventDefault();
        const stride = model.align.length;
        const index = row * stride + col + (event.shiftKey ? -1 : 1);
        next = index >= 0 && index < model.grid.length * stride ?
          { row: Math.floor(index / stride), col: index % stride } : null;
        finishEdit(next, { focus: true });
      }
      return;
    }

    const { row, col } = active;
    switch (event.key) {
      case "ArrowUp": next = { row: row - 1, col }; break;
      case "ArrowDown": next = { row: row + 1, col }; break;
      case "ArrowLeft": next = { row, col: col - 1 }; break;
      case "ArrowRight": next = { row, col: col + 1 }; break;
      case "Enter":
      case "F2":
        beginEdit(active);
        break;
      case "a":
      case "A":
        if (!(event.ctrlKey || event.metaKey)) return;
        selectRange(allCells());
        break;
      case "Escape":
        selection = null;
        paintSelection();
        break;
      case "Delete":
      case "Backspace":
        if (!selection) return;
        mutate(() => {
          const { top, left, bottom, right } = getRange();
          for (let r = top; r <= bottom; r++) model.grid[r].fill("", left, right + 1);
        });
        break;
      default:
        return;
    }
    if (next) {
      setSelection(event.shiftKey ? selection?.anchor || active : next, next);
      revealCell(active);
    }
    event.preventDefault();
    event.stopPropagation();
  }

  /** @param {(range:CellRange)=>void} update */
  function mutate(update) {
    finishEdit(null, { defer: true });
    update(getRange());
    active = clamp(active);
    if (selection) selection = { anchor: clamp(selection.anchor), focus: clamp(selection.focus) };
    draw();
    persist();
  }

  /** @param {number} index */
  function insertRow(index) {
    model.grid.splice(index, 0, /** @type {string[]} */ (Array(model.align.length)).fill(""));
    model.background.splice(index, 0, /** @type {(string|null)[]} */ (Array(model.align.length)).fill(null));
  }

  /** @param {number} index */
  function insertColumn(index) {
    model.align.splice(index, 0, null);
    for (const row of model.grid) row.splice(index, 0, "");
    for (const row of model.background) row.splice(index, 0, null);
  }

  function closeMenu() {
    if (!menu) return;
    menu.remove();
    menu = null;
    menuAnchor?.setAttribute("aria-expanded", "false");
    menuAnchor = null;
    menuButton.setAttribute("aria-expanded", "false");
    doc.removeEventListener("pointerdown", onOutsidePress, true);
    if (!disposed) updateCellBar();
  }

  /** @param {MenuAnchor} anchor @param {TableSection} [section] */
  function openMenu(anchor, section = "all") {
    closeMenu();
    const panel = make("div", "fc-table-menu");
    menu = panel;
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", { all: "表格选项", structure: "行列", format: "格式", fill: "单元格底色" }[section]);
    panel.addEventListener("pointerdown", event => event.stopPropagation());
    panel.addEventListener("keydown", event => {
      event.stopPropagation();
      if (event.key !== "Escape") return;
      closeMenu();
      (editor?.input || shell).focus({ preventScroll: true });
    });

    const divider = () => panel.append(make("div", "fc-table-menu-divider"));
    /** @param {string} label @param {()=>void} run @param {string} icon */
    const action = (label, run, icon, danger = false) => {
      const button = make("button");
      button.type = "button";
      button.classList.toggle("is-danger", danger);
      ctx.icon?.(button, icon);
      button.append(label);
      button.addEventListener("click", () => {
        closeMenu();
        run();
        (editor?.input || shell).focus({ preventScroll: true });
      });
      panel.append(button);
    };

    if (section !== "format" && section !== "fill") {
      action("选择行", () => selectRange({ ...allCells(), top: getRange().top, bottom: getRange().bottom }), "rows-2");
      action("选择列", () => selectRange({ ...allCells(), left: getRange().left, right: getRange().right }), "columns-2");
      action("全选", () => selectRange(allCells()), "scan");
      divider();
      action("插入行", () => mutate(range => insertRow(range.bottom + 1)), "plus");
      action("插入列", () => mutate(range => insertColumn(range.right + 1)), "plus");
      action("删除选中行", () => mutate(range => deleteRows(model, range.top, range.bottom)), "trash-2", true);
      action("删除选中列", () => mutate(range => deleteColumns(model, range.left, range.right)), "trash-2", true);
    }

    if (section === "fill") {
      /** @type {(color:string|null)=>void} */
      const updateColor = color => mutate(({ top, bottom, left, right }) => {
        for (let row = top; row <= bottom; row++) model.background[row].fill(color, left, right + 1);
      });
      surfaceColors(panel, "单元格底色", model.background[active.row][active.col], color => { closeMenu(); updateColor(color || null); }, {
        empty: "跟随表格", customLabel: "单元格底色自定义颜色", defaultColor: "#ddd6fe",
      });
    } else if (section !== "structure") {
      if (section === "all") divider();
      for (const [value, label] of [["left", "居左"], ["center", "居中"], ["right", "居右"]]) {
        action(label, () => mutate(range => model.align.fill(value, range.left, range.right + 1)), "align-" + value);
      }
      divider();

      const fontLabel = make("label");
      fontLabel.append("字号");
      const font = make("input");
      font.type = "number";
      font.min = String(MIN_FONT);
      font.max = String(MAX_FONT);
      font.value = String(fontSize);
      font.addEventListener("change", () => {
        mutate(() => {
          fontSize = Math.max(MIN_FONT, Math.min(MAX_FONT, Number(font.value) || DEFAULT_FONT));
          hasFontSize = true;
        });
        font.value = String(fontSize);
      });
      fontLabel.append(font);
      panel.append(fontLabel);

      /** @type {(color:string|null)=>void} */
      const updateColor = color => mutate(({ top, bottom, left, right }) => {
        for (let row = top; row <= bottom; row++) model.background[row].fill(color, left, right + 1);
      });
      const currentColor = model.background[active.row][active.col];
      surfaceColors(panel, "单元格底色", currentColor, color => updateColor(color || null), {
        empty: "跟随表格", customLabel: "单元格底色自定义颜色", defaultColor: "#ddd6fe",
      });
      action("清除底色", () => updateColor(null), "eraser");
    }

    doc.body.append(panel);
    doc.addEventListener("pointerdown", onOutsidePress, true);
    positionPopup(panel, anchor, { within: host.closest(".fc-view"), gap: anchor.getBoundingClientRect ? 6 : 0 });
    menuButton.setAttribute("aria-expanded", "true");
    updateCellBar();
    return panel;
  }

  /** @param {PointerEvent} event */
  function onOutsidePress(event) {
    if (menu && !menu.contains(/** @type {Node | null} */ (event.target)) && !menuButton.contains(/** @type {Node | null} */ (event.target)) && !menuAnchor?.contains(/** @type {Node | null} */ (event.target))) closeMenu();
  }

  function dispose() {
    disposed = true;
    stopPointer();
    editor = null;
    closeMenu();
    cellBar?.remove();
    cellBar = null;
    resize?.disconnect();
    shell.remove();
  }

  shell.addEventListener("pointerdown", onPointerDown);
  shell.addEventListener("dblclick", event => {
    if (event.target === editor?.input) return;
    const point = pointAt(event.target);
    if (!point) return;
    event.preventDefault();
    event.stopPropagation();
    chooseCard();
    if (editor) finishEdit();
    beginEdit(point);
  });
  shell.addEventListener("contextmenu", event => {
    event.stopPropagation();
    if (event.target === editor?.input) return;
    event.preventDefault();
    chooseCard();
    const point = pointAt(event.target);
    if (point && (!selection || !includes(getRange(), point))) setSelection(point, point);
    openMenu({ left: event.clientX, top: event.clientY, bottom: event.clientY });
  });
  shell.addEventListener("keydown", onKeyDown);
  shell.addEventListener("copy", handleCopy);
  shell.addEventListener("paste", handlePaste);
  menuButton.addEventListener("pointerdown", event => event.preventDefault());
  menuButton.addEventListener("click", event => {
    event.stopPropagation();
    chooseCard();
    if (menu) closeMenu();
    else {
      const panel = openMenu(menuButton);
      if (event.detail === 0) panel.querySelector("button")?.focus({ preventScroll: true });
    }
  });
  /** @param {HTMLElement} anchor @param {TableSection} section */
  function openFromToolbar(anchor, section) {
    if (menu && menuAnchor === anchor) {
      closeMenu();
      return;
    }
    const panel = openMenu(anchor, section);
    menuAnchor = anchor;
    anchor.setAttribute("aria-expanded", "true");
    panel.querySelector("button")?.focus({ preventScroll: true });
  }

  draw();
  syncSelection();
  return {
    syncSelection, handleCopy, handlePaste, dispose, measure,
    closeTools: closeMenu,
    // Cell formatting lives in the floating cell bar; the card toolbar keeps card-level actions.
    /** @type {() => import("./types").ToolCommand[]} */
    getTools: () => [
      { label: "编辑单元格", icon: "square-pen", run: () => { if (!editor) beginEdit(active); } },
      { label: "行列", icon: "table-2", popup: true, run: anchor => openFromToolbar(anchor, "structure") }
    ],
    reposition: positionCellBar,
    edit: () => { if (!editor) beginEdit(active); },
    finish: () => finishEdit(),
    isEditing: () => !!editor
  };
}

export {
  renderTable, measureTable, renderInline, cellHasMark, toggleCellMark, gridFromClipboard, tableFromGrid,
  parseTsv, parseHtmlTable, gridToTsv, gridToHtml,
  parseMarkdownTable, gridToMarkdown, readTable, pasteGrid, deleteRows, deleteColumns
};
