"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { runBrowser } = require("./browser-runner.cjs");
const { bundleSources } = require("./bundle-src.cjs");

const { installDomHelpers } = require("./browser-dom.cjs");
const root = path.resolve(__dirname, "..");

function exerciseTable() {
  const language = document.documentElement.lang;
  window.folioModules.i18n.setLanguage(language);
  const ui = (zh, en) => language === "en" ? en : zh;
  const { renderTable } = window.folioModules.editor;
  const { measureTable } = window.folioModules.surface;
  const { tableFromGrid, parseMarkdownTable } = window.folioModules.model;
  const { CanvasDocument } = window.documentModule;
  const host = document.getElementById("card");
  const result = document.getElementById("result");
  const passed = [];

  function check(condition, message) {
    if (!condition) throw new Error(message);
  }

  function equal(actual, expected, message) {
    const received = JSON.stringify(actual);
    const wanted = JSON.stringify(expected);
    check(received === wanted, message + " (received " + received + ", wanted " + wanted + ")");
  }

  function equalLayout(actual, expected, message) {
    check(actual.length === expected.length && actual.every((value, index) => Math.abs(value - expected[index]) < 1),
      message + " (received " + actual.join(",") + ", wanted " + expected.join(",") + ")");
  }

  const original = JSON.stringify({ nodes: [{
    id: "table", x: 0, y: 0, width: 360, height: 140,
    ...tableFromGrid([["Name", "A longer column heading", "Units"], ["A", "alpha", "1"], ["B", "beta", "2"]]),
    foreign: "preserve"
  }], edges: [] }, null, 2) + "\n";
  const canvas = new CanvasDocument(original);
  let node = { ...canvas.data.nodes[0] };
  let selected = true;
  let moves = 0;
  let control;

  function refreshSize() {
    host.style.width = node.width + "px";
    host.style.height = node.height + "px";
  }

  function mount(zoom = () => 1.25) {
    refreshSize();
    control = renderTable(host, node, {
      zoom,
      isSelected: () => selected,
      select: () => { selected = true; },
      // The board picks the card a press lands on (a container holding it would be picked instead).
      move: () => { moves++; selected = true; },
      patch(fields, options) {
        canvas.edit(draft => Object.assign(draft.nodes[0], fields), options);
        Object.assign(node, canvas.data.nodes[0]);
        refreshSize();
      }
    });
  }

  function cell(row, col) {
    return host.querySelector('[data-row="' + row + '"][data-col="' + col + '"]');
  }

  function key(target, name, options = {}) {
    const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: name, ...options });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  }

  function click(target, type = "dblclick") {
    target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0 }));
  }

  function clipboard(target, type, plain, html) {
    const data = new DataTransfer();
    if (plain !== undefined) data.setData("text/plain", plain);
    if (html !== undefined) data.setData("text/html", html);
    const event = new ClipboardEvent(type, { bubbles: true, cancelable: true, clipboardData: data });
    target.dispatchEvent(event);
    return { data, handled: event.defaultPrevented };
  }

  function pointer(target, type, { at = target, dx = 0, dy = 0, ...modifiers } = {}) {
    const bounds = at.getBoundingClientRect();
    target.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, pointerId: 1, button: 0,
      clientX: bounds.left + bounds.width / 2 + dx,
      clientY: bounds.top + bounds.height / 2 + dy, ...modifiers
    }));
  }

  function choose(row, col, modifiers = {}) {
    const target = cell(row, col);
    pointer(target, "pointerdown", modifiers);
    pointer(target, "pointerup", modifiers);
  }

  function range() {
    return Array.from(host.querySelectorAll(".fc-table-cell.is-selected"),
      element => element.dataset.row + "," + element.dataset.col);
  }

  function menu(label) {
    key(host.querySelector(".fc-table-card"), "F10", { shiftKey: true });
    const button = Array.from(document.querySelectorAll(".fc-table-menu button"))
      .find(element => element.textContent === label);
    check(!!button, "menu button unavailable " + label);
    button.click();
  }

  /** 插入 [1] 行 or 列, with another number typed into it if given. */
  function insert(what, count) {
    key(host.querySelector(".fc-table-card"), "F10", { shiftKey: true });
    const item = document.querySelector('.fc-table-menu [data-insert="' + what + '"]');
    const field = item.querySelector("input");
    equal(field.value, "1", "the number does not start at one");
    if (count !== undefined) {
      field.value = String(count);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    }
    item.querySelector(".fc-table-menu-insert-run").click();
  }

  function grid() {
    return parseMarkdownTable(node.text).grid;
  }

  function layout() {
    return [
      host.getBoundingClientRect().height,
      host.querySelector("table").getBoundingClientRect().width,
      ...Array.from(host.querySelectorAll("thead th"), header => header.getBoundingClientRect().width)
    ];
  }

  try {
    mount();
    const baseline = layout();
    const draft = () => host.querySelector("textarea");
    const shell = () => host.querySelector(".fc-table-card");
    equal(canvas.source, original, "mount changed the source");
    check(baseline.every(value => value > 0), "browser did not calculate the table layout");
    click(cell(0, 0));
    check(!!draft() && document.activeElement === draft(), "double click did not focus the editor");
    equalLayout(layout(), baseline, "editing moved the frame or table columns");
    key(draft(), "Escape");
    check(!draft(), "Escape did not close the editor");
    equalLayout(layout(), baseline, "unchanged edit moved the frame or table columns");
    equal(canvas.source, original, "unchanged edit wrote source");
    equal(canvas.undoStack.length, 0, "unchanged edit added a history entry");
    passed.push("open and close preserve source, frame height and column widths at 125% zoom");

    const preview = document.createElement("div");
    document.body.append(preview);
    try {
      equal(measureTable(preview, node), control.measure(), "preview differs from the mounted table");
      equal(preview.childElementCount, 0, "measurement left a probe in the DOM");
    } finally {
      preview.remove();
    }
    check(!host.querySelector(".fc-table-more"), "the table still has its own options button");
    check(key(shell(), "F10", { shiftKey: true }), "Shift+F10 was not taken by the table");
    const first = document.querySelector(".fc-table-menu button");
    check(first && document.activeElement === first, "keyboard menu focus missed the first action");
    key(first, "Escape");
    check(document.activeElement === shell() && !document.querySelector(".fc-table-menu"), "menu did not restore focus");
    equal(canvas.source, original, "preview or menu changed source");
    passed.push("measurement matches the interactive table and keyboard menus restore focus");

    choose(0, 0);
    click(cell(0, 0));
    check(!clipboard(draft(), "paste", "plain text").handled, "plain text paste was intercepted");
    check(!clipboard(draft(), "paste", "line A\nline B", "<table><tr><td>line A<br>line B</td></tr></table>").handled,
      "single HTML cell paste was intercepted");
    check(!key(draft(), "Enter", { shiftKey: true }), "Shift+Enter did not allow a textarea newline");
    draft().value = "Line A\nLine B";
    draft().dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertLineBreak" }));
    equal(canvas.undoStack.length, 0, "draft input created an undo action");
    key(draft(), "Tab");
    equal(draft()?.value, "A longer column heading", "Tab did not move right");
    key(draft(), "Tab", { shiftKey: true });
    equal(draft()?.value, "Line A\nLine B", "Shift+Tab did not move left");
    key(draft(), "Enter");
    equal(draft()?.value, "A", "Enter did not move down");
    equal(grid()[0][0], "Line A\nLine B", "multiline edit was not stored");
    passed.push("keyboard navigation, multiline values and plain clipboard paste");

    const beforePaste = canvas.source;
    const undoBeforePaste = canvas.undoStack.length;
    const paste = clipboard(draft(), "paste", '1\t"Line one\r\nLine two"\r\n2\t3\r\n4\t5');
    check(paste.handled && !draft(), "multi-cell paste did not transition from textarea to range");
    equal(grid(), [
      ["Line A\nLine B", "A longer column heading", "Units"],
      ["1", "Line one\nLine two", "1"], ["2", "3", "2"], ["4", "5", ""]
    ], "TSV paste did not expand from the active cell");
    equal(canvas.undoStack.length, undoBeforePaste + 1, "paste did not commit as one undo action");
    const copy = clipboard(shell(), "copy");
    check(copy.handled, "copy did not transfer range");
    equal(copy.data.getData("text/plain"), '1\t"Line one\nLine two"\r\n2\t3\r\n4\t5', "copied TSV did not preserve range");
    check(copy.data.getData("text/html").includes("Line one<br>Line two"), "copied HTML lost the cell line break");
    check(canvas.history(), "paste could not be undone");
    equal(canvas.source, beforePaste, "one undo did not restore the pre-paste source");
    control.dispose();
    node = { ...canvas.data.nodes[0] };
    mount();
    passed.push("TSV/HTML copy and one-step undo for expanded paste");

    choose(1, 1);
    const merged = clipboard(shell(), "paste", "wrong\tcontent",
      "<table><tr><td rowspan=2>North<br>East</td><td>10</td></tr><tr><td>20</td></tr></table>");
    check(merged.handled, "merged HTML range was not handled");
    const expected = [["Line A\nLine B", "A longer column heading", "Units"], ["A", "North\nEast", "10"], ["B", "", "20"]];
    equal(grid(), expected, "a merge moved values or changed the surrounding cells");
    const reopened = new CanvasDocument(canvas.source);
    equal(parseMarkdownTable(reopened.data.nodes[0].text).grid, expected, "reopen shifted a merged value");
    const back = clipboard(shell(), "copy");
    equal(back.data.getData("text/plain"), '"North\nEast"\t10\r\n\t20', "merged range TSV");
    equal(window.folioModules.model.parseHtmlTable(back.data.getData("text/html")), [["North\nEast", "10"], ["", "20"]], "merged range HTML");
    check(canvas.history() && canvas.source === beforePaste, "merged paste did not undo in one step");
    control.dispose();
    node = { ...canvas.data.nodes[0] };
    mount();
    passed.push("merged HTML range in the middle of an existing table survives reopen and copying");

    menu(ui("全选", "Select all"));
    const replace = clipboard(shell(), "paste", "wrong\tcontent",
      "<table><tr><th>New</th><th>Value</th></tr><tr><td>Item</td><td>5</td></tr></table>");
    check(replace.handled, "multi-cell HTML paste was not handled");
    equal(grid(), [["New", "Value"], ["Item", "5"]], "HTML precedence or whole-table replacement failed");
    equal(node.foreign, "preserve", "table changes removed unrelated node metadata");
    passed.push("real HTML clipboard parsing and whole-table replacement");

    selected = false;
    control.syncSelection();
    equal(range(), [], "deselecting the card left a stale cell range");
    const firstMoves = moves;
    choose(0, 0);
    equal(range(), [], "first table click selected a cell");
    equal(moves, firstMoves + 1, "first table click did not hand off to card movement");
    choose(0, 0);
    equal(range(), ["0,0"], "second click did not select a cell");
    pointer(cell(0, 0), "pointerdown");
    pointer(cell(1, 1), "pointermove");
    pointer(cell(1, 1), "pointerup");
    equal(moves, firstMoves + 2, "dragging inside selection moved the card");
    equal(range(), ["0,0", "0,1", "1,0", "1,1"], "dragging inside selection did not extend the range");
    // ⌘/Ctrl adds single cells and takes them out again (F-61).
    choose(0, 0);
    const beforeAdding = moves;
    choose(1, 1, { metaKey: true });
    equal(range(), ["0,0", "1,1"], "Command click did not add a cell");
    equal(moves, beforeAdding, "Command click handed the press to the board, which unpicks the card");
    const apart = clipboard(shell(), "copy");
    equal(apart.data.getData("text/plain"), "New\t\r\n\t5", "cells picked apart were not copied in their places");
    choose(0, 0, { ctrlKey: true });
    equal(range(), ["1,1"], "Ctrl click did not take a picked cell out");
    choose(0, 0, { ctrlKey: true });
    // Cutting picked cells empties them, in one step, and leaves the card (F-62).
    const uncut = grid(), cutUndo = canvas.undoStack.length;
    const cut = clipboard(shell(), "cut");
    check(cut.handled, "a cut of cells was left to the board");
    equal(cut.data.getData("text/plain"), "New\t\r\n\t5", "the cut did not reach the clipboard");
    equal(grid(), [["", "Value"], ["Item", ""]], "the cut did not empty just the picked cells");
    equal(canvas.undoStack.length, cutUndo + 1, "the cut is not one undo step");
    canvas.history();
    control.dispose();
    node = { ...canvas.data.nodes[0] };
    mount();
    equal(grid(), uncut, "undo did not bring the cut cells back");
    check(!clipboard(shell(), "cut").handled, "a cut with no cell picked was not left to the board");
    choose(0, 1);
    choose(1, 0, { metaKey: true });
    key(shell(), "Delete");
    equal(grid(), [["New", ""], ["", "5"]], "Delete did not empty the cells picked apart");
    canvas.history();
    control.dispose();
    node = { ...canvas.data.nodes[0] };
    mount();
    choose(0, 1);
    choose(1, 0, { shiftKey: true });
    equal(range(), ["0,0", "0,1", "1,0", "1,1"], "Shift click did not extend from the anchor");
    key(shell(), "Escape");
    pointer(cell(0, 1), "pointerdown", { shiftKey: true });
    pointer(cell(1, 0), "pointermove", { shiftKey: true });
    pointer(cell(1, 0), "pointerup", { shiftKey: true });
    check(range().length > 0, "Shift drag did not select a cell range");
    choose(1, 1);
    insert("rows");
    insert("columns");
    equal(grid(), [["New", "Value", ""], ["Item", "5", ""], ["", "", ""]], "insert row or column action failed");
    choose(1, 1);
    choose(2, 2, { shiftKey: true });
    menu(ui("删除选中行", "Delete selected rows"));
    equal(grid(), [["New", "Value", ""], ["", "", ""]], "batch row removal did not preserve a body row");
    choose(0, 1);
    choose(1, 2, { shiftKey: true });
    menu(ui("删除选中列", "Delete selected columns"));
    equal(grid(), [["New"], [""]], "batch column removal did not use the selected extent");
    passed.push("selection teardown, pointer selection versus card drag, and menu insert/delete");

    // 插入 N 行 (D-08): several rows under the picked cells, one undo step, the first new cell active.
    choose(0, 0);
    const several = (count) => { choose(0, 0); insert("rows", count); };
    const rowsUndo = canvas.undoStack.length, rowsBefore = grid();
    several(4);
    equal(grid(), [["New"], [""], [""], [""], [""], [""]], "the rows were not added under the picked cell");
    equal(canvas.undoStack.length, rowsUndo + 1, "adding rows is not one undo step");
    equal(range(), ["1,0", "2,0", "3,0", "4,0"], "the new rows are not picked");
    check(cell(1, 0).classList.contains("is-active"), "the first new cell is not the active one");
    several(500);
    equal(grid().length, 56, "the number of rows is not limited to 50");
    canvas.history();
    canvas.history();
    control.dispose();
    node = { ...canvas.data.nodes[0] };
    mount();
    equal(grid(), rowsBefore, "undo did not take the added rows out");
    // Columns go the same way, and the small buttons step the number between its limits.
    choose(0, 0);
    key(shell(), "F10", { shiftKey: true });
    const item = document.querySelector('.fc-table-menu [data-insert="columns"]');
    const [more, fewer] = item.querySelectorAll(".fc-table-menu-steps button");
    check(fewer.disabled && !more.disabled, "the number can go below one");
    const unit = item.lastElementChild;
    equal(unit.textContent, ui("列", "column"), "one column is not named as one");
    more.click();
    more.click();
    fewer.click();
    equal([item.querySelector("input").value, unit.textContent], ["2", ui("列", "columns")], "the small buttons did not step the number");
    check(document.querySelector(".fc-table-menu"), "stepping the number closed the menu");
    key(item.querySelector("input"), "Enter");
    equal(grid(), [["New", "", ""], ["", "", ""]], "Enter in the number did not add the columns");
    equal(range(), ["0,1", "0,2", "1,1", "1,2"], "the new columns are not picked");
    canvas.history();
    control.dispose();
    node = { ...canvas.data.nodes[0] };
    mount();
    equal(grid(), rowsBefore, "undo did not take the added columns out");
    passed.push("several rows at once");

    control.dispose();
    equal(host.childElementCount, 0, "controller did not dispose its DOM");
    host.style.transform = "none";
    const before = canvas.source;
    mount(null);
    click(cell(0, 0));
    check(draft() && document.activeElement === draft(), "editing requires a zoom provider");
    key(draft(), "Escape");
    control.dispose();
    equal(canvas.source, before, "editing without a zoom provider changed data");
    passed.push("tables without a zoom provider can edit and cancel at natural size");
    result.textContent = JSON.stringify({ passed });
  } catch (error) {
    result.textContent = JSON.stringify({ passed, error: error.stack });
  }
}

const html = '<!doctype html><meta charset="utf-8"><style>' +
  fs.readFileSync(path.join(root, "src", "table.css"), "utf8") +
  '#card { transform: scale(1.25); transform-origin: left top; }</style>' +
  '<div id="card"></div><pre id="result"></pre><script>' +
  "(" + installDomHelpers.toString() + ")();\n" +
  bundleSources({ i18n: "./i18n/index.ts", editor: "./cards/table/editor.ts", surface: "./cards/table/surface.ts", model: "./cards/table/model.ts", document: "./core/document.ts" }) +
  "window.tableModule = window.folioModules.table;\nwindow.documentModule = window.folioModules.document;" +
  "\n(" + exerciseTable.toString() + ")();</script>";
for (const language of process.argv.includes("--both") ? ["zh", "en"] : [process.argv.includes("--en") ? "en" : "zh"]) {
  runBrowser(html.replace("<!doctype html>", '<!doctype html><html lang="' + language + '">'), "table " + language);
}
