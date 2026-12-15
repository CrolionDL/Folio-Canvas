"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { CanvasDocument } = require("../src/core/document.ts");
const { emptyCanvas } = require("../src/core/schema.ts");
const { readPreferences } = require("../src/plugin/preferences.ts");
const { default: FolioCanvas } = require("../src/main.ts");
const { Board } = require("../src/board/board.ts");

const card = { id: "a", type: "text", text: "hello", x: 0, y: 0, width: 120, height: 70 };
const raw = '{ "foreign\\u002dkey" : 9007199254740993, "9":1.20e+3, "3":true, "nodes":[' + JSON.stringify(card) + '] }\n';

test("new Folio documents have v1, standard edits and no-ops remain unversioned", () => {
  assert.deepEqual(JSON.parse(emptyCanvas()), { nodes: [], edges: [], folio: { schemaVersion: 1 } });
  const doc = new CanvasDocument(raw);
  assert.equal(doc.edit(() => {}), false);
  doc.edit(d => { d.nodes[0].text = "world"; });
  assert.equal(doc.source, raw.replace("hello", "world"));
  const before = doc.source;
  doc.edit(d => { d.nodes[0].folio = { kind: "note" }; });
  assert.equal(doc.data.folio.schemaVersion, 1);
  assert.ok(doc.source.startsWith(before.split('"nodes"')[0]));
  const versioned = doc.source;
  assert.equal(JSON.parse(doc.fragment(new Set(["a"]))).folio.schemaVersion, 1);
  assert.throws(() => doc.edit(d => { delete d.folio; }));
  doc.history();
  assert.equal(doc.source, before);
  doc.history(true);
  assert.equal(doc.source, versioned);
  assert.equal(new CanvasDocument(versioned).issue, "");
});

test("pure reordering and standard edits preserve unversioned extension tokens", () => {
  const source = JSON.stringify({ nodes: [{ ...card, folio: { kind: "note" } }, { ...card, id: "b" }], folio: { external: true } });
  const doc = new CanvasDocument(source);
  doc.edit(d => { d.nodes.reverse(); d.nodes[1].x++; });
  assert.deepEqual(doc.data.folio, { external: true });
  doc.edit(d => { d.nodes[1].folio.fontSize = 22; });
  assert.deepEqual(doc.data.folio, { external: true, schemaVersion: 1 });
  doc.history(); doc.history();
  assert.equal(doc.source, source);
});

test("old private fields and unsupported card kinds are never silently certified", () => {
  for (const fields of [{ folioGroupExclusions: ["x"] }, { folio: { desc: "old" } }, { folio: { kind: "unknown" } }]) {
    const source = JSON.stringify({ nodes: [{ ...card, ...fields }, { ...card, id: "b" }] });
    const doc = new CanvasDocument(source);
    doc.edit(d => { d.nodes[1].folio = { kind: "table" }; });
    assert.equal(doc.data.folio, undefined);
    assert.deepEqual(doc.data.nodes[0], { ...card, ...fields });
  }
});

test("invalid or future versions block editing, history, fragments and paste", () => {
  for (const schemaVersion of [0, -1, null, false, "1", 1.5, {}, [], 2, 100]) {
    const source = JSON.stringify({ folio: { schemaVersion }, nodes: [card] });
    const doc = new CanvasDocument(source);
    assert.equal(doc.issue.code, typeof schemaVersion === "number" && schemaVersion >= 2 ? "issue.versionNewer" : "issue.versionInvalid");
    assert.throws(() => doc.edit(d => { d.nodes = []; }), { message: doc.issue.code });
    assert.throws(() => doc.fragment(new Set(["a"])), { message: doc.issue.code });
    assert.throws(() => Board.prototype.insertFragment.call(Object.create(Board.prototype), source), { message: doc.issue.code });
    assert.equal(doc.history(), false);
    assert.equal(doc.source, source);
  }
});

test("v1 guards invalid extension shapes before a board can start editing", () => {
  for (const data of [
    { folio: [] }, { folio: null }, { folio: { schemaVersion: 1, lines: [{ id: "line", fromNode: "", toNode: "" }] } },
    ...[null, 42, { kind: "mindmap", mm: { root: {} } }, { kind: "drawing" }, { kind: "drawing", strokes: [null] }, { kind: "column" },
      { kind: "table", cellBg: [[5]] }, { kind: "calendar", days: [] }, { kind: "calendar", notes: [{}] }, { groupExclusions: 1 }, { captionHeight: -5 }]
      .map(folio => ({ folio: { schemaVersion: 1 }, nodes: [{ ...card, folio }] })),
  ]) {
    const doc = new CanvasDocument(JSON.stringify(data));
    assert.ok(doc.issue, JSON.stringify(data));
    assert.throws(() => doc.edit(() => {}));
  }
});

test("background relinking skips unsupported formats even if the disk changes after cachedRead", async () => {
  const file = { extension: "canvas", path: "one.canvas" };
  const source = schemaVersion => JSON.stringify({ nodes: [{ ...card, type: "file", file: "a.png" }], folio: { schemaVersion } });
  for (const cached of [1, 2]) {
    let attempts = 0, writes = 0;
    const plugin = new FolioCanvas();
    plugin.views = () => [];
    plugin.app = { vault: {
      getFiles: () => [file], cachedRead: async () => source(cached),
      process: async (_, patch) => { attempts++; patch(source(2)); writes++; },
    } };
    await plugin.updateReferences("a.png", "b.png", {});
    assert.equal(attempts, cached === 1 ? 1 : 0);
    assert.equal(writes, 0);
  }
});

async function loadSettings(input) {
  const plugin = new FolioCanvas();
  const writes = [];
  const noop = () => {};
  Object.assign(plugin, {
    app: { workspace: { on: noop, getLeavesOfType: () => [] }, vault: { on: noop } },
    loadData: async () => input, saveData: async data => { writes.push(data); },
    registerEvent: noop, registerView: noop, addSettingTab: noop, addCommand: noop, addRibbonIcon: noop,
  });
  await plugin.onload();
  assert.equal(writes.length, 0);
  return { plugin, writes };
}

test("settings v1 keeps explicit text defaults and an empty hidden list without migration flags", async () => {
  const { plugin, writes } = await loadSettings({
    doubleClick: "text", pasteText: "text", hiddenTools: [], toolsInMore: false, textMerged: false, folders: ["A"],
  });
  assert.equal(plugin.settings.doubleClick, "text");
  assert.equal(plugin.settings.pasteText, "text");
  assert.deepEqual(plugin.settings.hiddenTools, []);
  plugin.setPreference("snap", true);
  assert.deepEqual(writes, [{ ...plugin.settings, settingsVersion: 1 }]);
  assert.equal("toolsInMore" in writes[0] || "textMerged" in writes[0], false);
  assert.deepEqual(readPreferences(writes[0]).settings, plugin.settings);
});

test("malformed preferences fall back safely and unknown versions cannot be overwritten", async () => {
  const { settings } = readPreferences({ gridSize: 0, folders: [""], shortcuts: { undo: 9 }, hiddenTools: false, blankDrag: "invalid" });
  assert.deepEqual(settings, readPreferences(null).settings);
  settings.folders.push("one");
  assert.deepEqual(readPreferences(null).settings.folders, []);
  for (const input of [{ settingsVersion: 2, folders: ["/"] }, { settingsVersion: "1" }, [], 1]) {
    const { plugin, writes } = await loadSettings(input);
    assert.deepEqual(plugin.settings.folders, []);
    plugin.setPreference("snap", true);
    assert.equal(writes.length, 0);
  }
});

test("a v1 document never rewrites through unsupported or duplicate version values", () => {
  const doc = new CanvasDocument(emptyCanvas());
  for (const version of [null, 2, "1"]) {
    assert.throws(() => doc.edit(d => { d.folio.schemaVersion = version; }));
    assert.equal(doc.source, emptyCanvas());
    assert.equal(doc.undoStack.length, 0);
  }
  const duplicate = new CanvasDocument('{"folio":{"schemaVersion":2,"schemaVersion":1}}');
  assert.equal(duplicate.issue.code, "issue.duplicate");
  assert.deepEqual(duplicate.issue.params, { key: "schemaVersion" });
});

test("adding free lines and edge extensions marks only the private edit", () => {
  const edge = { id: "e", fromNode: "a", toNode: "b" };
  const doc = new CanvasDocument(JSON.stringify({ nodes: [card, { ...card, id: "b" }], edges: [edge] }));
  doc.edit(d => { d.edges[0].label = "edge"; });
  assert.equal(doc.data.folio, undefined);
  doc.edit(d => { d.edges[0].folio = { dash: true }; });
  assert.equal(doc.data.folio.schemaVersion, 1);
  doc.history();
  assert.equal(doc.data.folio, undefined);
  doc.edit(d => { d.folio = { lines: [{ id: "free", fromNode: "a", toNode: "", folio: { to: { x: 2, y: 3 } } }] }; });
  assert.equal(doc.data.folio.schemaVersion, 1);
  assert.equal(new CanvasDocument(doc.source).issue, "");
});

test("card defaults keep only known appearance values and cannot inject node content", () => {
  const input = { cardDefaults: {
    note: { kind: "table", text: "bad", color: "#112233", border: "dashed", radius: 0, fontSize: 900, palette: "folio-v1" },
    unknown: { shadow: "soft" }, image: { borderWidth: -1 }, drawing: { ink: "#334455" },
  } };
  const { settings } = readPreferences(input);
  assert.deepEqual(settings.cardDefaults, {
    note: { color: "#112233", border: "dashed", radius: 0, palette: "folio-v1" }, drawing: { ink: "#334455" },
  });
  assert.deepEqual(readPreferences({ fontSize: 20 }).settings.cardDefaults, {});
  assert.deepEqual(readPreferences(settings).settings, settings);
});

test("new card defaults distinguish file types and preserve structured fields", () => {
  const { styleNewCard, defaultGroups } = require("../src/cards/defaults.ts");
  const { newSwatchFields } = require("../src/cards/appearance.ts");
  const defaults = Object.fromEntries(defaultGroups.flat().map((kind, i) => [kind, { radius: i }]));
  for (const [file, kind] of [["a.md", "file"], ["a.JPG", "image"], ["a.pdf", "attachment"]]) {
    const node = styleNewCard({ type: "file", file, folio: { showName: false } }, defaults);
    assert.deepEqual(node.folio, { showName: false, ...defaults[kind] });
  }
  const swatch = styleNewCard(newSwatchFields(), { swatch: { swatch: "#123456" } });
  assert.equal(swatch.folio.color, "#123456");
  assert.match(swatch.text, /#123456/);
  for (const kind of defaultGroups.flat()) {
    const node = styleNewCard({ folio: { kind, extra: 123 } }, defaults);
    assert.deepEqual(node.folio, { kind, extra: 123, ...defaults[kind] });
  }
});

test("structural defaults generate fresh cards and leave imported grids intact", () => {
  const { cardFields } = require("../src/board/creation.ts");
  const { readTable, tableFromGrid } = require("../src/cards/table/model.ts");
  const prefs = readPreferences({cardDefaults:{
    table:{initial:{rows:5,columns:3,alignment:"center",header:"#aaccee",body:"#ffffff",columnWidth:140}},
    kanban:{initial:{lanes:["Review","Done"],columnWidth:200}},
    calendar:{initial:{mode:"week",locked:true,collectTasks:false,showDone:false}},
    mindmap:{initial:{theme:"vivid",layout:"down",size:"large",branches:4,align:true}},
  }}).settings;
  const make = seed => cardFields({prefs},seed);
  const table = make("table");
  const data = readTable(table);
  assert.deepEqual([data.grid.length,data.grid[0].length,table.width],[5,3,432]);
  assert.deepEqual(data.align,["center","center","center"]);
  assert.deepEqual([data.background[0][2],data.background[4][1]],["#aaccee","#ffffff"]);
  const grid = [["A","B"],["x","y"]];
  assert.deepEqual(readTable(make(tableFromGrid(grid))).grid,grid);
  assert.equal(make("kanban").text,"## Review\n\n## Done");
  assert.equal(make("kanban").folio.laneWidth,200);
  const calendar = make("calendar").folio;
  assert.deepEqual([calendar.mode,calendar.locked,calendar.collectTasks,calendar.showDone,calendar.notes],["week",true,false,false,undefined]);
  const mm = make("mindmap").folio.mm;
  assert.deepEqual([mm.theme,mm.layout,mm.size,mm.align,mm.root.children.length],["vivid","down","large",true,4]);
  assert.notEqual(mm.root.children[0].id,make("mindmap").folio.mm.root.children[0].id);
});

test("reference defaults respect file types and reject malformed structure options", () => {
  const { cardFields } = require("../src/board/creation.ts");
  const prefs = readPreferences({cardDefaults:{
    table:{initial:{rows:0,columns:1000,header:"red"}},kanban:{initial:{lanes:["a\n- [x] fake"]}},
    image:{initial:{showName:true,width:200,lockRatio:false}},
    file:{initial:{noteView:"body",newTab:true,height:280}},
    attachment:{initial:{attachmentViews:{pdf:false,audio:true}}},
    link:{initial:{showTitle:false,showDomain:false,address:"none"}},
  }}).settings;
  assert.equal(prefs.cardDefaults.table,undefined);
  assert.equal(prefs.cardDefaults.kanban,undefined);
  const file = path => cardFields({prefs},{type:"file",file:path,width:400,height:300});
  const image = file("preview.PNG");
  assert.deepEqual([image.width,image.height,image.folio.showName,image.folio.lockRatio],[200,150,true,false]);
  assert.deepEqual(file("test.md").folio,{noteView:"body",newTab:true});
  assert.equal(file("x.PDF").folio.fileOnly,true);
  assert.equal(file("audio.mp3").folio,undefined);
  assert.equal(cardFields({prefs},{type:"link",url:"https://example.org"}).folio.address,"full");
});
