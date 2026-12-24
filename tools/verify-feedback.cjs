"use strict";

// Desktop checks for the 2026-12-15 feedback round in the dedicated test vault, with trusted
// pointer events where the browser fixture can only synthesize them (right clicks are the
// contextmenu events of the host's DOM: a trusted right press waits on a window in the background):
// - a right click inside groups or a container acts on the outermost one first (R1);
// - the toolbar keeps off group titles, and zoomed out the titles grow only into free room (R2, R3, R5);
// - a group round a titled group leaves its title room (R4); groups and containers fit to content (R6);
// - a picture's magnifier opens the viewer without picking it, inside a group too (R7);
// - a double click picks the topmost card under the pointer however deep; a text card edits (R8);
// - a table has no options button of its own; its right-click menu holds those options (R9).
// Every file is created by this run and deleted afterwards.
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");
const root = process.argv[2];
if (!root || !path.isAbsolute(root) || path.basename(root) !== "FolioCanvas-TestVault")
  throw Error("Supply the absolute path to FolioCanvas-TestVault.");
const cli = process.env.OBSIDIAN_CLI || "/Applications/Obsidian.app/Contents/MacOS/obsidian-cli";
const run = (...args) => execFileSync(cli, ["vault=" + path.basename(root), ...args],
  { encoding: "utf8", timeout: 120000 }).trim();
if (fs.realpathSync(run("vault", "info=path")) !== fs.realpathSync(root))
  throw Error("Obsidian CLI resolved the wrong vault.");
function evaluate(fn, ...args) {
  const code = "(" + fn + ")(" + args.map(arg => JSON.stringify(arg)).join(",") + ")";
  const ascii = code.replace(/[^\x00-\x7f]/g, ch => "\\u" + ch.charCodeAt(0).toString(16).padStart(4, "0"));
  const output = run("eval", "code=" + ascii);
  return JSON.parse(output.replace(/^=>\s*/, ""));
}
function mouse(type, x, y, extra = {}) {
  run("dev:cdp", "method=Input.dispatchMouseEvent", "params=" + JSON.stringify({ type, x, y, button: "none", ...extra }));
}
function press(x, y, button = "left") {
  mouse("mouseMoved", x, y);
  mouse("mousePressed", x, y, { button, clickCount: 1, buttons: button === "left" ? 1 : 2 });
  mouse("mouseReleased", x, y, { button, clickCount: 1 });
}

// Runs in Obsidian; `step` picks the part.
async function inside(vault, token, step, at) {
  if (app.vault.adapter.getBasePath() !== vault) throw Error("Unexpected test vault");
  const plugin = app.plugins.plugins["folio-canvas"];
  const state = window[token] ??= { files: [], leaves: new Set(), previous: app.workspace.activeLeaf };
  const pause = ms => new Promise(r => setTimeout(r, ms));
  const check = (ok, message) => { if (!ok) throw Error(message); };
  const frame = (id) => state.view.contentEl.querySelector('.fc-frame[data-id="' + id + '"]');
  const centre = (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; };
  const picked = () => [...state.view.board.selected].sort();
  const doc = () => state.view.containerEl.ownerDocument;
  const menu = () => doc().querySelector(".fc-tool-popover.fc-context-menu");
  const menuLabels = () => menu() ? [...menu().querySelectorAll("button.fc-context-choice")].map(b => b.textContent) : [];
  const closeAll = async () => {
    doc().activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    state.view.board.closePopover?.(true);
    doc().querySelector(".fc-table-menu") && doc().body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    await pause(60);
  };

  if (step === "cleanup") {
    delete window[token];
    for (const leaf of state.leaves) { await leaf.view.flush?.(); leaf.detach(); }
    if (state.previous) await app.workspace.revealLeaf(state.previous);
    for (const f of state.files) if (app.vault.getAbstractFileByPath(f.path) === f) await app.vault.delete(f);
    return state.files.every(f => !app.vault.getAbstractFileByPath(f.path));
  }
  // A right click where the pointer is: the contextmenu event the host sends, in its own DOM.
  if (step === "context") {
    const target = doc().elementFromPoint(at.x, at.y);
    target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, buttons: 2, clientX: at.x, clientY: at.y }));
    await pause(80);
    return true;
  }
  if (step === "setup") {
    const sheet = document.createElement("canvas");
    sheet.width = 200;
    sheet.height = 100;
    const g = sheet.getContext("2d");
    g.fillStyle = "#4a7";
    g.fillRect(0, 0, 200, 100);
    const bytes = Uint8Array.from(atob(sheet.toDataURL("image/png").split(",")[1]), c => c.charCodeAt(0));
    const picture = await app.vault.createBinary("工程/" + token + "-picture.png", bytes.buffer);
    state.files.push(picture);
    const data = { nodes: [
      { id: "outer", type: "group", x: 0, y: 0, width: 520, height: 420, label: "外层群组" },
      { id: "inner", type: "group", x: 40, y: 60, width: 320, height: 280, label: "内层群组" },
      { id: "n", type: "text", x: 100, y: 140, width: 150, height: 80, text: "卡片" },
      { id: "c", type: "group", x: 640, y: 0, width: 260, height: 600, label: "容器", folio: { kind: "column" } },
      { id: "t", type: "text", x: 652, y: 56, width: 236, height: 100, text: "| 甲 | 乙 |\n| --- | --- |\n| 1 | 2 |", folio: { kind: "table" } },
      { id: "pg", type: "group", x: 0, y: 520, width: 300, height: 200, label: "图片群组" },
      { id: "p", type: "file", file: picture.path, x: 40, y: 560, width: 200, height: 100 },
      { id: "above", type: "text", x: 1000, y: 0, width: 200, height: 80, text: "上方卡片" },
      { id: "near", type: "group", x: 960, y: 120, width: 320, height: 160, label: "靠近上方卡片的群组" },
    ], edges: [] };
    const file = await app.vault.create("工程/" + token + "-feedback.canvas", JSON.stringify(data, null, 2) + "\n");
    state.files.push(file);
    await plugin.openBoard(file);
    state.view = plugin.views().find(v => v.file === file);
    state.leaves.add(state.view.leaf);
    await pause(200);
    state.view.board.camera = { x: 60, y: 80, z: 0.9 };
    state.view.board.transform();
    state.view.board.applyZoomStyles();
    state.view.board.select([]);
    await pause(200);
    return { n: centre(frame("n")), cell: centre(frame("t").querySelector('[data-row="1"][data-col="1"]')) };
  }
  if (step === "after-right-n") {
    const result = { picked: picked(), labels: menuLabels(), tableMenu: !!doc().querySelector(".fc-table-menu") };
    await closeAll();
    return result;
  }
  if (step === "pick-inner") {
    state.view.board.select(["inner"]);
    await pause(60);
    return centre(frame("n"));
  }
  if (step === "after-right-cell") {
    const result = { picked: picked(), labels: menuLabels(), tableMenu: !!doc().querySelector(".fc-table-menu") };
    // Fit the stretched container from its own menu.
    const fit = menu() && [...menu().querySelectorAll("button.fc-context-choice")].find(b => b.textContent.startsWith("适应内容大小"));
    fit?.click();
    await pause(120);
    const column = state.view.board.nodes.find(n => n.id === "c"), table = state.view.board.nodes.find(n => n.id === "t");
    result.containerHeight = column.height;
    result.expected = 44 + 12 + table.height + 12;
    await closeAll();
    state.view.board.select(["t"]);
    // The cells' menu is for a table with a cell picked in it.
    state.view.board.items.get("t").ctrl.restoreSelection({ topics: [], cells: { anchor: { row: 1, col: 1 }, focus: { row: 1, col: 1 }, others: [] } });
    await pause(80);
    result.cell = centre(frame("t").querySelector('[data-row="1"][data-col="1"]'));
    result.moreButton = !!frame("t").querySelector(".fc-table-more");
    return result;
  }
  if (step === "after-right-table") {
    const options = [...doc().querySelectorAll(".fc-table-menu > button")].map(b => b.textContent);
    await closeAll();
    state.view.board.select([]);
    await pause(80);
    return { options, image: centre(frame("p")) };
  }
  if (step === "probe") {
    const zoom = frame("p").querySelector(".folio-media-zoom");
    const hit = doc().elementFromPoint(at.x, at.y);
    const style = getComputedStyle(zoom);
    return { hit: hit?.className?.baseVal ?? hit?.className, onZoom: !!hit?.closest?.(".folio-media-zoom"), hovered: frame("p").querySelector(".folio-card").matches(":hover"),
      events: style.pointerEvents, opacity: style.opacity, rect: zoom.getBoundingClientRect().toJSON(), at };
  }
  if (step === "after-zoom") {
    const viewer = state.view.contentEl.querySelector(".fc-viewer");
    const result = { viewer: !!viewer, picked: picked() };
    state.view.board.closeViewer();
    return result;
  }
  if (step === "deep-setup") {
    state.view.board.select([]);
    await pause(60);
    return centre(frame("n"));
  }
  if (step === "deep-read") {
    await pause(200);
    const result = { picked: picked(), editing: !!frame("n").querySelector(".folio-live-editor, textarea, [data-editing='true'], .cm-editor") };
    state.view.board.items.get("n")?.ctrl?.finish?.();
    doc().activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    await pause(120);
    state.view.board.select([]);
    return result;
  }
  if (step === "titles") {
    const board = state.view.board;
    // Group the inner group alone: the new group takes its title in.
    board.select(["near"]);
    board.select([]);
    const rect = (el) => el.getBoundingClientRect();
    const out = {};
    for (const z of [1, 0.3, 0.15]) {
      board.camera = { x: 60, y: 200, z };
      board.transform();
      board.applyZoomStyles();
      await pause(60);
      const innerTitle = rect(frame("inner").querySelector(".folio-group-title"));
      const nearTitle = rect(frame("near").querySelector(".folio-group-title"));
      const font = (id) => parseFloat(getComputedStyle(frame(id).querySelector(".folio-group-title")).fontSize);
      const bars = {};
      for (const id of ["outer", "inner", "n", "near"]) {
        board.select([id]);
        await pause(40);
        const bar = rect(board.contextToolbar);
        const overlaps = ["outer", "inner", "near"].filter(g => {
          const range = doc().createRange();
          range.selectNodeContents(frame(g).querySelector(".folio-group-label"));
          const t = range.getBoundingClientRect();
          return !board.contextToolbar.hidden && bar.right > t.left && bar.left < t.right && bar.bottom > t.top && bar.top < t.bottom
            && (g === id || board.groupChain(id).includes(g));
        });
        bars[id] = overlaps;
      }
      board.select([]);
      out[z] = {
        innerInsideOuter: innerTitle.top >= rect(frame("outer")).top - 0.5,
        nearUnderAbove: nearTitle.top >= rect(frame("above")).bottom - 0.5,
        fonts: { outer: font("outer"), inner: font("inner"), near: font("near") },
        toolbarOverTitles: bars,
      };
    }
    // Grouping a titled group, then fitting: its title stays inside.
    board.camera = { x: 60, y: 80, z: 1 };
    board.transform();
    board.applyZoomStyles();
    board.select(["near"]);
    board.group();
    const [made] = [...board.selected];
    const madeNode = board.nodes.find(n => n.id === made), nearNode = board.nodes.find(n => n.id === "near");
    await pause(60);
    out.grouped = { gap: nearNode.y - madeNode.y, titleInside: rect(frame("near").querySelector(".folio-group-label")).top > rect(frame(made)).top };
    return out;
  }
  throw Error("unknown step " + step);
}

const token = "Folio-Feedback-" + Math.random().toString(16).slice(2, 10);
let failed = false;
const report = (ok, title, detail) => {
  console.log((ok ? "PASS " : "FAIL ") + title + " · " + JSON.stringify(detail));
  if (!ok) failed = true;
};
try {
  mouse("mouseMoved", 5, 5);
  const at = evaluate(inside, root, token, "setup");

  evaluate(inside, root, token, "context", { x: at.n.x, y: at.n.y });
  const first = evaluate(inside, root, token, "after-right-n");
  evaluate(inside, root, token, "context", { x: at.n.x, y: at.n.y });
  const second = evaluate(inside, root, token, "after-right-n");
  const n2 = evaluate(inside, root, token, "pick-inner");
  evaluate(inside, root, token, "context", { x: n2.x, y: n2.y });
  const entered = evaluate(inside, root, token, "after-right-n");
  report(first.picked.join() === "outer" && second.picked.join() === "outer" && entered.picked.join() === "inner"
    && first.labels.some(l => l.startsWith("适应内容大小")),
  "R1/R6 trusted right click picks the outermost group, stays there, keeps an entered group; the group menu fits", { first, second, entered });

  evaluate(inside, root, token, "context", { x: at.cell.x, y: at.cell.y });
  const cell = evaluate(inside, root, token, "after-right-cell");
  report(cell.picked.join() === "c" && !cell.tableMenu && cell.containerHeight === cell.expected && !cell.moreButton,
    "R1/R6/R9 right click in a container picks it, its menu fits it round its table; the table has no options button", cell);

  evaluate(inside, root, token, "context", { x: cell.cell.x, y: cell.cell.y });
  const table = evaluate(inside, root, token, "after-right-table");
  report(["选择行", "删除选中行", "居左", "清除底色"].every(label => table.options.some(o => o.includes(label))),
    "R9 a picked table's right click holds the table options", table.options);

  mouse("mouseMoved", table.image.x, table.image.y);
  // Hovering the card places the magnifier on the picture's corner: read it there.
  const placed = evaluate(inside, root, token, "probe", table.image);
  const spot = { x: Math.round(placed.rect.x + placed.rect.width / 2), y: Math.round(placed.rect.y + placed.rect.height / 2) };
  mouse("mouseMoved", spot.x, spot.y);
  const probe = evaluate(inside, root, token, "probe", spot);
  press(spot.x, spot.y);
  const zoom = evaluate(inside, root, token, "after-zoom");
  report(zoom.viewer && zoom.picked.length === 0 && probe.onZoom,
    "R7 trusted click on the magnifier of an unpicked picture in a group opens the viewer", { ...zoom, probe });
  mouse("mouseMoved", 5, 5);

  const deep = evaluate(inside, root, token, "deep-setup");
  mouse("mouseMoved", deep.x, deep.y);
  for (const clickCount of [1, 2]) {
    mouse("mousePressed", deep.x, deep.y, { button: "left", clickCount, buttons: 1 });
    mouse("mouseReleased", deep.x, deep.y, { button: "left", clickCount });
  }
  const deepPick = evaluate(inside, root, token, "deep-read");
  report(deepPick.picked.join() === "n" && deepPick.editing, "R8 trusted double click two groups deep picks the text card and edits it", deepPick);
  mouse("mouseMoved", 5, 5);

  const titles = evaluate(inside, root, token, "titles");
  const zooms = ["1", "0.3", "0.15"].map(z => titles[z]);
  report(zooms.every(t => t.innerInsideOuter && t.nearUnderAbove && Object.values(t.toolbarOverTitles).every(list => !list.length))
    && titles["0.3"].fonts.outer > titles["1"].fonts.outer && titles.grouped.gap >= 29 + 24 && titles.grouped.titleInside,
  "R2-R5 titles stay inside their group and under the card above, grow where free, and the toolbar keeps off them", titles);
} finally {
  const clean = evaluate(inside, root, token, "cleanup");
  if (!clean) { console.log("FAIL cleanup left files behind"); failed = true; }
}
if (failed) process.exitCode = 1;
