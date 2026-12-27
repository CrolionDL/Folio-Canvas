import { htmlToMarkdown, type Editor } from "obsidian";
import { trimGrid } from "../cards/table/model.ts";

/** Cell content a Markdown table cannot hold on one line, or that Obsidian saves as an attachment. */
const RICH = "table, img, svg, video, audio, iframe, ul, ol, pre, blockquote, h1, h2, h3, h4, h5, h6";
const ALIGN: Record<string, string> = { left: ":--", center: ":-:", right: "--:" };

/** A cell as one line of Markdown. Obsidian converts its links and emphasis. */
function cellText(cell: Element) {
  const text = cell.childElementCount
    ? htmlToMarkdown(cell.innerHTML)
    // Excel wraps long lines in its HTML; those breaks are only spaces.
    : (cell.textContent ?? "").replace(/[ \t\r\n]+/g, " ");
  return text.replace(/\u00a0/g, " ").trim().replace(/\s*[\r\n]\s*/g, "<br>").replace(/\\?\|/g, "\\|");
}

/**
 * The Markdown for copied spreadsheet cells, or null when Obsidian should paste them itself.
 *
 * Spreadsheets mark no header cells, so Obsidian puts an empty header row on top and the titles
 * become the first body row. Here the first row is the header, and merged cells leave empty ones.
 */
export function sheetMarkdown(html: string): string | null {
  if (!/<table[\s>]/i.test(html)) return null;
  const { body } = new DOMParser().parseFromString(html, "text/html");
  for (const el of Array.from(body.querySelectorAll("style, script, template"))) el.remove();
  const table = body.querySelector("table");
  // A table with a marked header already pastes well.
  if (!table || table.tHead || table.querySelector(RICH)) return null;
  table.remove();
  // Part of a longer passage, such as a web page.
  if (body.textContent?.trim() || body.querySelector(RICH)) return null;

  const rows = Array.from(table.rows);
  const cells: string[][] = rows.map(() => []);
  const align: string[] = [];
  rows.forEach((row, top) => {
    let col = 0;
    for (const cell of Array.from(row.cells)) {
      while (cells[top][col] !== undefined) col++;
      const bottom = cell.rowSpan ? Math.min(rows.length, top + cell.rowSpan) : rows.length;
      for (let r = top; r < bottom; r++)
        for (let c = col; c < col + cell.colSpan; c++) cells[r][c] = "";
      cells[top][col] = cellText(cell);
      if (!top) align[col] = ALIGN[(cell.getAttribute("align") ?? "").toLowerCase()];
      col += cell.colSpan;
    }
  });
  // Rows can have gaps where a merged cell above reaches further right.
  const grid = trimGrid(cells.map(row => Array.from(row, text => text ?? "")));
  if (!grid.length || (grid.length === 1 && grid[0].length === 1)) return null;
  const line = (row: string[]) => "| " + row.join(" | ") + " |";
  return [line(grid[0]), line(grid[0].map((_, col) => align[col] ?? "---")), ...grid.slice(1).map(line)].join("\n");
}

/** Pastes copied spreadsheet cells into a note as one table, apart from the text around it. */
export function pasteSheet(event: ClipboardEvent, editor: Editor) {
  const data = event.clipboardData;
  if (event.defaultPrevented || !data) return;
  // Copied in Obsidian: it carries its own Markdown.
  if (data.getData("text/markdown") || data.getData("obsidian/table")) return;
  const html = data.getData("text/html");
  if (!html || html.includes("<!-- obsidian -->")) return;
  // Inside a table in live preview, Obsidian fills the cell being edited.
  if ((event.target as Element | null)?.closest?.(".cm-table-widget")) return;
  if (editor.listSelections().length > 1) return;
  const table = sheetMarkdown(html);
  if (!table) return;

  const from = editor.getCursor("from"), to = editor.getCursor("to");
  // Text on the neighbouring lines would join the table or keep it from being one.
  const blank = (line: number) => line < 0 || line > editor.lastLine() || !editor.getLine(line).trim();
  const before = editor.getLine(from.line).slice(0, from.ch).trim() ? "\n\n" : blank(from.line - 1) ? "" : "\n";
  const after = editor.getLine(to.line).slice(to.ch).trim() ? "\n\n" : blank(to.line + 1) ? "" : "\n";
  event.preventDefault();
  editor.replaceSelection(before + table + after, "input.paste");
}
