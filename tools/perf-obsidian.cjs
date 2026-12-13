"use strict";

// Times Folio Canvas on large synthetic canvases inside the isolated test vault, and checks that
// repeated opening, editing and closing leaves no stray DOM behind.
// Usage: node tools/perf-obsidian.cjs /absolute/path/to/FolioCanvas-TestVault [sizes, e.g. 200,1000,3000]

const { execFileSync } = require("node:child_process");
const path = require("node:path");
const root = process.argv[2];
if (!root || !path.isAbsolute(root) || path.basename(root) !== "FolioCanvas-TestVault")
  throw Error("Supply the absolute path to FolioCanvas-TestVault.");
const sizes = (process.argv[3] || "200,1000,3000").split(",").map(Number).filter(n => n > 0);

async function measure(expectedVault, sizes) {
  if (app.vault.adapter.getBasePath() !== expectedVault) throw Error("Unexpected test vault");
  const plugin = app.plugins.plugins["folio-canvas"];
  if (!plugin) throw Error("Folio Canvas is disabled");
  const prefix = "Folio-Perf-" + crypto.randomUUID().slice(0, 8);
  const files = [];
  const previous = app.workspace.activeLeaf;
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const now = () => performance.now();
  const heap = () => Math.round((performance.memory?.usedJSHeapSize || 0) / 1048576);
  const stats = (list) => {
    const sorted = [...list].sort((a, b) => a - b);
    const pick = (q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
    return { avg: +(list.reduce((a, b) => a + b, 0) / list.length).toFixed(2), p95: +pick(0.95).toFixed(2), max: +sorted.at(-1).toFixed(2) };
  };
  // Handler time plus the style and layout the change forces.
  const timed = (fn, el) => {
    const t = now();
    fn();
    el.getBoundingClientRect();
    void el.offsetHeight;
    return now() - t;
  };

  let seq = 0;
  const id = () => "p" + (seq++).toString(36);
  function topicTree(depth, breadth, label) {
    return { id: id(), text: label, children: depth ? Array.from({ length: breadth }, (_, i) => topicTree(depth - 1, breadth, label + "." + (i + 1))) : [] };
  }
  function generate(count) {
    const nodes = [];
    const edges = [];
    const cols = Math.ceil(Math.sqrt(count));
    const kinds = ["note", "text", "sticky", "callout", "checklist"];
    for (let i = 0; i < count; i++) {
      const x = (i % cols) * 260, y = Math.floor(i / cols) * 180;
      const kind = kinds[i % kinds.length];
      const text = kind === "checklist" ? "- [ ] 任务 " + i + "\n- [x] 完成 " + i + (i % 7 ? "" : " 📅 2026-12-" + String(1 + (i % 28)).padStart(2, "0"))
        : "## 卡片 " + i + "\n\n第一段 **粗体** 与 [[链接 " + i + "]]\n\n- 列表一\n- 列表二";
      nodes.push({ id: "n" + i, type: "text", x, y, width: 220, height: 140, text, ...(i % 6 === 0 && { color: String(1 + (i % 6)) }), folio: { kind } });
      if (i > 0 && i % 3 !== 0) edges.push({ id: "e" + i, fromNode: "n" + (i - 1), fromSide: "right", toNode: "n" + i, toSide: "left" });
      if (i >= cols && i % 5 === 0) edges.push({ id: "v" + i, fromNode: "n" + (i - cols), toNode: "n" + i });
    }
    // Groups and containers around some blocks of cards.
    for (let g = 0; g * 12 < count / 10; g++) {
      const first = nodes[g * 12 * 2];
      if (!first) break;
      nodes.unshift({ id: "g" + g, type: "group", x: first.x - 20, y: first.y - 40, width: 520, height: 380, label: "群组 " + g });
    }
    const below = Math.ceil(count / cols) * 180 + 200;
    const mm = { root: topicTree(3, 8, "主题"), layout: "right", theme: "classic", size: "normal", align: false };
    nodes.push({ id: "map", type: "text", x: 0, y: below, width: 1400, height: 4200, text: "主题", folio: { kind: "mindmap", mm, ox: 40, oy: 2100 } });
    const rows = Array.from({ length: 60 }, (_, r) => "| " + Array.from({ length: 8 }, (_, c) => "R" + r + "C" + c).join(" | ") + " |");
    nodes.push({ id: "table", type: "text", x: 1600, y: below, width: 900, height: 1800,
      text: "| " + Array.from({ length: 8 }, (_, c) => "列" + c).join(" | ") + " |\n|" + " --- |".repeat(8) + "\n" + rows.join("\n"), folio: { kind: "table" } });
    nodes.push({ id: "kb", type: "text", x: 2600, y: below, width: 880, height: 600,
      text: ["待办", "进行中", "已完成"].map((t, c) => "## " + t + "\n" + Array.from({ length: 25 }, (_, i) => "- [" + (c === 2 ? "x" : " ") + "] 条目 " + c + "-" + i).join("\n")).join("\n\n"), folio: { kind: "kanban" } });
    nodes.push({ id: "cal", type: "text", x: 2600, y: below + 700, width: 640, height: 520, text: "", folio: { kind: "calendar", anchor: "2026-12-01",
      notes: Array.from({ length: 60 }, (_, i) => ({ id: "c" + i, date: "2026-12-" + String(1 + (i % 28)).padStart(2, "0"), text: "记事 " + i })) } });
    return { nodes, edges };
  }

  async function openCanvas(name, data) {
    const raw = JSON.stringify(data, null, "\t");
    const f = await app.vault.create(prefix + "-" + name + ".canvas", raw);
    files.push(f);
    const t = now();
    await plugin.openBoard(f);
    const v = plugin.views().find((view) => view.file === f);
    v.contentEl.getBoundingClientRect();
    const sync = now() - t;
    // Markdown in cards renders asynchronously; wait until the rendered count settles.
    let last = -1, rendered = 0;
    for (let i = 0; i < 100; i++) {
      await pause(50);
      rendered = v.contentEl.querySelectorAll(".folio-card-rendered").length;
      if (rendered === last) break;
      last = rendered;
    }
    return { v, f, bytes: raw.length, openSync: +sync.toFixed(1), openSettled: +(now() - t).toFixed(1), rendered };
  }

  function dragCard(v, ids, steps = 30) {
    const board = v.board;
    const node = board.nodes.find((n) => n.id === ids[0]);
    board.camera = { ...board.camera, z: 1 };
    board.center(node.x + node.width / 2, node.y + node.height / 2);
    board.select(ids);
    const el = v.contentEl.querySelector('.fc-frame[data-id="' + ids[0] + '"] .folio-card');
    const r = el.getBoundingClientRect();
    const x = r.left + 10, y = r.top + 10;
    const target = document.elementFromPoint(x, y) || el;
    const times = [];
    times.push(timed(() => target.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, pointerId: 9, button: 0, buttons: 1, clientX: x, clientY: y })), board.stage));
    for (let i = 1; i <= steps; i++)
      times.push(timed(() => document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 9, buttons: 1, clientX: x + i * 3, clientY: y + i * 2 })), board.stage));
    const commit = timed(() => document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 9, buttons: 0, clientX: x + steps * 3, clientY: y + steps * 2 })), board.stage);
    return { move: stats(times.slice(1)), commit: +commit.toFixed(1) };
  }

  const results = [];
  const baseline = { dom: document.getElementsByTagName("*").length, body: document.body.children.length };
  try {
    for (const count of sizes) {
      seq = 0;
      const data = generate(count);
      const h0 = heap();
      const { v, f, bytes, openSync, openSettled, rendered } = await openCanvas("n" + count, data);
      const board = v.board;
      const r = { cards: data.nodes.length, edges: data.edges.length, kb: Math.round(bytes / 1024), openSync, openSettled, rendered,
        dom: v.contentEl.getElementsByTagName("*").length, heapMB: heap() - h0 };
      board.fit();
      await pause(100);
      // Pan and zoom.
      const pan = [], zoom = [];
      for (let i = 0; i < 30; i++) pan.push(timed(() => { board.camera = { ...board.camera, x: board.camera.x - 20 }; board.transform(); }, board.stage));
      for (let i = 0; i < 20; i++) zoom.push(timed(() => board.zoomBy(i % 2 ? 1 / 1.1 : 1.1), board.stage));
      r.pan = stats(pan);
      r.zoom = stats(zoom);
      board.center(data.nodes.find((n) => n.id === "n0").x + 110, data.nodes.find((n) => n.id === "n0").y + 70);
      board.camera = { ...board.camera, z: 1 };
      board.transform();
      await pause(50);
      r.dragOne = dragCard(v, ["n" + (count > 10 ? 10 : 1)]);
      const many = data.nodes.filter((n) => n.type === "text" && /^n\d+$/.test(n.id)).slice(0, Math.min(200, count)).map((n) => n.id);
      r.dragMany = { count: many.length, ...dragCard(v, many, 15) };
      // Edits and undo on a large document.
      const edit = [], undo = [];
      for (let i = 0; i < 30; i++) edit.push(timed(() => board.patch("n" + (i % count), { text: "改动 " + i }), board.stage));
      for (let i = 0; i < 30; i++) undo.push(timed(() => board.history(false), board.stage));
      r.edit = stats(edit);
      r.undo = stats(undo);
      r.refresh = stats(Array.from({ length: 10 }, () => timed(() => board.refresh(), board.stage)));
      const t = now();
      board.patch("n0", { text: "保存测试" });
      await v.flush();
      r.save = +(now() - t).toFixed(1);
      const saved = JSON.parse(await app.vault.read(f));
      r.savedIntact = saved.nodes.length === data.nodes.length && saved.nodes.find((n) => n.id === "n0").text === "保存测试";
      results.push(r);
      v.leaf.detach();
      await pause(200);
    }

    // Repeated open / edit / close on a mid-sized canvas: stray DOM and heap growth.
    seq = 0;
    const churnData = generate(Math.min(400, sizes[0] || 400));
    const churnFile = await app.vault.create(prefix + "-churn.canvas", JSON.stringify(churnData));
    files.push(churnFile);
    const heaps = [];
    for (let round = 0; round < 12; round++) {
      await plugin.openBoard(churnFile);
      const v = plugin.views().find((view) => view.file === churnFile);
      await pause(150);
      v.board.select(["n1"]);
      v.board.items.get("n1")?.ctrl?.edit?.();
      await pause(80);
      v.board.items.get("n1")?.ctrl?.finish?.();
      v.board.patch("n2", { text: "轮次 " + round });
      v.board.select(["cal"]);
      await pause(30);
      await v.flush();
      v.leaf.detach();
      await pause(150);
      heaps.push(heap());
    }
    const churn = {
      rounds: heaps.length,
      heapMB: heaps,
      strayBodyChildren: document.body.children.length - baseline.body,
      strayPopovers: document.querySelectorAll(".folio-card-popover, .folio-author-tools, .folio-kb-ghost, .folio-cal-ghost, .folio-para-ghost, .folio-kb-drop-line, .folio-para-drop-line").length,
      domDelta: document.getElementsByTagName("*").length - baseline.dom,
    };
    return { version: plugin.manifest.version, results, churn };
  } finally {
    for (const leaf of app.workspace.getLeavesOfType("folio-canvas-view")) if (files.includes(leaf.view.file)) leaf.detach();
    if (previous) await app.workspace.revealLeaf(previous).catch?.(() => {});
    for (const f of files) if (app.vault.getAbstractFileByPath(f.path) === f) await app.vault.trash(f, false);
  }
}

const cli = process.env.OBSIDIAN_CLI || (process.platform === "darwin" ? "/Applications/Obsidian.app/Contents/MacOS/obsidian-cli" : "obsidian");
const output = execFileSync(cli, ["vault=" + path.basename(root), "eval", "code=(" + measure.toString() + ")(" + JSON.stringify(root) + "," + JSON.stringify(sizes) + ")"],
  { encoding: "utf8", timeout: 600000, maxBuffer: 16 * 1024 * 1024 });
console.log(JSON.stringify(JSON.parse(output.trim().replace(/^=>\s*/, "")), null, 2));
