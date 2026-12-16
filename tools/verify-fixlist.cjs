"use strict";

// Desktop checks for the 0.4.0 issue list (F-02, F-06/F-19, F-10, F-11, F-13, F-14, F-15, F-17, F-18)
// and the wheel rule for scrolling cards
// in the dedicated test vault: the real live editor, Markdown renderer and workspace tabs.
// Every canvas is created by this run and deleted afterwards.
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

// Runs in Obsidian. `step` picks the part: "main" runs the self-contained checks; "hover-setup",
// "hover-read" and "cleanup" bracket the trusted pointer move for F-15.
async function inside(vault, token, step) {
  if (app.vault.adapter.getBasePath() !== vault) throw Error("Unexpected test vault");
  const plugin = app.plugins.plugins["folio-canvas"];
  const state = window[token] ??= { files: [], leaves: new Set(), previous: app.workspace.activeLeaf };
  const pause = ms => new Promise(r => setTimeout(r, ms));
  const check = (ok, message) => { if (!ok) throw Error(message); };
  async function canvas(name, data) {
    const file = await app.vault.create("工程/" + token + "-" + name + ".canvas", JSON.stringify(data, null, 2) + "\n");
    state.files.push(file);
    await plugin.openBoard(file);
    const view = plugin.views().find(v => v.file === file);
    state.leaves.add(view.leaf);
    await pause(120);
    return view;
  }
  const frame = (v, id) => v.contentEl.querySelector('.fc-frame[data-id="' + id + '"]');
  const node = (v, id) => v.board.nodes.find(n => n.id === id);
  const map = (id, x, y, width, height, ox, oy) => ({ id, type: "text", x, y, width, height, text: "中心",
    folio: { kind: "mindmap", ox, oy, mm: { layout: "right", theme: "classic", size: "normal", root: { id: id + "-r", text: "中心",
      children: [{ id: id + "-a", text: "分支一", children: [{ id: id + "-a1", text: "叶子", children: [] }] },
        { id: id + "-b", text: "分支二", children: [] }] } } } });

  if (step === "cleanup") {
    delete window[token];
    for (const leaf of state.leaves) { await leaf.view.flush?.(); leaf.detach(); }
    if (state.previous) await app.workspace.revealLeaf(state.previous);
    for (const f of state.files) if (app.vault.getAbstractFileByPath(f.path) === f) await app.vault.delete(f);
    return state.files.every(f => !app.vault.getAbstractFileByPath(f.path));
  }
  if (step === "hover-setup") {
    const v = await canvas("hover", { nodes: [map("m", 0, 0, 400, 200, 40, 100)], edges: [] });
    v.board.select(["m"]);
    await pause(80);
    const shown = [...frame(v, "m").querySelectorAll(".folio-map-toggle")].filter(t => getComputedStyle(t).display !== "none");
    const topic = frame(v, "m").querySelector('[data-topic-id="m-a"]').getBoundingClientRect();
    state.hover = v;
    return { shownWhenPicked: shown.length, x: topic.left + topic.width / 2, y: topic.top + topic.height / 2 };
  }
  // A trusted trackpad turn over a kanban that overflows sideways: it pans the board until the
  // card is picked; picked, it scrolls the columns and stops at their end without panning.
  if (step === "wheel-setup") {
    const v = await canvas("wheel", { nodes: [{ id: "k", type: "text", x: 0, y: 0, width: 420, height: 260,
      text: "## 一\n- [ ] 甲\n\n## 二\n- [ ] 乙\n\n## 三\n- [ ] 丙", folio: { kind: "kanban" } }], edges: [] });
    v.board.select([]);
    v.board.center(210, 130);
    await pause(150);
    const kb = frame(v, "k").querySelector(".folio-kb-board");
    check(kb && kb.scrollWidth > kb.clientWidth + 20, "the kanban does not overflow sideways");
    const r = kb.getBoundingClientRect();
    state.wheel = v;
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + 30) };
  }
  if (step === "wheel-read" || step === "wheel-pick" || step === "wheel-end") {
    const v = state.wheel;
    const kb = frame(v, "k").querySelector(".folio-kb-board");
    if (step === "wheel-pick") v.board.select(["k"]);
    if (step === "wheel-end") kb.scrollLeft = kb.scrollWidth;
    await pause(120);
    return { scroll: Math.round(kb.scrollLeft), max: kb.scrollWidth - kb.clientWidth, camera: Math.round(v.board.camera.x) };
  }
  if (step === "hover-read") {
    const v = state.hover;
    return [...frame(v, "m").querySelectorAll(".folio-map-toggle")]
      .filter(t => getComputedStyle(t).display !== "none").map(t => t.closest("[data-topic-id]").dataset.topicId);
  }

  const report = [];
  async function scenario(id, work) {
    try { report.push({ id, passed: true, detail: await work() }); }
    catch (e) { report.push({ id, passed: false, error: String(e.message) }); }
  }
  const editor = async (v, id) => {
    v.board.select([id]);
    v.board.items.get(id).ctrl.edit();
    await pause(160);
    const cm = app.workspace.activeEditor?.editor?.cm;
    check(cm && frame(v, id).contains(cm.contentDOM), "the card opened no live editor");
    return cm;
  };
  const submit = async (cm) => {
    cm.contentDOM.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", metaKey: true, bubbles: true, cancelable: true }));
    await pause(260);
  };
  const tools = v => v.contentEl.querySelector(".folio-author-tools");
  const choose = (popup, label) => {
    const button = [...popup.querySelectorAll("button")].find(b => b.getAttribute("aria-label") === label || b.textContent.trim() === label);
    check(button, "missing choice " + label);
    button.click();
  };
  const popover = v => v.containerEl.ownerDocument.querySelector(".folio-card-popover");
  const ink = async (v, cm, from, to, color) => {
    cm.dispatch({ selection: { anchor: from, head: to } });
    await pause(60);
    choose(tools(v), "选区字色");
    check(popover(v), "no colour palette");
    check(!/请选择同一行内的文字/.test(popover(v).textContent), "the palette refused the selection " + JSON.stringify(cm.state.sliceDoc(from, to)));
    choose(popover(v).querySelector(".folio-ribbon-tabs"), "浅色");
    choose(popover(v).querySelector(".folio-ribbon-strip"), color);
    await pause(60);
  };

  await scenario("F-18/F-17 list line: italic, two colours, editor shows colour not tags", async () => {
    const v = await canvas("list", { nodes: [{ id: "t", type: "text", x: 0, y: 0, width: 320, height: 120,
      text: "1. 第一行\n2. 第二行文字", folio: { kind: "text", markdown: true } }], edges: [] });
    const cm = await editor(v, "t");
    const line = () => { const doc = cm.state.doc.toString(); return [doc.indexOf("2. "), doc.length]; };
    let [from, to] = line();
    cm.dispatch({ selection: { anchor: from, head: to } });
    await pause(60);
    choose(tools(v), "斜体");
    check(cm.state.doc.toString() === "1. 第一行\n2. *第二行文字*", "italic: " + cm.state.doc.toString());
    [from, to] = line();
    await ink(v, cm, from, to, "浅色 雾蓝");
    const once = cm.state.doc.toString();
    check(/^1\. 第一行\n2\. \*<span style="color:#[\dA-F]{6};">第二行文字<\/span>\*$/i.test(once), "first colour: " + once);
    check(!cm.contentDOM.textContent.includes("<span"), "the editor shows the colour tags: " + cm.contentDOM.textContent);
    const painted = [...cm.contentDOM.querySelectorAll("[style*='color']")].find(el => el.textContent.includes("第二行文字"));
    check(painted, "the editor does not show the text in colour");
    [from, to] = line();
    await ink(v, cm, from, to, "浅色 暖沙");
    const twice = cm.state.doc.toString();
    check(/^1\. 第一行\n2\. \*<span style="color:#[\dA-F]{6};">第二行文字<\/span>\*$/i.test(twice) && twice !== once, "second colour: " + twice);
    await submit(cm);
    await v.flush();
    const saved = JSON.parse(await app.vault.read(v.file)).nodes[0].text;
    const rendered = frame(v, "t").querySelector(".folio-card-rendered");
    check(saved === twice, "saved text differs: " + saved);
    check(rendered.querySelectorAll("ol > li").length === 2, "the list did not render as two items: " + rendered.innerHTML);
    check(rendered.querySelector("li em span[style], li span[style] em, li em"), "italic not rendered: " + rendered.innerHTML);
    check(rendered.querySelector("li span[style]")?.textContent === "第二行文字", "colour not rendered: " + rendered.innerHTML);
    return saved;
  });

  await scenario("F-06/F-19 text settles both ways after live editing, group follows", async () => {
    const v = await canvas("settle", { nodes: [
      { id: "g", type: "group", x: -24, y: -24, width: 268, height: 300, label: "群组" },
      { id: "t", type: "text", x: 0, y: 0, width: 220, height: 252, text: "一\n\n二\n\n三\n\n四", folio: { kind: "note" } },
      { id: "u", type: "text", x: 400, y: 0, width: 220, height: 400, text: "留白", folio: { kind: "note" } },
    ], edges: [] });
    v.board.fitToContent("t", "s");
    await pause(60);
    const four = node(v, "t").height;
    let cm = await editor(v, "t");
    cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: "一" } });
    await submit(cm);
    const one = node(v, "t").height;
    check(one < four, "did not shrink: " + four + " -> " + one);
    check(node(v, "g").height === one + 48, "group did not follow: " + node(v, "g").height + " vs " + one);
    cm = await editor(v, "t");
    cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: "一\n\n二\n\n三" } });
    await submit(cm);
    const three = node(v, "t").height;
    check(three > one && node(v, "g").height === three + 48, "did not grow with its group: " + three);
    cm = await editor(v, "u");
    cm.dispatch({ changes: { from: cm.state.doc.length, insert: "\n\n第二段" } });
    await submit(cm);
    check(node(v, "u").height === 400, "kept blank was shrunk: " + node(v, "u").height);
    return { four, one, three };
  });

  await scenario("F-11 opening a canvas shown natively reuses its tab", async () => {
    const file = await app.vault.create("工程/" + token + "-native.canvas", JSON.stringify({ nodes: [
      { id: "a", type: "text", x: 0, y: 0, width: 200, height: 80, text: "原生" }], edges: [] }) + "\n");
    state.files.push(file);
    const leaf = app.workspace.getLeaf("tab");
    await leaf.setViewState({ type: "canvas", state: { file: file.path }, active: true });
    await pause(200);
    check(leaf.view.getViewType() === "canvas", "the native view did not open");
    const tabs = () => { let n = 0; app.workspace.iterateRootLeaves(() => { n++; }); return n; };
    const before = tabs();
    await plugin.openBoard(file);
    await pause(200);
    state.leaves.add(leaf);
    check(tabs() === before, "a tab was added: " + before + " -> " + tabs());
    check(leaf.view.getViewType() === "folio-canvas-view" && leaf.view.file === file, "the native tab was not taken over");
    check(!app.workspace.getLeavesOfType("canvas").some(l => l.view.file === file), "the native view stayed open");
    return { tabs: before };
  });

  await scenario("F-02 fitting an undersized mind map restores its size and its group", async () => {
    const v = await canvas("map", { nodes: [
      { id: "g", type: "group", x: -24, y: -24, width: 248, height: 148, label: "群组" },
      map("m", 0, 0, 200, 100, 40, 50),
    ], edges: [] });
    const natural = v.board.items.get("m").ctrl.fitFields("se");
    check(natural.width > 200 && natural.height > 100, "the sample is not undersized");
    v.board.fitSelectedToContent(["m"]);
    await pause(80);
    const m = node(v, "m");
    const g = node(v, "g");
    check(m.width === natural.width && m.height === natural.height, "map not fitted: " + JSON.stringify([m.width, m.height]));
    check(g.x === m.x - 24 && g.y === m.y - 24 && g.width === m.width + 48 && g.height === m.height + 48,
      "group did not follow: " + JSON.stringify([g, m].map(n => [n.x, n.y, n.width, n.height])));
    const box = frame(v, "m").getBoundingClientRect();
    for (const t of frame(v, "m").querySelectorAll(".folio-map-topic")) {
      const r = t.getBoundingClientRect();
      check(r.left >= box.left - 1 && r.top >= box.top - 1 && r.right <= box.right + 1 && r.bottom <= box.bottom + 1,
        "a topic is outside its map: " + JSON.stringify({ topic: t.dataset.topicId, r: [r.left, r.top, r.right, r.bottom].map(Math.round),
          box: [box.left, box.top, box.right, box.bottom].map(Math.round), z: v.board.camera.z, m: [m.x, m.y, m.width, m.height, m.folio.ox, m.folio.oy],
          style: [t.style.left, t.style.top, t.style.width, t.style.height] }));
    }
    return [m.width, m.height];
  });

  await scenario("F-10/F-13/F-14 borders on the edge, group drill-in, elbows from the bottom", async () => {
    const v = await canvas("misc", { nodes: [
      { id: "outer", type: "group", x: 0, y: 0, width: 520, height: 420, label: "外" },
      { id: "inner", type: "group", x: 40, y: 40, width: 320, height: 280, label: "内" },
      { id: "n", type: "text", x: 100, y: 120, width: 150, height: 80, text: "卡片", folio: { kind: "note", border: "solid" } },
      { id: "s", type: "text", x: 900, y: 0, width: 240, height: 100, text: "源" },
      { id: "a", type: "text", x: 680, y: 320, width: 200, height: 120, text: "甲" },
      { id: "b", type: "text", x: 920, y: 320, width: 200, height: 120, text: "乙" },
      { id: "c", type: "text", x: 1160, y: 320, width: 200, height: 120, text: "丙" },
    ], edges: ["a", "b", "c"].map(t => ({ id: "e" + t, fromNode: "s", toNode: t, folio: { route: "elbow" } })) });
    const rect = frame(v, "n").querySelector(".folio-card-frame rect");
    check(rect && ["x", "y", "width", "height"].map(a => rect.getAttribute(a)).join() === "0,0,100%,100%", "border inset");
    const picks = [];
    v.board.center(250, 200);
    for (let i = 0; i < 3; i++) {
      const r = frame(v, "n").getBoundingClientRect();
      const at = { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
      const hit = document.elementFromPoint(at.clientX, at.clientY);
      for (const type of ["pointerdown", "pointerup"])
        hit.dispatchEvent(new PointerEvent(type, { ...at, bubbles: true, cancelable: true, pointerId: 31, button: 0, buttons: type === "pointerdown" ? 1 : 0 }));
      hit.dispatchEvent(new MouseEvent("click", { ...at, bubbles: true, cancelable: true }));
      picks.push([...v.board.selected].join());
    }
    check(picks.join("|") === "outer|inner|n", "drill-in order: " + picks.join("|"));
    const sides = ["a", "b", "c"].map(t => { const r = v.board.routes.get("e" + t); return r.fromSide + ">" + r.toSide; });
    check(sides.every(s => s === "bottom>top"), "elbow sides: " + sides);
    return { picks, sides };
  });

  return report;
}

const token = "Folio-Fixlist-" + Math.random().toString(16).slice(2, 10);
let failed = false;
try {
  const report = evaluate(inside, root, token, "main");
  for (const item of report) {
    console.log((item.passed ? "PASS " : "FAIL ") + item.id + " · " + (item.passed ? JSON.stringify(item.detail) : item.error));
    if (!item.passed) failed = true;
  }
  mouse("mouseMoved", 5, 5); // the pointer starts away from where the map will be drawn
  const hover = evaluate(inside, root, token, "hover-setup");
  mouse("mouseMoved", hover.x, hover.y);
  const shown = evaluate(inside, root, token, "hover-read");
  mouse("mouseMoved", 5, 5);
  const after = evaluate(inside, root, token, "hover-read");
  const ok = hover.shownWhenPicked === 0 && shown.join() === "m-a" && after.length === 0;
  console.log((ok ? "PASS " : "FAIL ") + "F-15 fold control: none when the map is picked, only the hovered topic's under a trusted pointer · "
    + JSON.stringify({ picked: hover.shownWhenPicked, hovered: shown, left: after }));
  if (!ok) failed = true;

  const at = evaluate(inside, root, token, "wheel-setup");
  const turn = () => { mouse("mouseWheel", at.x, at.y, { deltaX: 120, deltaY: 0 }); return evaluate(inside, root, token, "wheel-read"); };
  const start = evaluate(inside, root, token, "wheel-read");
  const loose = turn();
  const picked = evaluate(inside, root, token, "wheel-pick");
  const inside1 = turn();
  const end = evaluate(inside, root, token, "wheel-end");
  const past = turn();
  const wheelOk = loose.scroll === 0 && loose.camera !== start.camera
    && inside1.scroll > 0 && inside1.camera === picked.camera
    && past.scroll === end.scroll && past.camera === end.camera;
  console.log((wheelOk ? "PASS " : "FAIL ") + "trackpad turn over a kanban pans the board until it is picked, then scrolls it and stops at its end · "
    + JSON.stringify({ start, loose, picked, inside: inside1, end, past }));
  if (!wheelOk) failed = true;
} finally {
  const clean = evaluate(inside, root, token, "cleanup");
  if (!clean) { console.log("FAIL cleanup left files behind"); failed = true; }
}
if (failed) process.exitCode = 1;
