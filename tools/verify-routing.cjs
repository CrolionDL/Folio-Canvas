"use strict";

const { execFileSync } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const vault = process.argv[2];
if (!vault || !path.isAbsolute(vault) || path.basename(vault) !== "FolioCanvas-TestVault")
  throw Error("Pass the absolute path of the dedicated FolioCanvas-TestVault.");

const cli = process.env.OBSIDIAN_CLI || "/Applications/Obsidian.app/Contents/MacOS/obsidian-cli";
const token = "folioRouting_" + randomUUID().slice(0, 8);
const timer = new Int32Array(new SharedArrayBuffer(4));
const check = (condition, message) => { if (!condition) throw Error(message); };
const equal = (actual, expected, message) =>
  check(JSON.stringify(actual) === JSON.stringify(expected),
    message + "，实际 " + JSON.stringify(actual) + "，预期 " + JSON.stringify(expected));
const near = (a, b, tolerance = 1.2) => Math.abs(a - b) <= tolerance;

function run(...args) {
  return execFileSync(cli, ["vault=" + path.basename(vault), ...args], {
    // SIGKILL: a CDP input call can hang and ignore the default SIGTERM.
    timeout: 12000, killSignal: "SIGKILL", encoding: "utf8", maxBuffer: 1024 * 1024,
  }).trim();
}
if (fs.realpathSync(run("vault", "info=path")) !== fs.realpathSync(vault))
  throw Error("Obsidian CLI resolved the wrong vault.");

function evaluate(fn, ...args) {
  const code = "(" + fn + ")(" + args.map(arg => JSON.stringify(arg)).join(",") + ")";
  const ascii = code.replace(/[^\x00-\x7f]/g, char =>
    "\\u" + char.charCodeAt(0).toString(16).padStart(4, "0"));
  return JSON.parse(run("eval", "code=" + ascii).replace(/^=>\s*/, ""));
}

async function open(expectedVault, token, name, source) {
  if (app.vault.adapter.getBasePath() !== expectedVault) throw Error("Unexpected vault.");
  const plugin = app.plugins.plugins["folio-canvas"];
  if (!plugin) throw Error("Enable Folio Canvas in the dedicated vault.");
  const state = window[token] ??= {
    previous: app.workspace.activeLeaf,
    files: new Map(),
    leaves: new Set(),
    trace: [],
  };
  if (state.leaf) {
    await state.leaf.view.closeBoard();
    state.leaf.detach();
    state.leaves.delete(state.leaf);
    state.leaf = null;
  }
  let file = state.files.get(name);
  if (!file) {
    if (typeof source !== "string") source = JSON.stringify(source, null, 2) + "\n";
    file = await app.vault.create("工程/Folio-Accept-" + token + "-" + name + ".canvas", source);
    state.files.set(name, file);
  }
  await plugin.openBoard(file);
  state.leaf = app.workspace.getLeavesOfType("folio-canvas-view")
    .find(item => item.view.session?.file === file);
  if (!state.leaf?.view.board) throw Error("Missing Folio view for " + file.path);
  state.leaves.add(state.leaf);
  state.trace.length = 0;
  const board = state.leaf.view.board;
  board.stage.addEventListener("pointerdown", event => {
    state.trace.push({
      type: event.type, trusted: event.isTrusted,
      card: event.target.closest(".fc-frame")?.dataset.id,
      body: !!event.target.closest(".folio-card-body"),
      title: !!event.target.closest(".folio-group-title"),
      tableHandle: !!event.target.closest(".fc-table-drag"),
      line: event.target.classList.contains("fc-hit"),
      handle: event.target.classList.contains("fc-port"),
    });
  }, { capture: true });
  board.stage.addEventListener("pointerup", event => {
    state.trace.push({ type: event.type, trusted: event.isTrusted });
  }, { capture: true });
  return { name: file.path, version: plugin.manifest.version };
}

function renderer(token, operation, options) {
  const { leaf, trace } = window[token];
  const board = leaf.view.board;
  const stage = board.stage;
  const rect = stage.getBoundingClientRect();
  const point = (x, y) => ({
    x: rect.left + board.camera.x + x * board.camera.z,
    y: rect.top + board.camera.y + y * board.camera.z,
  });
  const checkedPoint = p => {
    if (p.x <= rect.left + 1 || p.x >= rect.right - 1 || p.y <= rect.top + 1 || p.y >= rect.bottom - 1)
      throw Error("Pointer is outside the visible stage: " + JSON.stringify(p));
    return p;
  };
  const midpoint = element => {
    if (!element) throw Error("Missing pointer target");
    const b = element.getBoundingClientRect();
    return checkedPoint({ x: b.left + b.width / 2, y: b.top + b.height / 2 });
  };
  const routes = [...board.routes];
  const paths = [...stage.querySelectorAll(".fc-hit")];
  const pathsById = new Map(routes.map(([id, route]) =>
    [id, paths.find(path => path.getAttribute("d") === route.d)]));
  if (operation === "point") return checkedPoint(point(options.x, options.y));
  // A card inside a group answers its first press through the group: pick it first to drag it alone.
  if (operation === "select") {
    board.select(options.ids);
    return [...board.selected];
  }
  if (operation === "hit") {
    const element = document.elementFromPoint(options.x, options.y);
    return { inStage: stage.contains(element), cls: String(element?.className?.baseVal ?? element?.className ?? element?.tagName) };
  }
  if (operation === "screen") return {
    stage: midpoint(stage), camera: board.camera, viewport: board.viewport(),
    // Edges are rerouted for a new zoom only once it has rested (zoom styles, then the lines).
    settled: !board.zoomTimer && !board.zoomLinesTimer,
  };
  if (operation === "card") {
    const node = board.nodes.find(node => node.id === options.id);
    if (!node) throw Error("Missing node " + options.id);
    if (options.target === "blank")
      return checkedPoint(point(node.x + 8, node.y + node.height - 8));
    const frame = stage.querySelector('.fc-frame[data-id="' + CSS.escape(options.id) + '"]');
    if (options.target === "title") return midpoint(frame.querySelector(".folio-group-title"));
    if (options.target === "tableHandle") return midpoint(frame.querySelector(".fc-table-drag"));
    return checkedPoint(point(node.x + node.width * .42, node.y + node.height * .43));
  }
  if (operation === "handle") {
    return midpoint(stage.querySelectorAll(".fc-handles .fc-port")[2]);
  }
  if (operation === "line") {
    const line = pathsById.get(options.id);
    if (!line) throw Error("Missing rendered path " + options.id);
    const actual = line.getPointAtLength(line.getTotalLength() * .49).matrixTransform(line.getScreenCTM());
    return checkedPoint({ x: actual.x, y: actual.y });
  }
  if (operation === "button") {
    const buttons = [...leaf.view.contentEl.querySelectorAll(".fc-context-tools button, .fc-tool-popover button")];
    const button = buttons.find(element => element.getAttribute("aria-label") === options.label ||
      element.textContent.trim() === options.label);
    return midpoint(button);
  }
  const edgePaths = Object.fromEntries(routes.map(([id, r]) => {
    const hit = pathsById.get(id);
    if (!hit || hit.previousElementSibling.getAttribute("d") !== r.d)
      throw Error("Route did not appear in the SVG: " + id);
    let samples;
    if (options?.sample) {
      const length = hit.getTotalLength();
      const matrix = hit.getScreenCTM();
      samples = Array.from({ length: 91 }, (_, n) => {
        const p = hit.getPointAtLength(n * length / 90).matrixTransform(matrix);
        return { x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100 };
      });
    }
    return [id, {
      d: r.d, fromSide: r.fromSide, toSide: r.toSide, x1: r.x1, y1: r.y1,
      x2: r.x2, y2: r.y2, bendX: r.bendX, bendY: r.bendY, samples,
    }];
  }));
  return {
    routes: edgePaths, selected: [...board.selected], activeEdge: board.activeEdge,
    gesture: board.gesture, nodes: board.nodes, trace: trace.slice(-4), zoom: board.camera.z,
  };
}

async function cleanup(token) {
  const state = window[token];
  if (!state) return true;
  delete window[token];
  try {
    for (const leaf of state.leaves) {
      await leaf.view.closeBoard?.();
      leaf.detach();
    }
    if (state.previous) await app.workspace.revealLeaf(state.previous);
  } finally {
    for (const file of state.files.values())
      if (app.vault.getAbstractFileByPath(file.path) === file) await app.vault.delete(file);
  }
  return [...state.files.values()].every(file => !app.vault.getAbstractFileByPath(file.path));
}

let file;
let zoom;
const state = (operation = "read", options = {}) => evaluate(renderer, token, operation, options);
const board = (name, source = null) => {
  const opened = evaluate(open, vault, token, name, source);
  if (!file) console.log("Folio Canvas " + opened.version + " · Obsidian CDP trusted renderer events");
  file = path.join(vault, opened.name);
  zoom = state("screen").camera.z;
};
const disk = () => JSON.parse(fs.readFileSync(file, "utf8"));
const find = ({ nodes }, id) => nodes.find(node => node.id === id);
const position = (data, id) => {
  const { x, y } = find(data, id);
  return [x, y];
};

function mouse(type, point, params = {}) {
  const result = run("dev:cdp", "method=Input.dispatchMouseEvent", "params=" + JSON.stringify({
    type, ...point, ...params,
  }));
  if (/^(?:error|failed|unable|debugger is)/i.test(result)) throw Error(result);
}
const press = point => mouse("mousePressed", point, { button: "left", buttons: 1, clickCount: 1 });
const release = point => mouse("mouseReleased", point, { button: "left", buttons: 0, clickCount: 1 });
const click = point => { press(point); release(point); };
const world = (x, y) => state("point", { x, y });
const card = (id, target) => state("card", target ? { id, target } : { id });
const button = label => click(state("button", { label }));
const offset = (point, dx, dy) => ({ x: point.x + dx * zoom, y: point.y + dy * zoom });

function frameAt(x, y, z) {
  let screen = state("screen");
  // Ctrl with the wheel is a trackpad pinch: 0.01 per unit, at most 0.15 a step (⌘ wheel is 0.002).
  for (let i = 0; Math.abs(screen.camera.z - z) > .004 && i < 12; i++) {
    const deltaY = Math.max(-15, Math.min(15, Math.log(screen.camera.z / z) * 100));
    mouse("mouseWheel", screen.stage, { modifiers: 2, deltaX: 0, deltaY });
    screen = state("screen");
  }
  check(near(screen.camera.z, z, .02), "可信滚轮未达到请求的缩放 " + z);
  const vp = screen.viewport;
  mouse("mouseWheel", screen.stage, {
    deltaX: (x - vp.x - vp.width / 2) * screen.camera.z,
    deltaY: (y - vp.y - vp.height / 2) * screen.camera.z,
  });
  let settled = state("screen");
  for (let i = 0; !settled.settled && i < 20; i++) {
    Atomics.wait(timer, 0, 0, 50);
    settled = state("screen");
  }
  check(settled.settled, "缩放后连线未重新布线");
  zoom = settled.camera.z;
  return zoom;
}

function drag(start, end, hit, sample = false) {
  const before = fs.readFileSync(file, "utf8");
  press(start);
  try {
    const pressed = state();
    const down = pressed.trace.at(-1);
    check(down?.type === "pointerdown" && down.trusted && hit(down),
      "鼠标按下没有命中预期位置 " + JSON.stringify(down) + " · 落点 " + JSON.stringify(state("hit", start)));
    check(pressed.gesture, "可信按下未开始拖动");
    mouse("mouseMoved", { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 },
      { button: "left", buttons: 1 });
    mouse("mouseMoved", end, { button: "left", buttons: 1 });
    // Hold longer than the save debounce before confirming that a preview is read-only.
    Atomics.wait(timer, 0, 0, 250);
    const preview = state("read", { sample });
    check(preview.gesture, "松手前未捕获拖动预览");
    equal(fs.readFileSync(file, "utf8"), before, "预览提前写盘");
    return preview;
  } finally {
    release(end);
  }
}

function saved(test) {
  let settled;
  for (let i = 0; i < 15; i++) {
    settled = state();
    if (!settled.gesture && test(disk())) break;
    Atomics.wait(timer, 0, 0, 65);
  }
  check(settled && !settled.gesture && test(disk()), "松手后未自动存盘");
  check(settled.trace.at(-1)?.type === "pointerup" && settled.trace.at(-1)?.trusted,
    "没有收到可信鼠标松手事件");
  return settled;
}

function move(id, dx, dy, target = "body", samples = false) {
  const start = card(id, target);
  const preview = drag(start, offset(start, dx, dy),
    event => event.card === id && (target === "blank" || event[target]), samples);
  const settled = state("read", { sample: samples });
  equal(settled.selected, [id], "拖动后选中错误图层");
  return { preview, settled };
}

function text(id, x, y, width = 100, height = 88) {
  return { id, type: "text", x, y, width, height, text: id, folio: { kind: "text" } };
}
function group(id, x, y, width, height, column = false) {
  return { id, type: "group", x, y, width, height, label: id,
    ...(column && { folio: { kind: "column" } }) };
}
const e = (id, fromNode, toNode) => ({ id, fromNode, toNode });

function columns() {
  board("columns", {
    nodes: [
      group("Outer", 0, 0, 418, 238), group("Left", 24, 24, 154, 100, true),
      group("Right", 470, 24, 160, 180, true),
      text("a", 24, 263, 128, 50), text("b", 260, 252, 128, 50),
      text("c", 482, 80, 128, 50), text("d", 482, 142, 128, 50),
      text("free", 260, 92, 134, 64), text("free-alt", 205, 166, 112, 48),
    ],
    edges: [],
  });
  frameAt(310, 220, .8);
  const drop = (id, x, y) => drag(card(id), world(x, y), event => event.card === id && event.body);
  const colPositions = (data, ids) => ids.map(id => position(data, id));
  drop("a", 88, 80);
  equal(position(state(), "a"), [36, 80], "首张卡片未进入空列");
  // Text brought into a container takes its lines' height, so the slots follow from that height.
  const line = find(saved(data => find(data, "a").y === 80), "a").height;
  check(line > 20 && line < 50, "入列的文字卡没有收到文字高度 " + line);
  const second = 80 + line + 12;
  equal(find(state(), "Left").height, 56 + line + 12, "空列没有按首张卡片定高");
  drop("b", 88, second - 6);
  equal(colPositions(state(), ["a", "b"]), [[36, 80], [36, second]], "入列后没有按槽位排列");
  saved(data => find(data, "b").y === second);
  drop("b", 88, 68);
  equal(colPositions(state(), ["b", "a"]), [[36, 80], [36, second]], "同列未交换上下顺序");
  saved(data => find(data, "b").y === 80);
  drop("b", 540, 132);
  const transferred = saved(data => find(data, "b").x === 482);
  equal(colPositions(transferred, ["a", "c", "b", "d"]),
    [[36, 80], [482, 80], [482, 142], [482, 142 + line + 12]], "跨列后目标顺序或原列补位错误");
  equal(find(transferred, "Left").height, 56 + line + 12, "原列高度未收缩补位");
  equal(find(transferred, "Right").height, 56 + 50 + 12 + line + 12 + 50 + 12, "目标列高度未扩大");

  const beforeGroup = state();
  const outer = move("Outer", 30, 30, "blank").settled;
  for (const id of ["Outer", "Left", "a", "free", "free-alt"]) {
    const prior = position(beforeGroup, id);
    position(outer, id).forEach((value, i) => check(near(value, prior[i] + 30), "拖动外组遗漏成员 " + id));
  }
  for (const id of ["Right", "c", "b", "d"])
    equal(position(outer, id), position(beforeGroup, id), "拖动外组影响了组外成员 " + id);
  saved(data => position(data, "Outer")[0] === position(outer, "Outer")[0]);

  // The outer group is picked: a drag there moves it whole, so the container is picked first.
  state("select", { ids: ["Left"] });
  const separated = move("Left", 0, 205, "title").settled;
  const dy = find(separated, "Left").y - find(outer, "Left").y;
  check(near(dy, 205) && find(separated, "a").y - find(outer, "a").y === dy, "拖列没有带走列内卡");
  equal(colPositions(separated, ["free", "free-alt"]), colPositions(outer, ["free", "free-alt"]),
    "拖列平移了外组自由成员");
  const free = find(separated, "free");
  const alt = find(separated, "free-alt");
  const bounds = find(separated, "Outer");
  equal([bounds.x, bounds.y, bounds.width, bounds.height],
    [alt.x - 24, free.y - 24, free.x + free.width - alt.x + 48, alt.y + alt.height - free.y + 48],
    "列退出后外组未按余下自由卡收框");
  const persisted = saved(data => find(data, "Left").y === find(separated, "Left").y);
  board("columns");
  equal(state().nodes, persisted.nodes, "列和外组几何保存后重开不一致");
  return "正文→列标题→外组空白按层命中；入列、同列逆序，文字卡收到 " + line + " 高，跨列后原列收缩、目标列扩大，外组拖动带成员，移出列仅带列内卡，自动写盘并重开。";
}

const cross = (a, b) => a.x * b.y - a.y * b.x;
const delta = (a, b) => ({ x: b.x - a.x, y: b.y - a.y });
function crossingPairs(routes) {
  function intersects(a, b) {
    for (let i = 1; i < a.length; i++) {
      for (let j = 1; j < b.length; j++) {
        const r = delta(a[i - 1], a[i]);
        const s = delta(b[j - 1], b[j]);
        const d = delta(a[i - 1], b[j - 1]);
        const denominator = cross(r, s);
        if (Math.abs(denominator) < 1e-5) continue;
        const t = cross(d, s) / denominator;
        const u = cross(d, r) / denominator;
        if (t < 0 || t >= 1 || u < 0 || u >= 1) continue;
        const p = { x: a[i - 1].x + t * r.x, y: a[i - 1].y + t * r.y };
        if ([a[0], a.at(-1), b[0], b.at(-1)].every(tip =>
          Math.hypot(tip.x - p.x, tip.y - p.y) > .8)) return true;
      }
    }
    return false;
  }
  const entries = Object.entries(routes);
  return entries.flatMap(([first, a], i) => entries.slice(i + 1)
    .filter(([, b]) => intersects(a.samples, b.samples))
    .map(([second]) => first + " × " + second));
}

function crossingFixture(name, dense) {
  const nodes = [text("a", 0, 0), text("b", 330, 330), text("c", 0, 330), text("d", 330, 0)];
  const edges = [e("diag1", "a", "b"), e("diag2", "c", "d")];
  if (dense) {
    nodes.push(text("end", 410, 135));
    edges.push(e("parallel1", "a", "d"), e("parallel2", "a", "d"),
      e("same", "a", "end"), e("bottom", "c", "b"), e("a-c", "a", "c"),
      e("d-e", "d", "end"), e("c-e", "c", "end"), e("d-b", "d", "b"));
  }
  board(name, { nodes, edges });
  frameAt(224, 209, .85);
  const { preview, settled } = move("b", 16, -24, "body", true);
  check(near(find(settled, "b").x, 346) && near(find(settled, "b").y, 306), "被拖对角卡没有移动到目标");
  const a = crossingPairs(preview.routes);
  const b = crossingPairs(settled.routes);
  check(b.length < a.length, "松手后 SVG 路线交叉对未减少 " + JSON.stringify({ a, b }));
  let spacing;
  if (dense) {
    const { parallel1, parallel2, same } = settled.routes;
    equal([parallel1.fromSide, parallel2.fromSide, same.fromSide],
      ["right", "right", "right"], "散列端口未共同落在起始卡右侧");
    const ports = [parallel1, parallel2, same].map(route => route.samples[0].y);
    const portGap = Math.min(...ports.slice(1).map((y, i) => y - ports[i]));
    const lineGap = Math.hypot(...Object.values(delta(parallel1.samples[45], parallel2.samples[45])));
    check(portGap > 10 && lineGap > 10 && parallel1.d !== parallel2.d,
      "同向端口或平行线缺少可见间隔 " + JSON.stringify([portGap, lineGap]));
    spacing = [portGap.toFixed(1), lineGap.toFixed(1)];
  }
  saved(data => near(find(data, "b").y, 306));
  equal(disk().edges, edges, "自动路由写入了边字段");
  check(disk().nodes.length === nodes.length, "自动路由新增节点");
  board(name);
  equal(state().nodes, disk().nodes, "重开后节点变化");
  equal(Object.keys(state().routes), edges.map(edge => edge.id), "重开后线路丢失");
  equal(disk().edges, edges, "重开后边字段变化");
  return { a: a.length, b: b.length, spacing };
}

function routing() {
  const small = crossingFixture("diagonals", false);
  const dense = crossingFixture("dense", true);
  return "SVG 中相交线对在松手后由 " + small.a + " 降至 " + small.b +
    "（4 卡 2 线），由 " + dense.a + " 降至 " + dense.b + "（5 卡 10 线）；" +
    "密集图同侧端口最小间隔 " + dense.spacing[0] + "px，平行线中点间隔 " +
    dense.spacing[1] + "px；重开保留节点和原始边字段。";
}

const sides = route => [route.fromSide, route.toSide];
function sticky() {
  board("mixed", fs.readFileSync(path.join(__dirname, "../fixtures/legacy-mixed.canvas"), "utf8"));
  frameAt(316, 123, .93);
  const original = state().routes["edge-a"];
  equal(sides(original), ["right", "left"], "混合样例的旧连接未使用原来一对侧边");
  state("select", { ids: ["table"] });
  const moved = move("table", 0, 45, "tableHandle").settled.routes["edge-a"];
  equal(sides(moved), sides(original), "小幅上下移动后仍面向对方的边被替换");
  check(near(moved.y1, moved.y2, .05), "落差 48 以内未对齐");
  const geom = saved(data => find(data, "table").y > 20);
  const note = find(geom, "note");
  const table = find(geom, "table");
  const gap = Math.abs(note.y + note.height / 2 - table.y - table.height / 2);
  frameAt(301, 88, 47 / gap);
  check(gap > 30 && gap < 48, "样例落差不在 48 以内 " + gap);
  // Lines are laid out in canvas units: zooming past 48 screen pixels leaves the path as it is (L41).
  const drawn = state().routes["edge-a"].d;
  equal(drawn, moved.d, "缩小改变了连线路径");
  frameAt(301, 88, 49 / gap);
  equal(state().routes["edge-a"].d, drawn, "放大改变了连线路径");
  // Farther apart than 48 on the canvas, with neither edge close to the other's, the line keeps the drop.
  frameAt(316, 123, .93);
  const apart = move("table", 0, 14, "tableHandle").settled;
  const far = Math.abs(note.y + note.height / 2 - find(apart, "table").y - find(apart, "table").height / 2);
  const dropped = apart.routes["edge-a"];
  check(far > 48 && near(Math.abs(dropped.y1 - dropped.y2), far, .05),
    "落差超过 48 仍被拉平 · " + JSON.stringify({ far, y1: dropped.y1, y2: dropped.y2 }));
  equal(sides(dropped), sides(original), "加大落差改变了仍面向对方的原边");
  frameAt(105, 120, .64);
  const reversed = move("table", -655, 0, "tableHandle").settled.routes["edge-a"];
  equal(sides(reversed), ["left", "right"], "终点到相反一侧后没有重新选边");
  saved(data => find(data, "table").x < 0);
  const fileEdge = disk().edges.find(edge => edge.id === "edge-a");
  equal([fileEdge.fromSide, fileEdge.toSide], ["right", "left"], "自动预览覆盖了原始边属性");
  board("mixed");
  equal(sides(state().routes["edge-a"]), ["left", "right"], "重开后未按保存的节点位置重选边");
  return [gap, far].map(value => value.toFixed(1));
}

function signedBend(r) {
  const dx = r.x2 - r.x1;
  const dy = r.y2 - r.y1;
  return (-(r.bendX - (r.x1 + r.x2) / 2) * dy +
    (r.bendY - (r.y1 + r.y2) / 2) * dx) / Math.hypot(dx, dy);
}

function bentCurve() {
  const edge = { ...e("line", "start", "end"), fromSide: "right", toSide: "left" };
  board("bend", { nodes: [text("start", 20, 60), text("end", 380, 79)], edges: [edge] });
  frameAt(250, 86, 1.1);
  click(state("line", { id: "line" }));
  equal(state().activeEdge, "line", "可信点击没有选中连线");
  button("连线路径");
  button("曲线");
  saved(data => data.edges[0]?.folio?.route === "curve");
  check(state().routes.line.d.includes(" C "), "路由菜单没有选成曲线");
  // The route menu stays open for further switches and can cover the bend handle: close it first.
  button("连线路径");
  const handle = state("handle");
  drag(handle, offset(handle, 0, -60), event => event.handle);
  const bent = saved(data => data.edges[0]?.folio?.manualBend === true);
  const bend = disk().edges[0].folio.bend;
  check(bend < -50 && near(signedBend(bent.routes.line), bend, .05), "手柄偏移没有进入实际曲线路径");
  const moved = move("end", 22, 18).settled;
  check(near(signedBend(moved.routes.line), bend, .05), "移动终点丢失手动弯折");
  saved(data => near(find(data, "end").x, 402));
  board("bend");
  const reopened = state().routes.line;
  check(near(signedBend(reopened), bend, .05), "重开后手动弯折几何改变");
  equal(disk().edges[0].folio, { route: "curve", manualBend: true, bend }, "重开后手动弯折字段改变");
  click(state("line", { id: "line" }));
  button("连线路径");
  button("复位弯折");
  const reset = saved(data => data.edges[0]?.folio?.manualBend === undefined);
  check(near(signedBend(reset.routes.line), 0, .05), "复位没有恢复自动曲线");
  equal(disk().edges[0].folio, { route: "curve" }, "复位后仍有手动弯折字段");
  return bend;
}

try {
  const scenarios = [
    ["C5", columns],
    ["D2", routing],
    ["D3", () => {
      const [close, far] = sticky();
      const bend = bentCurve();
      return "旧笔记→表格落差 " + close + " 时对齐且缩放不改路径、" + far +
        " 时保留落差，反向后 right/left 换成 left/right；曲线手柄写入弯折 " +
        bend + "，移动终点与重开仍保留，复位清除手动字段。";
    }],
  ];
  const requested = process.argv.find(arg => arg.startsWith("--scenarios="))?.split("=")[1].split(",");
  for (const [id, exercise] of scenarios) {
    if (requested && !requested.includes(id)) continue;
    try {
      console.log("PASS " + id + " " + exercise());
    } catch (error) {
      console.error("FAIL " + id + " " + error.stack);
      process.exitCode = 1;
    }
  }
} finally {
  check(evaluate(cleanup, token), "Could not remove disposable routing fixtures.");
}
