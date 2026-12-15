"use strict";

// Rename maintenance on synthetic vaults held in memory. Drives the plugin's real rename
// listener, updateReferences, CanvasDocument and relink against a mock vault: no Obsidian
// process, disk latency or rendering. Counts are deterministic; timings depend on the machine.
//
// Usage: node tools/perf-renames.cjs [--root DIR] [--quick] [--only NAME[,NAME]] [--json FILE]
//                                    [--compare FILE]
//   --root     repository whose src/ is measured (default: this one), e.g. a worktree of a
//              baseline commit, so one script measures both builds
//   --quick    one repetition per scenario and the smaller sizes only
//   --json     write the full results
// Columns: sync = event handlers, total = until the queue drains, heapMB = heap growth during
// the handlers (after a forced GC, garbage included), longest = longest stretch without a
// macrotask turn, then host call counts and a digest of every canvas's final text.
//   --compare  fail unless final canvas contents and write counts match an earlier --json run

const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");
const { registerHooks } = require("node:module");

const args = process.argv.slice(2);
const option = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const root = path.resolve(option("--root") ?? path.join(__dirname, ".."));
const quick = args.includes("--quick");
const only = option("--only")?.split(",");

// A young generation large enough that the handlers rarely trigger a scavenge, so the heap growth
// they leave approximates what they allocate. Re-run this script with the flags if they are missing.
const FLAGS = ["--expose-gc", "--max-semi-space-size=128"];
if (!FLAGS.every(flag => process.execArgv.includes(flag))) {
  const child = require("node:child_process").spawnSync(process.execPath, [...FLAGS, __filename, ...args], { stdio: "inherit" });
  process.exit(child.status ?? 1);
}

const stub = require("node:url").pathToFileURL(path.join(__dirname, "../tests/obsidian-stub.cjs")).href;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "obsidian") return { url: stub, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});
const gc = globalThis.gc;

const { TFile, TFolder } = require("obsidian");
const { default: FolioCanvas } = require(path.join(root, "src/main.ts"));
const { CanvasView, TYPE } = require(path.join(root, "src/plugin/canvas-view.ts"));
const { CanvasDocument } = require(path.join(root, "src/core/document.ts"));
globalThis.window ??= { setTimeout, clearTimeout };

const BIG = "9007199254740993";

let clock = 1;
function file(filePath, size = 0) {
  const f = new TFile();
  f.path = filePath;
  f.stat = { ctime: clock, mtime: clock++, size };
  rebase(f);
  return f;
}
function rebase(f) {
  f.name = f.path.slice(f.path.lastIndexOf("/") + 1);
  const dot = f.name.lastIndexOf(".");
  f.extension = dot > 0 ? f.name.slice(dot + 1) : "";
  f.basename = dot > 0 ? f.name.slice(0, dot) : f.name;
}

// One canvas: `cards` Markdown notes with an unrelated link each (about 120 characters), plus
// references to notes/Target.md and an image when `hit`. Tab indentation, an unknown root field
// and an integer beyond 2^53 as Obsidian and older plugins leave them.
function canvasSource(index, cards, hit) {
  const nodes = [];
  for (let k = 0; k < cards; k++) {
    nodes.push({
      id: "c" + index + "-" + k, type: "text", x: (k % 10) * 260, y: Math.floor(k / 10) * 180,
      width: 220, height: 140, folio: { kind: "note" },
      text: "## Card " + k + "\n\nNotes about topic " + k + " with [[Topic " + k + "]] and a few more words to pad.",
    });
  }
  if (hit) {
    nodes[0].text += "\n\nSee [[Target]], [[notes/Target#Plan|the plan]] and ![[assets/img1.png]]. Also [[m1]] and [[moving/m2|two]].";
    nodes.push({ id: "f" + index, type: "file", file: "notes/Target.md", x: 0, y: -400, width: 400, height: 300 });
  }
  return JSON.stringify({ nodes, edges: [], vendor: { big: "BIG", note: "kept" } }, null, "\t")
    .replace('"BIG"', BIG);
}

function vaultFixture({ files, canvases = 0, cards = 50, hits = 0, open = 0 }) {
  const list = [];
  for (let i = 0; i < files; i++) {
    list.push(file(i % 12 === 0 ? "assets/img" + i + ".png" : "d" + (i % 200) + "/n" + i + ".md"));
  }
  list.push(file("notes/Target.md"), file("dup/Same.md"), file("other/Same.md"));
  for (let i = 0; i < 1000; i++) list.push(file("moving/m" + i + ".md"));
  const disk = new Map(), cache = new Map();
  const boards = [];
  for (let j = 0; j < canvases; j++) {
    const source = canvasSource(j, cards, j < hits);
    const f = file("boards/b" + j + ".canvas", source.length);
    list.push(f);
    boards.push(f);
    disk.set(f, source);
    cache.set(f, disk.get(f));
  }
  const counters = { getFiles: 0, cachedRead: 0, process: 0, writes: 0 };
  const handlers = {};
  const vault = {
    on(name, callback) { handlers[name] = callback; return {}; },
    getFiles() { counters.getFiles++; return list.filter(f => f instanceof TFile); },
    // A path lookup kept up to date on rename, as the host keeps one.
    getAbstractFileByPath: p => fixture.byPath.get(p) ?? null,
    async cachedRead(f) { counters.cachedRead++; return cache.get(f) ?? disk.get(f); },
    async process(f, fn) {
      counters.process++;
      const raw = disk.get(f);
      const next = fn(raw);
      if (next === raw) return next;
      counters.writes++;
      disk.set(f, next);
      cache.set(f, next);
      f.stat = { ...f.stat, mtime: clock++, size: next.length };
      handlers.modify?.(f);
      return next;
    },
  };
  // Open views are the first `open` canvases, half of them hit when hits allow.
  const leaves = boards.slice(0, open).map(f => {
    const doc = new CanvasDocument(disk.get(f));
    const view = Object.assign(Object.create(CanvasView.prototype), {
      session: { file: f, doc },
      board: { items: new Map(), commit: fn => doc.edit(fn) },
    });
    return { view };
  });
  const workspace = {
    on: () => ({}), getActiveFile: () => null,
    getLeavesOfType: type => type === TYPE ? leaves : [],
  };
  const byPath = new Map(list.map(f => [f.path, f]));
  const fixture = { app: { vault, workspace }, list, disk, boards, leaves, counters, handlers, byPath };
  return fixture;
}

async function plugin(fixture) {
  const instance = new FolioCanvas();
  const noop = () => {};
  Object.assign(instance, {
    app: fixture.app, loadData: async () => ({}), saveData: noop, registerEvent: noop,
    registerView: noop, addSettingTab: noop, addCommand: noop, removeCommand: noop, addRibbonIcon: noop,
  });
  await instance.onload();
  // Completion: track every pass the listener queues serially (one rename each before 0.5.1).
  const entry = typeof instance.relinkAll === "function" ? "relinkAll" : "updateReferences";
  const original = instance[entry].bind(instance);
  let inflight = 0;
  instance[entry] = (...a) => {
    inflight++;
    return original(...a).finally(() => inflight--);
  };
  instance.settled = async () => {
    for (let quiet = 0; quiet < 2;) {
      await new Promise(resolve => setImmediate(resolve));
      quiet = inflight ? 0 : quiet + 1;
    }
  };
  return instance;
}

// Renames `target` as Obsidian does: paths change first, then one event per item.
function renameFile(fixture, f, to) {
  const from = f.path;
  f.path = to;
  rebase(f);
  fixture.byPath.delete(from);
  fixture.byPath.set(to, f);
  fixture.handlers.rename(f, from);
}
function renameFolder(fixture, from, to) {
  const folder = Object.assign(new TFolder(), { path: to });
  const moved = fixture.list.filter(f => f.path.startsWith(from + "/"));
  const previous = moved.map(f => f.path);
  for (const f of moved) fixture.byPath.delete(f.path);
  for (const f of moved) { f.path = to + f.path.slice(from.length); rebase(f); fixture.byPath.set(f.path, f); }
  fixture.handlers.rename(folder, from);
  return () => moved.forEach((f, i) => fixture.handlers.rename(f, previous[i]));
}

function digest(fixture) {
  const hash = crypto.createHash("sha256");
  for (const f of fixture.boards) hash.update(f.path + "\0" + fixture.disk.get(f) + "\0");
  for (const { view } of fixture.leaves) hash.update(view.session.file.path + "\0" + view.session.doc.source + "\0");
  return hash.digest("hex").slice(0, 16);
}

const target = fixture => fixture.list.find(f => f.path === "notes/Target.md");
const unrelated = (fixture, i = 0) => fixture.list.find(f => f.path === "d" + (7 + i) % 200 + "/n" + (7 + i) + ".md")
  ?? fixture.list.find(f => f.path.startsWith("d" + (7 + i) % 200 + "/"));

// Each scenario returns the synchronous dispatch (the event handlers) and an optional late part.
const scenarios = [];
// `prepare` runs before measuring, unmeasured: a first rename that has read every canvas once.
const add = (name, setup, act, reps = 5, prepare) => scenarios.push({ name, setup, act, reps, prepare });
const firstRename = f => renameFile(f, unrelated(f, 101), "d9/first.md");
for (const files of [1000, 10000, 50000, 100000])
  add("empty-" + files, { files }, f => renameFile(f, unrelated(f), "d7/renamed.md"));
for (const [canvases, cards] of [[100, 50], [500, 50], [100, 250], [500, 250]])
  add(`miss-${canvases}x${cards}`, { files: 10000, canvases, cards },
    f => renameFile(f, unrelated(f), "d7/renamed.md"), cards * canvases > 50000 ? 3 : 5);
add("miss-100x50-100k", { files: 100000, canvases: 100, cards: 50 }, f => renameFile(f, unrelated(f), "d7/renamed.md"));
for (const hits of [0, 10, 100])
  add("hits-" + hits, { files: 10000, canvases: 100, cards: 50, hits }, f => renameFile(f, target(f), "notes/Target 2.md"));
add("short-ambiguous", { files: 10000, canvases: 100, cards: 50 }, f => renameFile(f, f.list.find(x => x.path === "dup/Same.md"), "dup/Renamed.md"));
add("burst-10", { files: 10000, canvases: 100, cards: 50 }, f => {
  for (let i = 0; i < 10; i++) renameFile(f, unrelated(f, i * 3), "d" + i + "/burst" + i + ".md");
});
add("burst-50", { files: 10000, canvases: 100, cards: 50 }, f => {
  for (let i = 0; i < 50; i++) renameFile(f, unrelated(f, i * 3), "d" + i + "/burst" + i + ".md");
}, 3);
add("chain-10-hits-10", { files: 10000, canvases: 100, cards: 50, hits: 10 }, f => {
  const t = target(f);
  for (let i = 1; i <= 10; i++) renameFile(f, t, "notes/Target " + i + ".md");
});
add("folder-batch", { files: 10000, canvases: 100, cards: 50, hits: 10 }, f => renameFolder(f, "moving", "moved")());
add("folder-late", { files: 10000, canvases: 100, cards: 50, hits: 10 }, f => ({ late: renameFolder(f, "moving", "moved") }), 1);
add("burst-late-50", { files: 10000, canvases: 100, cards: 50 }, f => ({
  steps: Array.from({ length: 50 }, (_, i) => () => renameFile(f, unrelated(f, i * 3), "d" + i + "/late" + i + ".md")),
}), 3);
for (const [canvases, cards] of [[100, 50], [500, 50]])
  add(`again-miss-${canvases}x${cards}`, { files: 10000, canvases, cards },
    f => renameFile(f, unrelated(f), "d7/renamed.md"), 5, firstRename);
add("again-hits-10", { files: 10000, canvases: 100, cards: 50, hits: 10 },
  f => renameFile(f, target(f), "notes/Target 2.md"), 5, firstRename);
add("again-empty-100000", { files: 100000 }, f => renameFile(f, unrelated(f), "d7/renamed.md"), 5, firstRename);
add("open-10-of-100", { files: 10000, canvases: 100, cards: 50, hits: 10, open: 10 }, f => renameFile(f, target(f), "notes/Target 2.md"));

const median = list => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
const p95 = list => [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.ceil(list.length * 0.95) - 1)];
const round = n => +n.toFixed(2);

async function run(scenario) {
  const sync = [], total = [], heap = [], loop = [];
  let result;
  const reps = quick ? 1 : scenario.reps;
  for (let rep = reps > 1 ? -1 : 0; rep < reps; rep++) {
    const fixture = vaultFixture(scenario.setup);
    const instance = await plugin(fixture);
    if (scenario.prepare) {
      scenario.prepare(fixture);
      await instance.settled();
    }
    const before = { ...fixture.counters };
    gc();
    const heapBefore = process.memoryUsage().heapUsed;
    // Longest stretch without a task turn: what would block painting in the host. A message
    // loop, like a browser's task queue, interleaves with the plugin's own message tasks.
    let last = performance.now(), longest = 0, ticking = true;
    const ticker = new MessageChannel();
    ticker.port1.onmessage = () => {
      const now = performance.now();
      longest = Math.max(longest, now - last);
      last = now;
      if (ticking) ticker.port2.postMessage(null);
      else ticker.port1.close();
    };
    ticker.port2.postMessage(null);
    const start = performance.now();
    const outcome = scenario.act(fixture);
    const dispatched = performance.now();
    const heapAfter = process.memoryUsage().heapUsed;
    let lateMs = 0;
    // Later events, each after a task turn.
    for (const step of outcome?.steps ?? (outcome?.late ? [outcome.late] : [])) {
      await new Promise(resolve => setTimeout(resolve, 0));
      const lateStart = performance.now();
      step();
      lateMs += performance.now() - lateStart;
    }
    await instance.settled();
    const end = performance.now();
    ticking = false;
    for (const cleanup of instance.cleanup ?? []) cleanup();
    if (rep < 0) continue; // warm-up
    sync.push(dispatched - start + lateMs);
    total.push(end - start);
    heap.push((heapAfter - heapBefore) / 1048576);
    loop.push(longest);
    const counts = Object.fromEntries(Object.entries(fixture.counters).map(([k, v]) => [k, v - before[k]]));
    result = { ...counts, digest: digest(fixture) };
  }
  return {
    name: scenario.name, ...scenario.setup, reps,
    syncMs: round(median(sync)), syncP95: round(p95(sync)),
    totalMs: round(median(total)), totalP95: round(p95(total)),
    heapMB: round(median(heap)), longestMs: round(median(loop)),
    ...result,
  };
}

async function main() {
  const results = [];
  for (const scenario of scenarios) {
    if (only && !only.includes(scenario.name)) continue;
    if (quick && /100000|50000|500x250/.test(scenario.name + JSON.stringify(scenario.setup))) continue;
    const r = await run(scenario);
    results.push(r);
    console.log([r.name.padEnd(18), "sync", String(r.syncMs).padStart(8), "total", String(r.totalMs).padStart(8),
      "heapMB", String(r.heapMB).padStart(7), "longest", String(r.longestMs).padStart(8),
      "getFiles", r.getFiles, "read", r.cachedRead, "process", r.process, "writes", r.writes, r.digest].join(" "));
  }
  const report = {
    node: process.version, platform: process.platform, arch: process.arch,
    root, commit: (() => { try { return require("node:child_process").execSync("git rev-parse --short HEAD", { cwd: root }).toString().trim(); } catch { return null; } })(),
    results,
  };
  const out = option("--json");
  if (out) fs.writeFileSync(out, JSON.stringify(report, null, 2) + "\n");
  const compare = option("--compare");
  if (compare) {
    const previous = new Map(JSON.parse(fs.readFileSync(compare, "utf8")).results.map(r => [r.name, r]));
    // Final contents must match. Renames that share a pass write a canvas once for all of them,
    // so fewer writes are expected there; more never are.
    const differences = results.filter(r => previous.has(r.name) &&
      (previous.get(r.name).digest !== r.digest || previous.get(r.name).writes < r.writes));
    for (const r of differences) console.error("content differs or more writes:", r.name);
    for (const r of results.filter(r => previous.has(r.name) && previous.get(r.name).writes > r.writes))
      console.log("fewer writes:", r.name, previous.get(r.name).writes, "->", r.writes);
    if (differences.length) process.exitCode = 1;
    else console.log("final contents match; no scenario writes more than", compare);
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
