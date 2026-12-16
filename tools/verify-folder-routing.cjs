"use strict";

// Run serially with an idle, dedicated vault. No preferences are persisted.
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const vault = process.argv[2];
if (!vault || !path.isAbsolute(vault) || fs.realpathSync(vault) !== vault || path.basename(vault) !== "FolioCanvas-TestVault")
  throw Error("Expected the dedicated FolioCanvas-TestVault");
const cli = process.env.OBSIDIAN_CLI || "/Applications/Obsidian.app/Contents/MacOS/obsidian-cli";
const prefix = "工程/Folio-Route-" + crypto.randomUUID();

async function exercise(root, prefix) {
  const w = app.workspace, vault = app.vault, plugin = app.plugins.plugins["folio-canvas"];
  if (vault.adapter.getBasePath() !== root || !plugin || plugin.views().length || plugin.settings.folders.length)
    throw Error("Expected an idle test vault without configured folders");
  const previous = w.activeLeaf, original = plugin.settings.folders;
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  const check = (ok, message) => { if (!ok) throw Error(message); };
  function guard() {
    w.iterateAllLeaves(leaf => {
      const file = leaf.getViewState().state?.file;
      if (leaf.view.file?.path?.startsWith("试用/") || (typeof file === "string" && file.startsWith("试用/")))
        throw Error("Protected tab open");
    });
  }
  guard();
  const folio = "folio-canvas-view", report = [], files = [], leaves = new Set();
  const dir = await vault.createFolder(prefix);
  const image = dir.path + "/example.png";
  const raw = JSON.stringify({
    nodes: [
      { id: "pic", type: "file", file: image, x: 0, y: 0, width: 200, height: 230,
        folio: { caption: "Image note", captionHeight: 30, showName: false } },
      { id: "crop", type: "file", file: image, x: 250, y: 0, width: 100, height: 200,
        folio: { crop: { x: 0, y: 0, w: .5, h: 1 }, showName: false } },
    ], edges: [], folio: { schemaVersion: 1, lines: [{ id: "free", fromNode: "pic", toNode: "", folio: { to: { x: 215, y: 110 } } }] },
    thirdParty: { big: "BIG" },
  }).replace('"BIG"', "9007199254740993");
  const trace = [], modified = [];
  let watched;
  const event = vault.on("modify", file => { if (watched === file) modified.push(file.name); });
  const leaf = () => {
    const l = w.getLeaf("tab");
    check(l !== previous, "existing tab");
    leaves.add(l);
    return l;
  };
  const close = async l => { await l.view.flush?.(); l.detach(); leaves.delete(l); await pause(250); };
  const first = leaf();
  const proto = Object.getPrototypeOf(first);
  const host = proto.setViewState;
  // Observe the type handed to the host underneath Folio's adapter.
  function observe(state, ...args) {
    if (watched && state.state?.file === watched.path) trace.push(state.type);
    return host.call(this, state, ...args);
  }
  try {
    const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="), c => c.charCodeAt(0));
    files.push(await vault.createBinary(image, png.buffer));
    proto.setViewState = observe;
    plugin.settings.folders = [dir.path];
    plugin.syncRouting();
    for (const mode of ["file", "link", "background", "outside", "reuse", "native", "disabled"]) {
      guard();
      if (mode === "disabled") {
        plugin.settings.folders = [];
        plugin.syncRouting();
        check(proto.setViewState === observe, "did not restore original method");
      }
      const count = mode === "file" ? 5 : 1;
      for (let i = 0; i < count; i++) {
        const name = (mode === "outside" ? prefix + "-other" : dir.path + "/" + mode + i) + ".canvas";
        const f = await vault.create(name, raw);
        files.push(f);
        const l = report.length ? leaf() : first;
        if (mode === "background") { w.setActiveLeaf(previous, { focus: true }); await pause(120); }
        else w.setActiveLeaf(l, { focus: true });
        if (mode === "reuse") {
          await l.openFile(files.find(file => file.path === prefix + "-other.canvas"));
          await pause(450);
          check(l.view.getViewType() === "canvas", "expected native starting view");
        }
        const before = w.activeLeaf;
        trace.length = modified.length = 0;
        watched = f;
        if (mode === "link") await w.openLinkText(f.path, "", false);
        else if (mode === "background") await l.setViewState({ type: "canvas", state: { file: f.path }, active: false });
        else await l.openFile(f);
        await pause(450);
        if (mode === "native") { await l.view.openNative(); await pause(450); }
        const type = l.view.getViewType(), active = w.activeLeaf === l;
        const focusOK = mode === "background" ? before === previous && w.activeLeaf === previous : active;
        const loaded = l.view.file === f && (type === folio ? !!l.view.board : !!l.view.canvas);
        await close(l);
        const unchanged = await vault.read(f) === raw;
        const expected = mode === "outside" || mode === "disabled" ? ["canvas"] :
          mode === "native" ? [folio, "canvas"] : [folio];
        report.push({ mode, trace: trace.slice(), before: before === l, active, type, loaded, writes: modified.length, unchanged,
          pass: loaded && type === expected.at(-1) && trace.join() === expected.join() &&
            focusOK && (type !== folio || (unchanged && !modified.length)) });
        watched = null;
      }
    }
  } finally {
    watched = null;
    plugin.settings.folders = original;
    plugin.syncRouting();
    if (proto.setViewState === observe) proto.setViewState = host;
    vault.offref(event);
    for (const l of leaves) if (files.includes(l.view.file) || l.view.getViewType() === "empty") await close(l);
    if (previous) await w.revealLeaf(previous);
    for (const file of files.reverse())
      if (file.path.startsWith(prefix) && vault.getAbstractFileByPath(file.path) === file) await vault.delete(file);
  }
  return JSON.stringify(report);
}

try {
  const result = execFileSync(cli, ["vault=FolioCanvas-TestVault", "eval",
    "code=(" + exercise + ")(" + JSON.stringify(vault) + "," + JSON.stringify(prefix) + ")"],
    { encoding: "utf8", timeout: 90000 }).trim().replace(/^=>\s*/, "");
  console.log(result);
  const rows = JSON.parse(result);
  if (rows.length !== 11 || rows.some(row => !row.pass)) process.exitCode = 1;
} finally {
  const dir = path.join(vault, prefix);
  if (fs.existsSync(dir) && fs.realpathSync(dir) === dir && !fs.readdirSync(dir).length) fs.rmdirSync(dir);
}
