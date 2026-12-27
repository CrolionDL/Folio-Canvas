import type { CanvasNode } from "../../types/canvas.ts";

type TableModel = {
  grid: string[][];
  align: (string | null)[];
  background: (string | null)[][];
};

// Inline Markdown shown in cells: bold, italic, code and strikethrough. Source text is unchanged.
const INLINE = /(\*\*\*(?=\S)([\s\S]*?\S)\*\*\*)|(\*\*(?=\S)([\s\S]*?\S)\*\*)|(__(?=\S)([\s\S]*?\S)__)|(\*(?=[^\s*])([\s\S]*?[^\s*])\*)|(_(?=\S)([\s\S]*?\S)_)|(`([^`]+)`)|(~~(?=\S)([\s\S]*?\S)~~)/;

/** Whether a cell's whole text carries the mark: `**` for bold, `*` for italic. */
function cellHasMark(value: string, mark: string) {
  const text = String(value).trim();
  if (mark === "**") return text.length > 4 && /^\*\*[\s\S]*\*\*$/.test(text) || /^__[\s\S]+__$/.test(text);
  return text.length > 2 && (/^\*\*\*[\s\S]+\*\*\*$/.test(text) || /^\*(?!\*)[\s\S]*[^*]\*$/.test(text) || /^_(?!_)[\s\S]*[^_]_$/.test(text));
}

function toggleCellMark(value: string, mark: string, on: boolean) {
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

function rectangularGrid(rows: string[][]) {
  const width = rows.reduce((max, row) => Math.max(max, row.length), 0);
  return rows.map(row => Array.from({ length: width }, (_, col) => String(row[col] ?? "").replace(/\r\n?/g, "\n")));
}

function trimGrid(rows: string[][]) {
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

function parseTsv(value: string) {
  const text = String(value).replace(/^\uFEFF/, "");
  const rows: string[][] = [[]];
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
      (rows.at(-1) as string[]).push(field);
      field = "";
      if (char !== "\t") {
        if (char === "\r" && next === "\n") index++;
        rows.push([]);
      }
    } else {
      field += char;
    }
  }

  (rows.at(-1) as string[]).push(quoted ? text.slice(quoteStart) : field);
  return trimGrid(rows);
}

function readHtmlCell(element: Node): string {
  if (element.nodeType === 3) return element.nodeValue || "";
  if (element.nodeType !== 1) return "";
  if ((element as Element).tagName === "BR") return "\n";
  if (["SCRIPT", "STYLE", "TEMPLATE"].includes((element as Element).tagName)) return "";
  return Array.from(element.childNodes, readHtmlCell).join("");
}

/** Both note and card paste place a merged cell at its top left and reserve the covered slots. */
export function htmlTableGrid(table: HTMLTableElement, read: (cell: HTMLTableCellElement, row: number, col: number) => string) {
  const rows = Array.from(table.rows);
  const grid: string[][] = rows.map(() => []);
  let end = 0;
  rows.forEach((row, top) => {
    // A rowspan, including rowspan=0 (all remaining rows), ends at its row group.
    if (top === end) {
      while (end < rows.length && rows[end].parentElement === row.parentElement) end++;
    }
    let col = 0;
    for (const cell of row.cells) {
      while (grid[top][col] !== undefined) col++;
      const bottom = cell.rowSpan === 0 ? end : Math.min(end, top + cell.rowSpan);
      for (let r = top; r < bottom; r++)
        for (let c = col; c < col + cell.colSpan; c++) grid[r][c] = "";
      grid[top][col] = read(cell, top, col);
      col += cell.colSpan;
    }
  });
  return trimGrid(grid.map(row => Array.from(row, text => text ?? "")));
}

function parseHtmlTable(html: string, parser?: DOMParser) {
  const domParser = parser || (typeof DOMParser === "function" ? new DOMParser() : null);
  if (!html || !domParser) return [];

  const doc = domParser.parseFromString(html, "text/html");
  const table = doc.querySelector("table");
  if (!table) return [];

  return htmlTableGrid(table, cell => readHtmlCell(cell).replace(/\u00a0/g, " "));
}

function isMultipleCells(grid: string[][]) {
  return grid.length > 1 || (grid[0]?.length || 0) > 1;
}

/**
 * The cells on the clipboard: an HTML table, or tab-separated text. Pasted into a table, lines
 * without tabs fill a column. `columns`: only a real table, as a new card on the board takes it,
 * an HTML table or text with tab-separated columns; lines of ordinary text are not a table.
 */
function gridFromClipboard(dataTransfer: DataTransfer|null, parser?: DOMParser, { columns = false } = {}) {
  if (!dataTransfer) return null;

  const fromHtml = parseHtmlTable(dataTransfer.getData("text/html"), parser);
  if (fromHtml.length) return isMultipleCells(fromHtml) ? fromHtml : null;

  const plain = dataTransfer.getData("text/plain");
  if (columns && !plain.includes("\t")) return null;
  const fromText = parseTsv(plain);
  if (columns) return fromText.some(row => row.length > 1) ? fromText : null;
  return isMultipleCells(fromText) ? fromText : null;
}

function gridToTsv(grid: string[][]) {
  return grid.map(row => row.map(value => {
    const cell = String(value ?? "");
    return /[\t\r\n"]/.test(cell) ? '"' + cell.replace(/"/g, '""') + '"' : cell;
  }).join("\t")).join("\r\n");
}

function escapeHtml(value: string) {
  return String(value ?? "").replace(/[&<>]/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[(char as "&" | "<" | ">")]);
}

function gridToHtml(grid: string[][]) {
  const rows = grid.map(row => "<tr>" + row.map(value =>
    '<td style="white-space:pre-wrap">' + escapeHtml(value).replace(/\r\n?|\n/g, "<br>") + "</td>"
  ).join("") + "</tr>");
  return "<table><tbody>" + rows.join("") + "</tbody></table>";
}

function markdownCells(line: string) {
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

function decodeMarkdownCell(cell: string) {
  return cell.replace(/^[ \t]+|[ \t]+$/g, "").replace(/<br\s*\/?>|&(amp|lt|gt|#32|#9);/gi, (token, entity: string) => {
    if (!entity) return "\n";
    return (({ amp: "&", lt: "<", gt: ">", "#32": " ", "#9": "\t" }) as Record<string,string>)[entity.toLowerCase()] || token;
  });
}

function encodeMarkdownCell(cell: string) {
  return escapeHtml(cell)
    .replace(/\\/g, "\\\\")
    .replace(/\|/g, "\\|")
    .replace(/^[ \t]+|[ \t]+$/g, padding => padding.replace(/ /g, "&#32;").replace(/\t/g, "&#9;"))
    .replace(/\n/g, "<br>");
}

function parseMarkdownTable(value: string|undefined) {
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
  if (grid.length === 1) grid.push((Array(grid[0].length) as string[]).fill(""));
  return { grid, align: grid[0].map((_, col) => align[col] || null) };
}

function gridToMarkdown(grid: string[][], align?: (string|null)[]) {
  const separator = grid[0].map((_, col) => ({
    left: ":---", center: ":---:", right: "---:"
  } as Record<string,string>)[(align?.[col] as string)] || "---");
  const row: (cells:string[])=>string = cells => "| " + cells.join(" | ") + " |";
  return [row(grid[0].map(encodeMarkdownCell)), row(separator),
    ...grid.slice(1).map(cells => row(cells.map(encodeMarkdownCell)))].join("\n");
}

function tableFromGrid(input: string[][]): import("../../types/canvas.ts").TextCardFields<"table"> {
  const grid = rectangularGrid(input);
  if (!grid.length || !grid[0].length) grid.splice(0, grid.length, [""], [""]);
  if (grid.length === 1) grid.push((Array(grid[0].length) as string[]).fill(""));
  return { type: "text", text: gridToMarkdown(grid), folio: { kind: "table" } };
}

function readTable(node: Pick<CanvasNode,"text"|"folio">): TableModel {
  const model = (parseMarkdownTable(node.text) as TableModel);
  model.background = model.grid.map((row, index) => row.map((_, col) =>
    typeof node.folio?.cellBg?.[index]?.[col] === "string" ? node.folio.cellBg[index][col] : null
  ));
  return model;
}

function appendEmptyRow(model: TableModel) {
  model.grid.push((Array(model.align.length) as string[]).fill(""));
  model.background.push((Array(model.align.length) as (string|null)[]).fill(null));
}

function appendEmptyColumn(model: TableModel) {
  model.align.push(null);
  for (const row of model.grid) row.push("");
  for (const row of model.background) row.push(null);
}

function pasteGrid(model: TableModel, grid: string[][], top: number, left: number, replace: boolean) {
  if (replace) return readTable(tableFromGrid(grid));

  while (model.align.length < left + grid[0].length) appendEmptyColumn(model);
  while (model.grid.length < top + grid.length) appendEmptyRow(model);
  grid.forEach((row, rowIndex) => row.forEach((cell, colIndex) => {
    model.grid[top + rowIndex][left + colIndex] = cell;
  }));
  return model;
}

function deleteRows(model: TableModel, top: number, bottom: number) {
  const firstBodyRow = Math.max(1, top);
  if (bottom < firstBodyRow) return;
  const length = bottom - firstBodyRow + 1;
  model.grid.splice(firstBodyRow, length);
  model.background.splice(firstBodyRow, length);
  if (model.grid.length === 1) appendEmptyRow(model);
}

function deleteColumns(model: TableModel, left: number, right: number) {
  const length = right - left + 1;
  model.align.splice(left, length);
  for (const row of model.grid) row.splice(left, length);
  for (const row of model.background) row.splice(left, length);
  if (!model.align.length) appendEmptyColumn(model);
}

type FixedColumns = {
  width: number;
  cols: number[];
};

export {
  cellHasMark, deleteColumns, deleteRows, gridFromClipboard, gridToHtml, gridToMarkdown, gridToTsv,
  INLINE, parseHtmlTable, parseMarkdownTable, parseTsv, pasteGrid, readTable, tableFromGrid,
  toggleCellMark, trimGrid, type FixedColumns, type TableModel,
};
