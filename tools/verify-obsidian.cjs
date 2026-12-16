// Executes a regression inside an explicitly selected desktop test vault.
// Only files created by this run are edited or removed.
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const vaultPath = process.argv[2];
if (!vaultPath || !path.isAbsolute(vaultPath))
  throw Error("Pass the absolute path of the dedicated test vault.");
const cli =
  process.env.OBSIDIAN_CLI ||
  (process.platform === "darwin"
    ? "/Applications/Obsidian.app/Contents/MacOS/obsidian-cli"
    : "obsidian");
function run(...args) {
  return execFileSync(cli, ["vault=" + path.basename(vaultPath), ...args], {
    encoding: "utf8",
    timeout: 60000,
  }).trim();
}
if (fs.realpathSync(run("vault", "info=path")) !== fs.realpathSync(vaultPath))
  throw Error("CLI resolved the wrong vault.");
const sample = fs.readFileSync(
  path.join(__dirname, "../fixtures/legacy-mixed.canvas"),
  "utf8",
);
async function verify(expectedPath, sample) {
  if (app.vault.adapter.getBasePath() !== expectedPath)
    throw Error("Unexpected vault");
  const plugin = app.plugins.plugins["folio-canvas"];
  if (!plugin) throw Error("Folio Canvas is disabled");
  const report = [],
    created = [],
    leaves = [];
  const previous = app.workspace.activeLeaf;
  const prefix = "工程/Folio-QA-" + crypto.randomUUID().slice(0, 8);
  const check = (pass, message) => {
    if (!pass) throw Error(message);
    report.push(message);
  };
  async function add(name, source) {
    const file = await app.vault.create(
      prefix + "-" + name + ".canvas",
      source,
    );
    created.push(file);
    return file;
  }
  async function open(file) {
    await plugin.openBoard(file);
    const leaf = app.workspace
      .getLeavesOfType("folio-canvas-view")
      .find((l) => l.view.session?.file === file);
    if (!leaf) throw Error("Missing custom view");
    if (!leaves.includes(leaf)) leaves.push(leaf);
    return leaf.view;
  }
  try {
    const file = await add("mixed", sample);
    let view = await open(file);
    check(
      view.contentEl.querySelectorAll(".fc-frame").length === 6,
      "Mixed legacy fixture rendered all six nodes",
    );
    check(
      view.contentEl.querySelector(".fc-table-cell") &&
        view.contentEl.querySelector("[data-topic-id]"),
      "Table and old mind map rendered in Obsidian",
    );
    await view.flush();
    check(
      (await app.vault.read(file)) === sample,
      "Opening the mixed board preserved every source byte",
    );
    // Change only a node outside the group. Keep inside-group bounds, foreign numbers and free lines as controls.
    const foreign = view.board.nodes.find((n) => n.id === "future");
    const oldX = foreign.x;
    view.board.patch(foreign.id, { x: oldX + 37 });
    await view.flush();
    const expected = sample.replace(
      '"x":' + oldX + ',"y":30',
      '"x":' + (oldX + 37) + ',"y":30',
    );
    check(
      expected !== sample && (await app.vault.read(file)) === expected,
      "Editing one coordinate changed exactly its token",
    );
    await view.openNative();
    const native = app.workspace.activeLeaf.view;
    check(
      native.getViewType() === "canvas" && native.file === file,
      "Core Canvas reopened the edited file",
    );
    const nativeData = native.canvas?.getData?.();
    if (nativeData)
      check(
        nativeData.nodes.find((n) => n.id === "future")?.x === oldX + 37,
        "Core Canvas read the new coordinate",
      );
    const fresh = await add("workflow", sample);
    view = await open(fresh);
    const board = view.board;
    const before = board.nodes.length;
    const data = new DataTransfer();
    data.setData("text/plain", "项目\t进度\nA\t完成");
    board.stage.dispatchEvent(
      new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: data,
      }),
    );
    check(
      board.nodes.length === before + 1 &&
        board.nodes.at(-1).folio.kind === "table",
      "Multi-cell paste created a table in the desktop client",
    );
    board.history(false);
    await view.flush();
    check(
      (await app.vault.read(fresh)) === sample,
      "One undo restored the complete pre-paste source",
    );
    board.select(["map"]);
    const root = view.contentEl.querySelector('[data-topic-id="topic-a"]');
    root.focus();
    root.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Tab",
        bubbles: true,
        cancelable: true,
      }),
    );
    const mapNode = () => board.nodes.find((n) => n.id === "map");
    check(
      mapNode().folio.mm.root.children.length === 2,
      "Tab added a child to the legacy topic tree",
    );
    const input = view.contentEl.querySelector(".folio-card-editor");
    if (!input) throw Error("New topic did not enter editing");
    input.value = "验证主题";
    board.finishEditors();
    await view.flush();
    check(
      JSON.parse(await app.vault.read(fresh))
        .nodes.find((n) => n.id === "map")
        .folio.mm.root.children.at(-1).text === "验证主题",
      "New topic text survived a desktop save",
    );
    for (const [name, key] of [
      ["旧文本与色票", "nodes"],
      ["目录", "metadata"],
    ]) {
      const reference = app.vault.getAbstractFileByPath(
        "工程/基准/" + name + ".canvas",
      );
      check(!!reference, "Baseline sample present: " + name);
      if (!reference) continue;
      const raw = await app.vault.read(reference);
      const copy = await add("local-" + name, raw);
      const local = await open(copy);
      await local.flush();
      check(
        (await app.vault.read(copy)) === raw && !!local.board.data[key],
        "Local sample opened without changing bytes: " + name,
      );
    }
    const f = await add("conflict", '{"nodes":[],"edges":[]}');
    view = await open(f);
    view.board.add("text", { x: 72, y: 80 });
    clearTimeout(view.timer);
    const external = '{"nodes":[],"edges":[],"external":"concurrent"}';
    await app.vault.modify(f, external);
    await view.flush();
    const conflict = view.session.file;
    if (conflict !== f && conflict.path.startsWith(prefix))
      created.push(conflict);
    check(
      conflict !== f &&
        (await app.vault.read(f)) === external &&
        JSON.parse(await app.vault.read(conflict)).nodes.length === 1,
      "Concurrent external change and local board survived in separate files",
    );
    return { ok: true, report };
  } catch (error) {
    return { ok: false, report, error: String(error.stack || error) };
  } finally {
    for (const leaf of leaves) {
      await leaf.view.flush?.();
      leaf.detach();
    }
    if (previous && !leaves.includes(previous))
      await app.workspace.revealLeaf(previous);
    for (const file of created) {
      if (
        file.path.startsWith(prefix) &&
        app.vault.getAbstractFileByPath(file.path) === file
      )
        await app.vault.delete(file);
    }
  }
}
const raw = run(
  "eval",
  "code=(" +
    verify.toString() +
    ")(" +
    JSON.stringify(vaultPath) +
    "," +
    JSON.stringify(sample) +
    ")",
);
const result = JSON.parse(raw.replace(/^=>\s*/, ""));
for (const entry of result.report) console.log("PASS " + entry);
if (!result.ok) throw Error(result.error);
