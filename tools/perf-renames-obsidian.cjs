"use strict";
// Rename maintenance timed in a real Obsidian window, for two or more builds on the same data.
// Only for the isolated automation vault: it writes synthetic notes and canvases under one
// Perf-<uuid> folder, swaps main.js between runs, and removes the folder afterwards.
//
// Usage: node tools/perf-renames-obsidian.cjs <FolioCanvas-AutoVault> --builds name=/abs/main.js,...
//          [--notes 20000] [--canvases 100] [--cards 50] [--hits 10] [--final /abs/main.js]
// Renames go through Vault.rename, so the host's own link updater stays off. Each build is
// reloaded with plugin:reload. Results print as JSON lines.
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync, spawn } = require("node:child_process");

const args = process.argv.slice(2);
const option = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback; };
const vault = args[0];
const name = "FolioCanvas-AutoVault";
if (!vault || path.basename(vault) !== name || fs.realpathSync(vault) !== vault ||
    !fs.existsSync(path.join(vault, ".no-plugin-sync"))) throw Error("Expected the isolated automation vault");
const dir = path.join(vault, ".obsidian/plugins/folio-canvas");
if (fs.realpathSync(dir) !== dir || fs.readdirSync(path.dirname(dir)).join() !== "folio-canvas")
  throw Error("Shared or unexpected plugins");
const cli = process.env.OBSIDIAN_CLI || "/Applications/Obsidian.app/Contents/MacOS/obsidian-cli";
const run = (...a) => execFileSync(cli, ["vault=" + name, ...a], { encoding: "utf8", timeout: 600000 }).trim();
if (run("vault", "info=path") !== vault) throw Error("Wrong vault");
const builds = option("--builds", "").split(",").filter(Boolean).map(entry => {
  const [label, file] = entry.split("=");
  if (!label || !file || !path.isAbsolute(file) || !fs.existsSync(file)) throw Error("Bad build " + entry);
  return { label, file };
});
if (builds.length < 1) throw Error("Pass --builds name=/abs/main.js,...");
const notes = Number(option("--notes", 20000));
const canvases = Number(option("--canvases", 100));
const cards = Number(option("--cards", 50));
const hits = Number(option("--hits", 10));
const prefix = "Perf-" + crypto.randomUUID();
const root = path.join(vault, prefix);

// The CLI sometimes keeps running after printing an eval result: stop it once the result is in.
function evaluate(fn, ...params) {
  const code = "code=(" + fn + ")(" + params.map(p => JSON.stringify(p)).join(",") + ")";
  return new Promise((resolve, reject) => {
    const child = spawn(cli, ["vault=" + name, "eval", code]);
    let output = "";
    const done = (error, value) => { clearTimeout(timer); child.kill(); error ? reject(error) : resolve(value); };
    const timer = setTimeout(() => done(Error("eval timed out: " + output.slice(-300))), 900000);
    child.stdout.on("data", chunk => {
      output += chunk;
      const line = output.split("\n").find(l => /^=> [{"]/.test(l) && l.endsWith("}"));
      if (line) done(null, JSON.parse(line.replace(/^=>\s*/, "")));
    });
    child.on("exit", () => done(Error("eval ended without a result: " + output.slice(-300))));
  });
}
function install(build) {
  const temp = path.join(dir, ".main.js." + process.pid + ".tmp");
  fs.copyFileSync(build.file, temp, fs.constants.COPYFILE_EXCL);
  fs.renameSync(temp, path.join(dir, "main.js"));
  run("plugin:reload", "id=folio-canvas");
}

// Same shape as tools/perf-renames.cjs: Markdown notes with one unrelated link, and for hit
// canvases a short link, a heading link, an image embed and a file card to notes/Target.md.
function canvasSource(index, hit) {
  const nodes = [];
  for (let k = 0; k < cards; k++) nodes.push({
    id: "c" + index + "-" + k, type: "text", x: (k % 10) * 260, y: Math.floor(k / 10) * 180, width: 220, height: 140,
    folio: { kind: "note" }, text: "## Card " + k + "\n\nNotes about topic " + k + " with [[Topic " + k + "]] and a few more words to pad.",
  });
  if (hit) {
    nodes[0].text += "\n\nSee [[Target]], [[" + prefix + "/notes/Target#Plan|the plan]] and ![[" + prefix + "/assets/img1.png]].";
    nodes.push({ id: "f" + index, type: "file", file: prefix + "/notes/Target.md", x: 0, y: -400, width: 400, height: 300 });
  }
  return JSON.stringify({ nodes, edges: [], vendor: { big: "BIG" } }, null, "\t").replace('"BIG"', "9007199254740993");
}
function writeTree(files) {
  for (const [rel, text] of files) {
    const file = path.join(root, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text, { flag: "wx" });
  }
}

async function waitIndexed(prefix, expected) {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  let count = 0;
  for (let i = 0; i < 1200; i++) {
    count = app.vault.getFiles().filter(f => f.path.startsWith(prefix + "/")).length;
    if (count === expected) { await wait(1500); return JSON.stringify({ count, canvases: app.vault.getFiles().filter(f => f.extension === "canvas").length }); }
    await wait(250);
  }
  return JSON.stringify({ error: "index timeout", count });
}

async function measure(prefix, label, scenario, rounds) {
  const v = app.vault, plugin = app.plugins.plugins["folio-canvas"];
  const wait = ms => new Promise(r => setTimeout(r, ms));
  if (document.hidden) return JSON.stringify({ error: "Window hidden: timers would be throttled" });
  if (!plugin || Object.keys(app.plugins.plugins).length !== 1 || plugin.views().length ||
      app.workspace.getLeavesOfType("canvas").length || v.getConfig("alwaysUpdateLinks"))
    return JSON.stringify({ error: "Unexpected host state" });
  let inflight = 0, calls = 0, lastEnd = 0, reads = 0, writes = 0;
  // The pass the listener queues: one per rename in 0.5.0, one per group of renames since.
  const entry = typeof plugin.relinkAll === "function" ? "relinkAll" : "updateReferences";
  const update = plugin[entry];
  plugin[entry] = async function (...a) {
    inflight++; calls++;
    try { return await update.apply(this, a); } finally { inflight--; lastEnd = performance.now(); }
  };
  const ownRead = Object.hasOwn(v, "cachedRead"), cachedRead = v.cachedRead;
  v.cachedRead = function (...a) { reads++; return cachedRead.apply(this, a); };
  const modify = v.on("modify", f => { if (f.path.startsWith(prefix + "/") && f.extension === "canvas") writes++; });
  // Longest stretch without a task turn, from a MessageChannel loop that runs every turn.
  const channel = new MessageChannel();
  let last = 0, gap = 0, ticking = false;
  channel.port1.onmessage = () => {
    const now = performance.now();
    gap = Math.max(gap, now - last);
    last = now;
    if (ticking) channel.port2.postMessage(0);
  };
  const file = p => v.getAbstractFileByPath(prefix + "/" + p);
  const samples = [];
  try {
    for (let round = 0; round < rounds; round++) {
      for (const back of [false, true]) {
        await wait(400);
        const pairs = scenario === "burst"
          ? Array.from({ length: 10 }, (_, i) => ["d" + (i * 7 % 100) + "/n" + (i * 7 + 100) + ".md", "d" + (i * 7 % 100) + "/b" + (i * 7 + 100) + ".md"])
          : scenario === "hit" ? [["notes/Target.md", "notes/Target 2.md"]] : [["d5/n105.md", "d5/n105 renamed.md"]];
        const moves = pairs.map(([a, b]) => back ? [b, a] : [a, b]);
        calls = reads = writes = 0; lastEnd = 0; gap = 0;
        ticking = true; last = performance.now(); channel.port2.postMessage(0);
        const start = performance.now();
        await Promise.all(moves.map(([from, to]) => v.rename(file(from), prefix + "/" + to)));
        const renamed = performance.now() - start;
        for (let quiet = 0; quiet < 3;) { await wait(30); quiet = inflight ? 0 : quiet + 1; }
        ticking = false;
        await wait(20);
        samples.push({ renamed, total: (lastEnd || start + renamed) - start, gap, calls, reads, writes });
      }
    }
  } finally {
    ticking = false;
    channel.port1.close();
    channel.port2.close();
    v.offref(modify);
    if (ownRead) v.cachedRead = cachedRead; else delete v.cachedRead;
    delete plugin[entry];
  }
  const median = k => { const s = samples.map(x => x[k]).sort((a, b) => a - b); return +s[Math.floor(s.length / 2)].toFixed(1); };
  const max = k => +Math.max(...samples.map(x => x[k])).toFixed(1);
  // The first sample is the first rename after loading: no canvas has been read yet.
  const first = samples[0];
  return JSON.stringify({ label, scenario, samples: samples.length, firstMs: +first.total.toFixed(1), firstReads: first.reads,
    renamedMs: median("renamed"), totalMs: median("total"),
    totalMax: max("total"), gapMs: median("gap"), gapMax: max("gap"), calls: median("calls"), reads: median("reads"), writes: median("writes") });
}

async function main() {
  execFileSync("open", ["obsidian://open?vault=" + encodeURIComponent(name)]);
  const results = [];
  const record = r => {
    results.push(r);
    console.log(JSON.stringify(r));
    if (r.error) throw Error(r.error);
  };
  try {
    const noteFiles = [];
    for (let i = 0; i < notes; i++) noteFiles.push(["d" + (i % 100) + "/n" + i + ".md", "# Note " + i + "\n\nBody of note " + i + ".\n"]);
    noteFiles.push(["notes/Target.md", "# Target\n\n## Plan\n"]);
    writeTree(noteFiles);
    record(await evaluate(waitIndexed, prefix, noteFiles.length));
    // No canvas anywhere in the vault yet.
    for (const build of builds) {
      install(build);
      record(await evaluate(measure, prefix, build.label, "empty", 5));
    }
    const boards = Array.from({ length: canvases }, (_, j) => ["boards/b" + j + ".canvas", canvasSource(j, j < hits)]);
    writeTree(boards);
    record(await evaluate(waitIndexed, prefix, noteFiles.length + boards.length));
    for (const build of [...builds].reverse()) {
      install(build);
      for (const [scenario, rounds] of [["miss", 5], ["hit", 5], ["burst", 2]])
        record(await evaluate(measure, prefix, build.label, scenario, rounds));
    }
  } finally {
    const final = option("--final");
    if (final) install({ file: final });
    // Delete through the host so its file index follows; a bulk delete from outside can leave
    // stale entries until the window reloads.
    const left = await evaluate(async p => {
      if (await app.vault.adapter.exists(p)) await app.vault.adapter.rmdir(p, true);
      for (let i = 0; i < 1200 && app.vault.getAbstractFileByPath(p); i++) await new Promise(r => setTimeout(r, 250));
      return JSON.stringify({ left: !!app.vault.getAbstractFileByPath(p), files: app.vault.getAllLoadedFiles().length });
    }, prefix);
    if (fs.existsSync(root) && path.dirname(root) === vault && path.basename(root).startsWith("Perf-"))
      fs.rmSync(root, { recursive: true });
    console.log(JSON.stringify({ cleanup: left }));
  }
  const out = option("--json");
  if (out) fs.writeFileSync(out, JSON.stringify({ prefix, notes, canvases, cards, hits, results }, null, 2) + "\n");
}

main().catch(error => { console.error(error); process.exitCode = 1; });
