"use strict";

// Reference maintenance on rename: the plugin's listener and rename passes against a mock
// vault, compared with the original algorithm (full short-name index, one full CanvasDocument
// pass over every closed canvas per rename) kept below as the oracle.
const test = require("node:test");
const assert = require("node:assert/strict");
const { TFile, TFolder } = require("obsidian");
const { default: FolioCanvas } = require("../src/main.ts");
const { CanvasView, TYPE } = require("../src/plugin/canvas-view.ts");
const { CanvasDocument } = require("../src/core/document.ts");
const { relink, readReferences, renameTest } = require("../src/core/references.ts");
const { priorNames } = require("../src/plugin/prior-names.ts");

let clockMs = 1;
function tfile(path, size = 0) {
  return refresh(Object.assign(new TFile(), { path, stat: { ctime: clockMs, mtime: clockMs++, size } }));
}
function refresh(f) {
  f.name = f.path.slice(f.path.lastIndexOf("/") + 1);
  const dot = f.name.lastIndexOf(".");
  f.extension = dot > 0 ? f.name.slice(dot + 1) : "";
  return f;
}

function fixture(paths, canvases = {}) {
  const list = paths.map(tfile);
  const disk = new Map(), cache = new Map();
  for (const [path, text] of Object.entries(canvases)) {
    const f = tfile(path, text.length);
    list.push(f);
    disk.set(f, text);
    cache.set(f, text);
  }
  const counters = { getFiles: 0, cachedRead: 0, process: 0, writes: 0 };
  const handlers = {}, leaves = [];
  const fx = {
    list, disk, cache, counters, handlers, leaves,
    file: path => list.find(f => f.path === path),
    /** A change on disk, as the host reports it unless `event` is false. */
    write(f, text, event = true, stat = true) {
      disk.set(f, text);
      cache.set(f, text);
      if (stat) f.stat = { ...f.stat, mtime: clockMs++, size: text.length };
      if (event) handlers.modify?.(f);
    },
    create(path, text = "") {
      const f = tfile(path, text.length);
      list.push(f);
      if (path.endsWith(".canvas")) { disk.set(f, text); cache.set(f, text); }
      handlers.create?.(f);
      return f;
    },
    remove(path) {
      const f = fx.file(path);
      list.splice(list.indexOf(f), 1);
      disk.delete(f);
      cache.delete(f);
      handlers.delete?.(f);
    },
    app: {
      vault: {
        on(name, fn) { handlers[name] = fn; return {}; },
        adapter: {},
        getFiles() { counters.getFiles++; return list.slice(); },
        getAbstractFileByPath: path => list.find(f => f.path === path) ?? null,
        async cachedRead(f) { counters.cachedRead++; await fx.readGate?.(f); return cache.get(f) ?? disk.get(f); },
        async process(f, fn) {
          counters.process++;
          const raw = disk.get(f), next = fn(raw);
          if (next === raw) return next;
          counters.writes++;
          fx.write(f, next);
          return next;
        },
      },
      workspace: { on: () => ({}), getActiveFile: () => null, getLeavesOfType: type => type === TYPE ? leaves : [] },
    },
    open(path) {
      const f = fx.file(path), doc = new CanvasDocument(disk.get(f));
      const view = Object.assign(Object.create(CanvasView.prototype), {
        session: { file: f, doc }, board: { items: new Map(), commit: fn => doc.edit(fn) },
      });
      leaves.push({ view });
      return doc;
    },
    renameFile(path, to) {
      const f = fx.file(path);
      f.path = to;
      refresh(f);
      handlers.rename(f, path);
    },
    renameFolder(from, to) {
      const moved = list.filter(f => f.path.startsWith(from + "/"));
      const previous = moved.map(f => f.path);
      for (const f of moved) refresh(Object.assign(f, { path: to + f.path.slice(from.length) }));
      handlers.rename(Object.assign(new TFolder(), { path: to }), from);
      moved.forEach((f, i) => handlers.rename(f, previous[i]));
    },
  };
  return fx;
}

async function start(t, fx) {
  globalThis.window = { setTimeout, clearTimeout };
  const plugin = new FolioCanvas();
  const noop = () => {};
  Object.assign(plugin, {
    app: fx.app, loadData: async () => ({}), saveData: noop, registerEvent: noop, registerView: noop,
    addSettingTab: noop, addCommand: noop, removeCommand: noop, addRibbonIcon: noop,
  });
  await plugin.onload();
  t.after(() => { plugin.cleanup.forEach(fn => fn()); delete globalThis.window; });
  const original = plugin.relinkAll.bind(plugin);
  let inflight = 0;
  plugin.calls = [];
  plugin.passes = [];
  plugin.relinkAll = renames => {
    plugin.passes.push(renames.length);
    for (const r of renames) plugin.calls.push([r.oldPath, r.path]);
    inflight++;
    return original(renames).finally(() => inflight--);
  };
  plugin.settled = async () => {
    for (let quiet = 0; quiet < 2;) {
      await new Promise(resolve => setTimeout(resolve, 0));
      quiet = inflight ? 0 : quiet + 1;
    }
  };
  return plugin;
}

// The previous implementation, verbatim in behavior.
function oracleNames(paths, oldPath, path, folder) {
  const names = new Map();
  for (const entry of paths) {
    const prior = entry === path || (folder && entry.startsWith(path + "/")) ? oldPath + entry.slice(path.length) : entry;
    const name = prior.split("/").at(-1);
    for (const key of new Set([name, name.replace(/\.md$/i, "")])) names.set(key, names.has(key) ? null : prior);
  }
  return name => names.get(name);
}
function oraclePatch(raw, oldPath, path, context) {
  const d = new CanvasDocument(raw);
  if (!d.issue) d.edit(v => relink(v, oldPath, path, context));
  return d.source;
}

const canvas = (nodes, extra = "") => '{\n\t"nodes":' + JSON.stringify(nodes, null, "\t") + ',\n\t"edges":[]' + extra + "\n}";
const text = (id, body, folio) => ({ id, type: "text", x: 0, y: 0, width: 10, height: 10, text: body, ...(folio && { folio }) });
const node = (id, type, key, value) => ({ id, type, x: 0, y: 0, width: 10, height: 10, [key]: value });

test("prior names answer as the full index for every name that points into the renamed item", () => {
  const random = seeded(7);
  const pool = ["A", "A/B", "AB", "C", ""];
  const names = ["X.md", "x.MD", "X", "X.png", "Y.md", ".md", "X.md.md", "Same.md"];
  for (let round = 0; round < 400; round++) {
    const paths = [...new Set(Array.from({ length: 2 + Math.floor(random() * 12) },
      () => [pick(random, pool), pick(random, names)].filter(Boolean).join("/")))];
    const folder = random() < 0.4;
    let oldPath, path;
    if (folder) {
      oldPath = pick(random, ["A", "A/B", "C"]);
      path = pick(random, ["D", "A/E", "AB/F"]);
      if (paths.some(p => p.startsWith(path + "/"))) continue;
    } else {
      oldPath = pick(random, paths);
      path = pick(random, ["D/" + pick(random, names), "A/Q.md", oldPath + ".txt"]);
      if (paths.includes(path)) continue;
    }
    const after = paths.map(p => p === oldPath || (folder && p.startsWith(oldPath + "/")) ? path + p.slice(oldPath.length) : p);
    const full = oracleNames(after, oldPath, path, folder);
    const fast = priorNames(after.map(tfile), oldPath, path, folder);
    const changes = p => typeof p === "string" && (p === oldPath || (folder && p.startsWith(oldPath + "/")));
    for (const name of new Set([...names, ...names.map(n => n.replace(/\.md$/i, "")), "missing"])) {
      if (changes(full(name)) || fast(name) !== undefined) assert.equal(fast(name), full(name), JSON.stringify({ paths, oldPath, path, name }));
    }
  }
});

test("reference summaries answer every rename as relink does on the parsed canvas", () => {
  const random = seeded(11);
  assert.equal(readReferences("{"), null);
  assert.deepEqual(readReferences("null"), { paths: [], links: [] });
  const sources = ["A/one.canvas", "C/two.canvas", "three.canvas", "A/B/four.canvas", "A/five.canvas"];
  const files = ["A/X.md", "A/X.png", "C/Y.md", "C/X.md", "A/B/Z.md", "X.png", "Same.md", "C/Same.md"];
  let changing = 0;
  for (let round = 0; round < 300; round++) {
    const folder = random() < 0.3;
    const oldPath = folder ? pick(random, ["A", "C", "A/B"]) : pick(random, [...files, ...sources]);
    const path = folder ? pick(random, ["M", "A/N", "P/Q"]) : pick(random, ["A/", "C/", "", "E/"]) + pick(random, ["X", "Y", "R"]) +
      (random() < 0.15 ? ".txt" : oldPath.slice(oldPath.lastIndexOf(".")));
    const after = [...files, ...sources].map(p => p === oldPath || (folder && p.startsWith(oldPath + "/")) ? path + p.slice(oldPath.length) : p);
    const options = { folder, resolve: oracleNames(after, oldPath, path, folder) };
    // One test shares its answers across every canvas of the round.
    const check = renameTest(oldPath, path, options);
    for (let k = 0; k < 6; k++) {
      const raw = randomCanvas(random, 1);
      const source = after[files.length + Math.floor(random() * sources.length)];
      const expected = relink(JSON.parse(raw), oldPath, path, { ...options, sourcePath: source });
      assert.equal(check(readReferences(raw), source), expected, JSON.stringify({ raw, oldPath, path, source }));
      if (expected) changing++;
    }
  }
  assert.ok(changing > 200, "too few changing cases: " + changing);
  // A link answer for a root canvas and a stored path answer share no cache entry.
  const ambiguous = oracleNames(["C/X.png", "A/X.png"], "X.png", "C/X.png", false);
  const check = renameTest("X.png", "C/X.png", { folder: false, resolve: ambiguous });
  assert.equal(check(readReferences(canvas([text("t", "![[X.png]]")])), "root.canvas"), false);
  assert.equal(check(readReferences(canvas([node("f", "file", "file", "X.png")])), "z.canvas"), true);
});

test("without a canvas a rename reads the file list once and queues nothing", async t => {
  const fx = fixture(["a.md", "b.md", "img.png"]);
  const plugin = await start(t, fx);
  fx.renameFile("a.md", "c.md");
  fx.renameFolder("x", "y");
  fx.renameFile("b.md", "d.md");
  await plugin.settled();
  assert.deepEqual(plugin.calls, []);
  // Canvases listed once on first use, then kept from the vault events; no short names built.
  assert.equal(fx.counters.getFiles, 1);
});

test("the canvas count follows created, deleted and renamed files", async t => {
  const fx = fixture(["a.md", "b.md", "c.txt"]);
  const plugin = await start(t, fx);
  fx.renameFile("a.md", "a1.md");
  fx.create("n/board.canvas", canvas([node("f", "file", "file", "b.md")]));
  fx.renameFile("b.md", "b1.md");
  await plugin.settled();
  assert.equal(fx.disk.get(fx.file("n/board.canvas")), canvas([node("f", "file", "file", "b1.md")]));
  fx.remove("n/board.canvas");
  fx.renameFile("b1.md", "b2.md");
  fx.renameFile("c.txt", "c.canvas");
  fx.renameFile("a1.md", "a2.md");
  fx.renameFile("c.canvas", "c.txt");
  fx.renameFile("a2.md", "a3.md");
  await plugin.settled();
  // Turned into a canvas, then queued like any rename while that pass is pending.
  assert.deepEqual(plugin.calls, [["b.md", "b1.md"], ["c.txt", "c.canvas"], ["a1.md", "a2.md"], ["c.canvas", "c.txt"], ["a2.md", "a3.md"]]);
  fx.renameFile("a3.md", "a4.md");
  await plugin.settled();
  assert.equal(plugin.calls.length, 5);
  // Canvases listed once, short names once a canvas needs them, then one list per pass.
  assert.equal(fx.counters.getFiles, 2 + 2);
});

test("files created after the index is built join its short names", async t => {
  const raw = canvas([text("t", "[[X]]")]);
  const fx = fixture(["n/X.md", "m/Y.md"], { "board.canvas": raw });
  const plugin = await start(t, fx);
  fx.renameFile("m/Y.md", "m/Y1.md");
  await plugin.settled();
  // Now two notes named X: the short link is ambiguous and stays as written.
  fx.create("m/X.md");
  fx.renameFile("n/X.md", "n/X2.md");
  await plugin.settled();
  assert.equal(fx.disk.get(fx.file("board.canvas")), raw);
});

test("a deleted folder reported alone drops its canvases from the count", async t => {
  const fx = fixture(["a.md", "b.md"], { "f/board.canvas": canvas([text("t", "none")]) });
  const plugin = await start(t, fx);
  fx.renameFile("a.md", "a1.md");
  await plugin.settled();
  assert.equal(plugin.calls.length, 1);
  // The host removes the folder and its files, here with one event for the folder only.
  fx.list.splice(fx.list.indexOf(fx.file("f/board.canvas")), 1);
  fx.handlers.delete(Object.assign(new TFolder(), { path: "f" }));
  fx.renameFile("b.md", "b1.md");
  await plugin.settled();
  assert.equal(plugin.calls.length, 1);
});

test("a short-name index that missed a change rebuilds from the file list", async t => {
  const raw = canvas([text("t", "[[X]]")]);
  const fx = fixture(["n/X.md", "m/Y.md"], { "board.canvas": raw });
  const plugin = await start(t, fx);
  fx.renameFile("m/Y.md", "m/X.md");
  await plugin.settled();
  // Gone without a delete event: the index still lists it and must not answer from it.
  fx.list.splice(fx.list.indexOf(fx.file("m/X.md")), 1);
  fx.renameFile("n/X.md", "n/X2.md");
  await plugin.settled();
  assert.equal(fx.disk.get(fx.file("board.canvas")), canvas([text("t", "[[n/X2]]")]));
});

test("a canvas whose references a rename misses is not read again until it changes", async t => {
  const raw = canvas([text("t", "[[Note]] [[C/Y]]"), node("f", "file", "file", "img.png")]);
  const fx = fixture(["Note.md", "C/Y.md", "img.png", "Other.md"], { "a.canvas": raw, "b.canvas": raw, "c.canvas": raw });
  const plugin = await start(t, fx);
  const reads = async (...steps) => {
    const before = fx.counters.cachedRead;
    for (const [from, to] of steps) fx.renameFile(from, to);
    await plugin.settled();
    return fx.counters.cachedRead - before;
  };
  assert.equal(await reads(["Other.md", "O1.md"]), 3);
  assert.equal(await reads(["O1.md", "O2.md"], ["O2.md", "O3.md"]), 0);
  // Changed: reported; only seen in a new size and time; reported with the same size and time.
  const next = canvas([text("t", "[[O3]]")]);
  fx.write(fx.file("a.canvas"), next);
  fx.write(fx.file("b.canvas"), next, false);
  fx.write(fx.file("c.canvas"), next, true, false);
  assert.equal(await reads(["O3.md", "O4.md"]), 3);
  // A canvas's own write is a change: read once after it, then not again.
  assert.equal(await reads(["img.png", "img1.png"]), 3);
  assert.equal(await reads(["img1.png", "img2.png"]), 0);
  for (const name of ["a", "b", "c"]) assert.equal(fx.disk.get(fx.file(name + ".canvas")), canvas([text("t", "[[O4]]")]));
  assert.equal(fx.counters.writes, 3);
});

test("renames that arrive together reach each canvas in one read and one write, in order", async t => {
  const raw = canvas([text("t", "[[A]] [[Q]]"), node("f", "file", "file", "A.md")]);
  const fx = fixture(["A.md", "Q.md", "Z.md"], { "one.canvas": raw, "two.canvas": canvas([text("t", "none")]) });
  const plugin = await start(t, fx);
  fx.renameFile("A.md", "B.md");
  fx.renameFile("B.md", "C.md");
  fx.renameFile("Q.md", "A.md");
  fx.renameFile("Z.md", "Z1.md");
  await plugin.settled();
  assert.deepEqual(plugin.passes, [4]);
  assert.deepEqual([fx.counters.cachedRead, fx.counters.process, fx.counters.writes], [2, 1, 1]);
  assert.equal(fx.disk.get(fx.file("one.canvas")), canvas([text("t", "[[C]] [[A]]"), node("f", "file", "file", "C.md")]));
});

test("renames that arrive during a pass run in the next one, after it", async t => {
  const raw = canvas([text("t", "[[A]]")]);
  const fx = fixture(["A.md"], { "one.canvas": raw, "two.canvas": raw });
  const plugin = await start(t, fx);
  const gate = Promise.withResolvers();
  fx.readGate = () => gate.promise;
  fx.renameFile("A.md", "B.md");
  await new Promise(resolve => setImmediate(resolve));
  fx.renameFile("B.md", "C.md");
  fx.renameFile("C.md", "D.md");
  fx.readGate = undefined;
  gate.resolve();
  await plugin.settled();
  assert.deepEqual(plugin.passes, [1, 2]);
  assert.equal(fx.disk.get(fx.file("one.canvas")), canvas([text("t", "[[D]]")]));
  assert.equal(fx.disk.get(fx.file("two.canvas")), canvas([text("t", "[[D]]")]));
});

test("a canvas that fails to update leaves the rest of the pass and the queue running", async t => {
  const raw = canvas([node("f", "file", "file", "A.md")]);
  const fx = fixture(["A.md", "B.md"], { "bad.canvas": raw, "good.canvas": raw });
  const plugin = await start(t, fx);
  const process = fx.app.vault.process;
  fx.app.vault.process = (f, fn) => f.path === "bad.canvas" ? Promise.reject(Error("disk")) : process(f, fn);
  fx.renameFile("A.md", "A1.md");
  await plugin.settled();
  fx.renameFile("B.md", "B1.md");
  await plugin.settled();
  assert.equal(fx.disk.get(fx.file("good.canvas")), raw.replace("A.md", "A1.md"));
  assert.equal(fx.disk.get(fx.file("bad.canvas")), raw);
  assert.deepEqual(plugin.passes, [1, 1]);
});

test("a pending update keeps later renames queued even when no canvas remains", async t => {
  const fx = fixture(["a.md", "b.md"], { "board.canvas": canvas([node("f", "file", "file", "a.md")]) });
  const plugin = await start(t, fx);
  const gate = Promise.withResolvers();
  fx.readGate = () => gate.promise;
  fx.renameFile("a.md", "a2.md");
  await new Promise(resolve => setImmediate(resolve));
  fx.list.splice(fx.list.indexOf(fx.file("board.canvas")), 1);
  fx.renameFile("b.md", "b2.md");
  gate.resolve();
  await plugin.settled();
  assert.deepEqual(plugin.calls, [["a.md", "a2.md"], ["b.md", "b2.md"]]);
});

test("queued updates resolve short names as the vault stood at their own event", async t => {
  const raw = canvas([text("t", "[[X]] [[Y]]")]);
  const fx = fixture(["n/X.md", "m/Z.md", "n/Y.md"], { "board.canvas": raw });
  const plugin = await start(t, fx);
  // X is unique for the first event; the second makes it ambiguous before either update runs.
  fx.renameFile("n/X.md", "n/X1.md");
  fx.renameFile("m/Z.md", "m/X.md");
  fx.renameFile("n/Y.md", "n/Y2.md");
  fx.renameFile("n/Y2.md", "n/Y3.md");
  await plugin.settled();
  assert.equal(fx.disk.get(fx.file("board.canvas")), raw.replace("[[X]] [[Y]]", "[[n/X1]] [[n/Y3]]"));
  assert.equal(fx.counters.writes, 1);
});

test("a stale cached copy decides only whether to look; the write follows the file on disk", async t => {
  const fresh = canvas([text("t", "[[n/Old]] newer"), node("f", "file", "file", "n/Old.md")]);
  const fx = fixture(["n/Old.md"], {
    "stale.canvas": canvas([node("f", "file", "file", "n/Old.md")]),
    "missed.canvas": canvas([text("t", "nothing")]),
    "settled.canvas": canvas([node("f", "file", "file", "n/Old.md")]),
  });
  fx.disk.set(fx.file("stale.canvas"), fresh);
  fx.disk.set(fx.file("missed.canvas"), fresh);
  fx.disk.set(fx.file("settled.canvas"), canvas([node("f", "file", "file", "n/New.md")]));
  const plugin = await start(t, fx);
  fx.renameFile("n/Old.md", "n/New.md");
  await plugin.settled();
  assert.equal(fx.disk.get(fx.file("stale.canvas")), fresh.replaceAll("n/Old", "n/New"));
  assert.equal(fx.disk.get(fx.file("missed.canvas")), fresh);
  assert.deepEqual([fx.counters.process, fx.counters.writes], [2, 1]);
});

test("read-only and unparseable canvases are never processed and keep their bytes", async t => {
  const duplicate = '{"nodes":[{"id":"f","type":"file","file":"Old.md","file":"Old.md","x":0,"y":0,"width":1,"height":1}]}';
  const newer = '{"nodes":[{"id":"f","type":"file","file":"Old.md","x":0,"y":0,"width":1,"height":1}],"folio":{"schemaVersion":99}}';
  const fx = fixture(["Old.md"], { "dup.canvas": duplicate, "broken.canvas": '{"nodes":[[[Old]]', "newer.canvas": newer });
  const plugin = await start(t, fx);
  fx.renameFile("Old.md", "New.md");
  await plugin.settled();
  assert.equal(fx.counters.process, 0);
  assert.deepEqual([...fx.disk.values()], [duplicate, '{"nodes":[[[Old]]', newer]);
});

test("a referenced canvas keeps big integers, unknown fields, order and formatting", async t => {
  const raw = '{\n\t"nodes":[\n\t\t{"id":"f","type":"file","file":"a/Old.md","x":9007199254740993,"y":0,"width":1,"height":1,"vc":{"k":1}},\n' +
    '\t\t{"id":"t","type":"text","text":"[[Old]] `[[Old]]` [[Other]]","x":0,"y":0,"width":1,"height":1}\n\t],\n\t"edges":[],\n\t"z":{"n":12345678901234567890}\n}';
  const fx = fixture(["a/Old.md", "Other.md"], { "b.canvas": raw });
  const plugin = await start(t, fx);
  fx.renameFile("a/Old.md", "a/New.md");
  await plugin.settled();
  assert.equal(fx.disk.get(fx.file("b.canvas")), raw.replace('"a/Old.md"', '"a/New.md"').replace("[[Old]] `", "[[a/New]] `"));
});

test("views opened or closed while an update waits are handled as they stand when it runs", async t => {
  const raw = canvas([node("f", "file", "file", "Old.md")]);
  const fx = fixture(["Old.md", "Two.md"], { "opened.canvas": raw, "closed.canvas": raw });
  const doc = fx.open("closed.canvas");
  const plugin = await start(t, fx);
  const gate = Promise.withResolvers();
  fx.readGate = () => gate.promise;
  fx.renameFile("Two.md", "Three.md");
  fx.renameFile("Old.md", "New.md");
  await new Promise(resolve => setImmediate(resolve));
  const opened = fx.open("opened.canvas");
  fx.leaves.shift();
  fx.readGate = undefined;
  gate.resolve();
  await plugin.settled();
  assert.equal(opened.source, raw.replace("Old.md", "New.md"));
  assert.equal(fx.disk.get(fx.file("opened.canvas")), raw);
  assert.equal(fx.disk.get(fx.file("closed.canvas")), raw.replace("Old.md", "New.md"));
  assert.equal(doc.source, raw);
});

test("a long pass yields between canvases and skips one deleted meanwhile", async t => {
  const raw = canvas([node("f", "file", "file", "Old.md")]);
  const fx = fixture(["Old.md"], { "a.canvas": raw, "b.canvas": raw, "c.canvas": raw });
  let clock = 0;
  t.mock.method(performance, "now", () => (clock += 20));
  const plugin = await start(t, fx);
  let turns = 0;
  fx.readGate = f => {
    if (f.path === "a.canvas") {
      fx.list.splice(fx.list.indexOf(fx.file("b.canvas")), 1);
      setImmediate(() => turns++);
    }
  };
  fx.renameFile("Old.md", "New.md");
  await plugin.settled();
  assert.ok(turns > 0);
  assert.equal(fx.counters.cachedRead, 2);
  assert.equal(fx.disk.get(fx.file("c.canvas")), raw.replace("Old.md", "New.md"));
});

// Random vaults, canvases and rename sequences against the previous algorithm.
function seeded(seed) {
  return () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x80000000;
  };
}
const pick = (random, list) => list[Math.floor(random() * list.length)];

function randomCanvas(random, i) {
  const links = ["[[X]]", "[[X.md]]", "[[A/X]]", "[[./X#h]]", "[[../X|a]]", "[[/A/X]]", "[[Same]]", "![[X.png]]",
    "[[A/B/Z]]", "`[[X]]`", "[[Y\\|t]]", "[[x]]", "[[../C/Y]]", "[[./B/Z]]"];
  const nodes = [];
  for (let k = 0; k < 1 + Math.floor(random() * 4); k++) {
    const r = random();
    if (r < 0.5) nodes.push(text("t" + k, Array.from({ length: 1 + Math.floor(random() * 3) }, () => pick(random, links)).join(" "),
      random() < 0.3 ? { kind: pick(random, ["note", "table", "kanban"]) } : undefined));
    else if (r < 0.7) nodes.push(node("f" + k, "file", "file", pick(random, ["A/X.md", "A/X.md#h", "C/Y.md", "A/B/Z.md", "X.png", "Gone.md"])));
    else if (r < 0.85) nodes.push(node("g" + k, "group", "background", pick(random, ["X.png", "A/X.png", "C/img.png"])));
    else nodes.push({ ...text("c" + k, ""), folio: { kind: "calendar", days: { "2026-01-02": { image: pick(random, ["X.png", "A/X.png"]) } } } });
  }
  const raw = canvas(nodes, ',\n\t"big":9007199254740993');
  return i === 0 && random() < 0.3 ? raw.replace('"nodes":', '"nodes":[],"nodes":') : raw;
}

test("random renames match the previous algorithm byte for byte, with and without yielding", async t => {
  const random = seeded(2026);
  const files = ["A/X.md", "A/X.png", "C/Y.md", "C/X.md", "A/B/Z.md", "X.png", "Same.md", "C/Same.md", "C/img.png", "D/x.MD"];
  const boards = ["A/one.canvas", "C/two.canvas", "three.canvas", "A/B/four.canvas"];
  let rewritten = 0, reads = 0;
  for (let round = 0; round < 160; round++) {
    const sources = Object.fromEntries(boards.map((b, i) => [b, randomCanvas(random, i)]));
    const yieldAll = random() < 0.5;
    // Groups of synchronous renames; each group's updates run before the next group.
    const groups = Array.from({ length: 1 + Math.floor(random() * 3) }, () =>
      Array.from({ length: 1 + Math.floor(random() * 3) }, () => random()));

    await t.test("round " + round, async st => {
      if (yieldAll) {
        let clock = 0;
        st.mock.method(performance, "now", () => (clock += 20));
      }
      const fx = fixture(files, sources);
      const plugin = await start(st, fx);
      const oracle = new Map(Object.entries(sources));
      let oraclePaths = [...files, ...boards], oracleWrites = 0, serial = 0;
      for (const group of groups) {
        // Changes between passes: canvases edited (reported, or only seen in the file's size and
        // time), created and deleted; notes created and deleted, which change the short names.
        const change = random();
        const canvases = [...oracle.keys()].filter(p => p.endsWith(".canvas"));
        if (change < 0.15 && canvases.length) {
          const board = pick(random, canvases), raw = randomCanvas(random, 1);
          fx.write(fx.file(board), raw, random() < 0.5);
          oracle.set(board, raw);
        } else if (change < 0.25) {
          const board = pick(random, ["E/", "A/", "", "C/"]) + "new" + serial++ + ".canvas", raw = randomCanvas(random, 1);
          if (!fx.file(board)) {
            fx.create(board, raw);
            oracle.set(board, raw);
            oraclePaths.push(board);
          }
        } else if (change < 0.32 && canvases.length) {
          const board = pick(random, canvases);
          fx.remove(board);
          oracle.delete(board);
          oraclePaths = oraclePaths.filter(p => p !== board);
        } else if (change < 0.45) {
          const note = pick(random, ["E/X.md", "Same.md", "A/x.md", "E/X.png", "C/Y.md"]);
          if (!fx.file(note)) {
            fx.create(note);
            oraclePaths.push(note);
          }
        } else if (change < 0.55) {
          const notes = fx.list.map(f => f.path).filter(p => !p.endsWith(".canvas"));
          if (notes.length) {
            const note = pick(random, notes);
            fx.remove(note);
            oraclePaths = oraclePaths.filter(p => p !== note);
          }
        }
        const events = [];
        const parents = new Map();
        const emit = (oldPath, path, folder) => {
          for (const [from, to] of parents) if (oldPath.startsWith(from + "/") && path === to + oldPath.slice(from.length)) return;
          if (folder) parents.set(oldPath, path);
          events.push([oldPath, path, folder, oracleNames(oraclePaths, oldPath, path, folder)]);
        };
        for (const r of group) {
          const live = fx.list.map(f => f.path);
          if (r < 0.25) {
            const from = pick(random, ["A", "C", "A/B"]), to = pick(random, ["M", "A/N", "C/O", "P/Q"]) + serial++;
            if (!live.some(p => p.startsWith(from + "/"))) continue;
            const mapped = p => p.startsWith(from + "/") ? to + p.slice(from.length) : p;
            oraclePaths = oraclePaths.map(mapped);
            for (const [k, v] of [...oracle]) { oracle.delete(k); oracle.set(mapped(k), v); }
            emit(from, to, true);
            for (const p of live.filter(p => p.startsWith(from + "/"))) emit(p, mapped(p), false);
            fx.renameFolder(from, to);
          } else {
            const from = pick(random, live);
            const ext = from.slice(from.lastIndexOf("."));
            const to = pick(random, ["A/", "C/", "", "E/"]) + pick(random, ["X", "Y", "Same", "R" + serial++]) +
              (random() < 0.15 ? ".txt" : ext);
            if (live.includes(to)) continue;
            oraclePaths = oraclePaths.map(p => p === from ? to : p);
            if (oracle.has(from)) { oracle.set(to, oracle.get(from)); oracle.delete(from); }
            emit(from, to, false);
            fx.renameFile(from, to);
          }
        }
        // The queued updates run after the group, against the canvases present then. One pass
        // carries the whole group, so a canvas is written at most once for it.
        const before = new Map(oracle);
        for (const [oldPath, path, folder, resolve] of events) {
          for (const [board, raw] of oracle) {
            if (!board.endsWith(".canvas")) continue;
            const next = oraclePatch(raw, oldPath, path, { folder, resolve, sourcePath: board });
            if (next !== raw) oracle.set(board, next);
          }
        }
        for (const [board, raw] of oracle) if (board.endsWith(".canvas") && before.get(board) !== raw) oracleWrites++;
        await plugin.settled();
      }
      const actual = new Map([...fx.disk].map(([f, raw]) => [f.path, raw]));
      reads += fx.counters.cachedRead;
      assert.deepEqual(actual, oracle);
      assert.equal(fx.counters.writes, oracleWrites);
      rewritten += oracleWrites;
    });
  }
  assert.ok(rewritten > 100, "too few rewrites to compare: " + rewritten);
  t.diagnostic("rewrites " + rewritten + ", reads " + reads);
});
