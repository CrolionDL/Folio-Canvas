"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const {
  deleteColumns, deleteRows, gridFromClipboard, gridToHtml, gridToMarkdown, gridToTsv,
  parseHtmlTable, parseMarkdownTable, parseTsv, pasteGrid, readTable, tableFromGrid
} = require("../src/cards/table/model.ts");

function clipboard(plain, html = "") {
  return { getData: type => type === "text/plain" ? plain : html };
}

function mockTableParser(rows) {
  const text = nodeValue => ({ nodeType: 3, nodeValue });
  const child = tagName => ({ nodeType: 1, tagName, childNodes: [] });
  const table = { rows: rows.map(row => ({ cells: row.map(({ value, colSpan = 1, rowSpan = 1, tagName = "TD" }) => ({
    nodeType: 1, tagName, colSpan, rowSpan,
    childNodes: value.split("\n").flatMap((line, index) => index ? [child("BR"), text(line)] : [text(line)])
  })) })) };

  return { parseFromString: () => ({ querySelector: selector => selector === "table" ? table : null }) };
}

test("row spans can start after a gap and end at the last row", () => {
  const parser = mockTableParser([
    [{ value: "A" }, { value: "B", rowSpan: 0 }, { value: "C" }],
    [{ value: "D", rowSpan: 2 }, { value: "E" }],
    [{ value: "F" }]
  ]);
  assert.deepEqual(parseHtmlTable("table", parser), [["A", "B", "C"], ["D", "", "E"], ["", "", "F"]]);
});

test("Excel TSV retains quoted tabs, doubled quotes and CRLF line breaks", () => {
  const input = '产品\t备注\r\nA\t"多行\r\n含\t制表符和""引号"""\r\n';
  assert.deepEqual(parseTsv(input), [["产品", "备注"], ["A", '多行\n含\t制表符和"引号"']]);
});

test("TSV copy round-trips mixed values and preserves leading or trailing whitespace", () => {
  const grid = [["007", ' "quote" '], ["line\nbreak", "one\ttwo"], ["", "\t"]];
  assert.deepEqual(parseTsv(gridToTsv(grid)), grid);
});

test("clip trailing empty rows and columns while retaining interior blanks", () => {
  assert.deepEqual(parseTsv("\tA\t\t\r\n\t\t\t\r\nB\t\t\t\r\n\t\t\t"), [
    ["", "A"], ["", ""], ["B", ""]
  ]);
});

test("pure text and explicitly single-cell HTML stay eligible for normal text paste", () => {
  assert.equal(gridFromClipboard(clipboard("hello")), null);
  const parser = mockTableParser([[{ value: "line 1\nline 2" }]]);
  assert.equal(gridFromClipboard(clipboard("line 1\nline 2", "<table>…</table>"), parser), null);
  assert.deepEqual(gridFromClipboard(clipboard("A\nB")), [["A"], ["B"]]);
  assert.deepEqual(gridFromClipboard(clipboard("A\tB")), [["A", "B"]]);
});

test("a new card takes only a real table: lines of text without tabs stay text", () => {
  const columns = { columns: true };
  assert.equal(gridFromClipboard(clipboard("first line\nsecond line\nthird"), undefined, columns), null);
  assert.equal(gridFromClipboard(clipboard("only one line"), undefined, columns), null);
  assert.deepEqual(gridFromClipboard(clipboard("A\tB\r\n1\t2"), undefined, columns), [["A", "B"], ["1", "2"]]);
  // A quoted cell may hold line breaks; the tab still makes it a table.
  assert.deepEqual(gridFromClipboard(clipboard('One\tTwo\n1\t"a\nb"'), undefined, columns), [["One", "Two"], ["1", "a\nb"]]);
  // An HTML table is a table, one column or more.
  const parser = mockTableParser([[{ value: "x" }], [{ value: "y" }]]);
  assert.deepEqual(gridFromClipboard(clipboard("x\ny", "<table>…</table>"), parser, columns), [["x"], ["y"]]);
});

test("HTML tables use headers, break lines, expand colspan, and win over plain text", () => {
  const parser = mockTableParser([
    [{ value: "Title", colSpan: 2, tagName: "TH" }, { value: "Date", tagName: "TH" }],
    [{ value: "1\n2" }, { value: "text" }, { value: " " }]
  ]);
  const expected = [["Title", "", "Date"], ["1\n2", "text", " "]];
  assert.deepEqual(parseHtmlTable("<table>…</table>", parser), expected);
  assert.deepEqual(gridFromClipboard(clipboard("text\tother", "<table>…</table>"), parser), expected);
});

test("HTML copy escapes literal markup and writes line breaks as table cell content", () => {
  assert.equal(gridToHtml([["<tag>\n&", 3]]),
    '<table><tbody><tr><td style="white-space:pre-wrap">&lt;tag&gt;<br>&amp;</td><td style="white-space:pre-wrap">3</td></tr></tbody></table>');
});

test("Markdown preserves multiline values, escaped pipes, literal br, and alignment", () => {
  const grid = [[" col ", "extra\t", "三"], ["\\| and |", "line\nnext<br>", "&lt; >"]];
  const align = ["left", "center", "right"];
  const markdown = gridToMarkdown(grid, align);
  assert.match(markdown, /line<br>next&lt;br&gt;/);
  assert.deepEqual(parseMarkdownTable(markdown), { grid, align });
});

test("Markdown accepts optional outer delimiters and pads sparse legacy rows", () => {
  assert.deepEqual(parseMarkdownTable("Name | Values\n--- | ---:\nX | a<br />b\nY"), {
    grid: [["Name", "Values"], ["X", "a\nb"], ["Y", ""]],
    align: [null, "right"]
  });
});

test("new cards remain native text nodes with a header and at least one body row", () => {
  const card = tableFromGrid([["one", "two"]]);
  assert.equal(card.type, "text");
  assert.deepEqual(card.folio, { kind: "table" });
  assert.deepEqual(parseMarkdownTable(card.text).grid, [["one", "two"], ["", ""]]);
  assert.deepEqual(parseMarkdownTable(tableFromGrid([]).text).grid, [[""], [""]]);
});

test("offset pasting expands the model across rows and columns with aligned backgrounds", () => {
  const node = tableFromGrid([["A", "B"], ["left", "right"]]);
  node.folio.cellBg = [["red", null], ["blue", "green"]];
  const model = pasteGrid(readTable(node), [["1", "2"], ["3", "4"]], 1, 1, false);
  assert.deepEqual(model.grid, [["A", "B", ""], ["left", "1", "2"], ["", "3", "4"]]);
  assert.deepEqual(model.background, [["red", null, null], ["blue", "green", null], [null, null, null]]);
  assert.deepEqual(model.align, [null, null, null]);
});

test("whole table paste replaces data and clears copied dimension metadata", () => {
  const source = { ...tableFromGrid([["A", "B"], ["1", "2"]]), folio: { cellBg: [["red"]] } };
  const model = pasteGrid(readTable(source), [["X"], ["Y"], ["Z"]], 0, 0, true);
  assert.deepEqual(model.grid, [["X"], ["Y"], ["Z"]]);
  assert.deepEqual(model.background, [[null], [null], [null]]);
});

test("batch row and column deletion remap metadata and leave a body row and column", () => {
  const source = {
    text: gridToMarkdown([["A", "B", "C"], ["1", "2", "3"], ["4", "5", "6"], ["7", "8", "9"]],
      ["left", "center", "right"]),
    folio: { cellBg: [[null, null, "red"], ["pink"], ["yellow"], [null, null, "green"]] }
  };
  const model = readTable(source);
  deleteRows(model, 1, 2);
  deleteColumns(model, 0, 1);
  assert.deepEqual(model.grid, [["C"], ["9"]]);
  assert.deepEqual(model.align, ["right"]);
  assert.deepEqual(model.background, [["red"], ["green"]]);
  deleteRows(model, 0, 1);
  assert.deepEqual(model.grid, [["C"], [""]]);
  assert.deepEqual(model.background, [["red"], [null]]);
  deleteColumns(model, 0, 0);
  assert.deepEqual(model.grid, [[""], [""]]);
  assert.deepEqual(model.align, [null]);
  assert.deepEqual(model.background, [[null], [null]]);
});

test('cell bold and italic toggles wrap and unwrap the whole cell text', () => {
  const { cellHasMark, toggleCellMark } = require('../src/cards/table/model.ts');
  assert.equal(toggleCellMark('甲', '**', true), '**甲**');
  assert.equal(toggleCellMark(' **甲** ', '**', false), ' 甲 ');
  assert.equal(toggleCellMark('', '**', true), '');
  assert.equal(toggleCellMark('乙', '*', true), '*乙*');
  assert.ok(cellHasMark('*乙*', '*') && !cellHasMark('**乙**', '*'));
  assert.ok(cellHasMark('***丙***', '*') && cellHasMark('***丙***', '**'));
  assert.equal(toggleCellMark('***丙***', '*', false), '**丙**');
  assert.equal(toggleCellMark('**甲**', '**', true), '**甲**', 'wrapping twice is a no-op');
});
