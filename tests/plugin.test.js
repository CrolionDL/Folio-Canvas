"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { WorkspaceLeaf } = require("obsidian");
const { default: FolioCanvas } = require("../src/main.ts");
const { CanvasView, TYPE } = require("../src/plugin/canvas-view.ts");
const { FileSession } = require("../src/core/session.ts");

const { installCanvasRouting } = require("../src/plugin/canvas-routing.ts");

async function workspace(t, folders = ["A/"]) {
  const plugin = new FolioCanvas();
  const noop = () => {};
  const original = WorkspaceLeaf.prototype.setViewState;
  const app = { workspace: { on: noop, getLeavesOfType: () => [] }, vault: { on: noop } };
  Object.assign(plugin, {
    app, loadData: async () => ({ folders }), saveData: noop,
    registerEvent: noop, registerView: noop, addSettingTab: noop, addCommand: noop, addRibbonIcon: noop,
  });
  t.after(() => {
    for (const cleanup of plugin.cleanup) cleanup();
    WorkspaceLeaf.prototype.setViewState = original;
  });
  await plugin.onload();
  const leaf = Object.assign(new WorkspaceLeaf(), { view: { app }, changes: [] });
  return { plugin, leaf, app, original };
}

test("folder routing selects the first view without mutating host state or losing focus flags", async t => {
  const { leaf } = await workspace(t);
  for (const active of [true, false, undefined]) {
    const extra = { subpath: "#abc" };
    const request = Object.freeze({ type: "canvas", active, pinned: true, group: "g",
      state: { file: "A/nested/file.canvas", custom: [7] } });
    await leaf.setViewState(request, extra);
    assert.deepEqual(leaf.changes.splice(0), [[{ ...request, type: TYPE }, extra]]);
  }
});

test("nonmatching folders, other apps, non-Canvas views and invalid requests pass through unchanged", async t => {
  const { leaf } = await workspace(t);
  for (const request of [
    { type: "canvas" }, { type: "canvas", state: { file: null } },
    { type: "markdown", state: { file: "A/one.canvas" } },
    ...["AB/one.canvas", "A/a.md", "A/../one.canvas", "a.canvas"].map(file => ({ type: "canvas", state: { file } })),
  ]) {
    await leaf.setViewState(request);
    assert.equal(leaf.changes.shift()[0], request);
  }
  leaf.view.app = {};
  const request = { type: "canvas", state: { file: "A/one.canvas" } };
  await leaf.setViewState(request);
  assert.equal(leaf.changes.shift()[0], request);
});

test("configuration changes take effect before the next open and unload restores the previous method", async t => {
  const { leaf, original, plugin } = await workspace(t, []);
  assert.equal(leaf.setViewState, original);
  const state = { type: "canvas", state: { file: "one.canvas" } };
  plugin.setPreference("folders", ["/"]);
  const routed = leaf.setViewState;
  await leaf.setViewState(state);
  assert.equal(leaf.changes.shift()[0].type, TYPE);
  plugin.setPreference("folders", ["A"]);
  assert.equal(leaf.setViewState, routed);
  await leaf.setViewState(state);
  assert.equal(leaf.changes.shift()[0], state);
  plugin.setPreference("folders", []);
  assert.equal(leaf.setViewState, original);
  plugin.setPreference("folders", ["/"]);
  plugin.cleanup.forEach(cleanup => cleanup());
  assert.equal(leaf.setViewState, original);
});

test("explicit native choice does not exempt later opens of the same path", async t => {
  const { plugin, leaf } = await workspace(t);
  const view = Object.assign(Object.create(CanvasView.prototype), {
    leaf, plugin, file: { path: "A/one.canvas" }, flush: async () => {},
  });
  await view.openNative();
  const [request] = leaf.changes.shift();
  assert.deepEqual(request, { type: "canvas", state: { file: "A/one.canvas" }, active: true });
  await leaf.setViewState(request);
  assert.equal(leaf.changes.shift()[0].type, TYPE);
});

test("unload leaves a later wrapper intact and deactivates the old route", async t => {
  const { plugin, leaf } = await workspace(t);
  const wrapped = leaf.setViewState;
  const later = function(...args) { return wrapped.apply(this, args); };
  WorkspaceLeaf.prototype.setViewState = later;
  plugin.cleanup.forEach(cleanup => cleanup());
  assert.equal(leaf.setViewState, later);
  await leaf.setViewState({ type: "canvas", state: { file: "A/one.canvas" } });
  assert.equal(leaf.changes.shift()[0].type, "canvas");
});

test("a failed Folio open is never retried with the native view", async t => {
  const { app, leaf } = await workspace(t, []);
  const calls = [];
  WorkspaceLeaf.prototype.setViewState = async state => { calls.push(state.type); throw Error("load error"); };
  const stop = installCanvasRouting(app, TYPE, () => ["A"]);
  await assert.rejects(leaf.setViewState({ type: "canvas", state: { file: "A/one.canvas" } }), /load error/);
  assert.deepEqual(calls, [TYPE]);
  stop();
});

test("closing finishes pending edits and awaits the write before destroying the board", async t => {
  globalThis.window = { clearTimeout };
  t.after(() => { delete globalThis.window; });
  const calls = [];
  const file = { path: "test.canvas" };
  const source = '{"nodes":[{"id":"a","type":"text","text":"old","x":0,"y":0,"width":50,"height":50}],"edges":[],"thirdParty":9007199254740993}';
  const vault = {
    async process(target, update) {
      assert.equal(target, file);
      await Promise.resolve();
      assert.equal(update(source), source.replace('"old"', '"new"'));
      calls.push("saved");
    },
  };
  const session = new FileSession(vault, file, source, assert.fail);
  const board = {
    finishEditors() {
      calls.push("finish");
      session.doc.edit(data => { data.nodes[0].text = "new"; });
    },
    viewState: () => null,
    destroy() { calls.push("destroy"); },
  };
  const view = Object.assign(Object.create(CanvasView.prototype), { board, session, file });
  await view.onUnloadFile();
  await view.onClose();
  assert.deepEqual(calls, ["finish", "saved", "destroy"]);
  assert.equal(view.session, null);
  assert.equal(view.board, null);
});

test("native prompt cancels safely and stale confirmation cannot switch a replacement session", t => {
  const { Modal } = require("obsidian");
  const buttons = new Map();
  const original = Object.getOwnPropertyDescriptors(Modal.prototype);
  Object.assign(Modal.prototype, {
    setTitle() {}, open() {}, close() {},
    contentEl: { createEl() {}, createDiv: () => ({
      createEl(tag, {text}) { const button = {}; buttons.set(text, button); return button; },
    }) },
  });
  t.after(() => {
    for (const key of Object.keys(Modal.prototype)) delete Modal.prototype[key];
    Object.defineProperties(Modal.prototype, original);
  });
  const leaf = {};
  let calls = 0;
  const view = leaf.view = Object.assign(Object.create(CanvasView.prototype), {
    leaf, file:{path:"a.canvas"}, openNative:async()=>{ calls++; },
  });
  for (const doc of [{data:{folio:{schemaVersion:1}}}, {data:{nodes:[{folio:{kind:"calendar"}}]}},
    {data:{edges:[{folio:{color:"red"}}]}}, {issue:"readonly", data:null}]) {
    view.session = {doc};
    view.requestNative();
    buttons.get("Cancel").onclick();
    view.requestNative();
    view.session = {doc};
    buttons.get("Continue").onclick();
    assert.equal(calls, 0);
  }
  view.requestNative();
  buttons.get("Continue").onclick();
  assert.equal(calls, 1);
  view.session = {doc:{data:{nodes:[],edges:[]}}};
  view.requestNative();
  assert.equal(calls, 2);
});

async function reopenFixture(t) {
  globalThis.window = {setTimeout, clearTimeout};
  t.after(() => { delete globalThis.window; });
  const {plugin, app, leaf} = await workspace(t, []);
  const file = {path:"last.canvas"};
  const state = {ready:false, attempts:0, reveals:0, existing:null, file};
  Object.assign(app.workspace, {
    iterateRootLeaves(fn) { if (state.ready) fn(leaf); },
    getLeavesOfType() { return state.existing ? [state.existing] : []; },
    revealLeaf(target) { assert.equal(target, state.existing); state.reveals++; },
    getLeaf(mode) {
      assert.equal(mode, "tab");
      state.attempts++;
      if (!state.ready || state.attempts <= state.failures) throw Error("No tab group found.");
      return leaf;
    },
  });
  app.vault.getAbstractFileByPath = path => state.file?.path === path ? state.file : null;
  return {plugin, file, state, leaf, app};
}

test("last tab: wait for a root, coalesce simultaneous opens and use the current path", async t => {
  const {plugin,file,state,leaf} = await reopenFixture(t);
  const opens = Promise.all([plugin.openBoard(file),plugin.openBoard(file)]);
  assert.equal(state.attempts, 0);
  file.path = "renamed.canvas";
  state.ready = true;
  await opens;
  assert.equal(state.attempts, 1);
  assert.deepEqual(leaf.changes, [[{type:TYPE,state:{file:file.path},active:true},undefined]]);
});

test("last tab: reuse a view that appeared during recovery without allocating a tab", async t => {
  const {plugin,file,state} = await reopenFixture(t);
  const opening = plugin.openBoard(file);
  state.existing = {getViewState:()=>({state:{file:file.path}})};
  await opening;
  assert.equal(state.reveals, 1);
  assert.equal(state.attempts, 0);
});

test("last tab: normal opens start immediately and only missing tab groups are retried", async t => {
  const {plugin,file,state,app,leaf} = await reopenFixture(t);
  state.ready = true;
  state.failures = 1;
  const opening = plugin.openBoard(file);
  assert.equal(state.attempts, 1);
  await opening;
  assert.equal(state.attempts, 2);
  assert.equal(leaf.changes.length, 1);
  leaf.setViewState = async () => { throw Error("No tab group found."); };
  await assert.rejects(plugin.openBoard(file), /No tab group/);
  assert.equal(state.attempts, 3);
  app.workspace.getLeaf = () => { throw Error("unrelated"); };
  await assert.rejects(plugin.openBoard(file), /unrelated/);
});

test("last tab: replacement, unload and timeout cannot open a stale file", async t => {
  for (const action of ["replace","timeout","unload"]) {
    const {plugin,file,state,leaf} = await reopenFixture(t);
    const opening = plugin.openBoard(file);
    if (action === "replace") state.file = {...file};
    if (action === "unload") plugin.cleanup.forEach(fn => fn());
    state.ready = action !== "timeout";
    await opening;
    assert.equal(state.attempts, 0);
    assert.deepEqual(leaf.changes, []);
  }
});

test("last tab: a replacement root does not race a pending close save", async t => {
  const {plugin,file,state,leaf} = await reopenFixture(t);
  state.ready = true;
  const gate = Promise.withResolvers();
  const view = Object.assign(Object.create(CanvasView.prototype), {
    file, session:{file}, flush:()=>gate.promise,
  });
  const closing = view.onClose();
  const opening = plugin.openBoard(file);
  assert.equal(state.attempts, 0);
  gate.resolve();
  await Promise.all([closing, opening]);
  assert.equal(leaf.changes.length, 1);
});

test("rename commits the affected draft before relinking and leaves unrelated editors alone",async()=>{
  const file={path:"canvas.canvas",extension:"canvas"};
  const plugin=new FolioCanvas();
  const node={id:"one",type:"text",text:"[[a.png]]"};
  const other={id:"two",type:"text",text:"unchanged"};
  const board={
    items:new Map([
      ["one",{node,ctrl:{isEditing:()=>true,finish:()=>{node.text+=" draft";}}}],
      ["two",{node:other,ctrl:{isEditing:()=>true,finish:assert.fail}}],
    ]),
    commit(fn){fn({nodes:[node,other]});},
  };
  plugin.app={vault:{getFiles:()=>[file]}};
  plugin.views=()=>[{board,session:{file}}];
  await plugin.updateReferences("a.png","b.png",{resolve:()=> "a.png"});
  assert.equal(node.text,"[[b.png]] draft");
  assert.equal(other.text,"unchanged");
});

test("opening a canvas already shown natively takes over that tab instead of adding one (F-11)", async t => {
  const {plugin,file,state,app} = await reopenFixture(t);
  state.ready = true;
  const native = { changes: [], getViewState: () => ({ type: "canvas", state: { file: file.path } }),
    setViewState(...args) { this.changes.push(args); } };
  app.workspace.getLeavesOfType = type => type === "canvas" ? [native] : [];
  app.workspace.revealLeaf = target => { assert.equal(target, native); state.reveals++; };
  await plugin.openBoard(file);
  assert.equal(state.attempts, 0, "a new tab was allocated");
  assert.equal(state.reveals, 1);
  assert.deepEqual(native.changes, [[{type:TYPE,state:{file:file.path},active:true}]]);
});

test("a saved view comes back within a run of Obsidian and not after a restart", async () => {
  const { FileView } = require("obsidian");
  const original = Object.getOwnPropertyDescriptor(FileView.prototype, "setState");
  FileView.prototype.setState = async () => {};
  const get = Object.getOwnPropertyDescriptor(FileView.prototype, "getState");
  FileView.prototype.getState = () => ({ file: "a.canvas" });
  try {
    const opened = [];
    const board = { viewState: () => ({ centerX: 10, centerY: 20, zoom: 2 }), openView: view => opened.push(view) };
    const view = Object.assign(Object.create(CanvasView.prototype), { board });
    const state = view.getState();
    await view.setState(state, {});
    assert.deepEqual(opened, [{ centerX: 10, centerY: 20, zoom: 2 }]);
    await view.setState({ ...state, folioViewport: { ...state.folioViewport, run: state.folioViewport.run - 1 } }, {});
    await view.setState({ folioViewport: { centerX: 1, centerY: 2, zoom: 1 } }, {});
    assert.equal(opened.length, 1);
    board.viewState = () => null;
    assert.equal(view.getState().folioViewport, undefined);
  } finally {
    if (original) Object.defineProperty(FileView.prototype, "setState", original); else delete FileView.prototype.setState;
    if (get) Object.defineProperty(FileView.prototype, "getState", get); else delete FileView.prototype.getState;
  }
});

test("pasting into notes is left to Obsidian until the Excel fix is turned on", async t => {
  const { plugin, app } = await workspace(t);
  const handlers = {};
  app.workspace.on = (name, run) => { handlers[name] = run; };
  plugin.removeCommand = () => {};
  await plugin.onload();
  assert.equal(plugin.settings.sheetPaste, false);
  let read = 0;
  const event = { clipboardData: { getData: () => { read++; return ""; } } };
  handlers["editor-paste"](event, {});
  assert.equal(read, 0);
  plugin.settings.sheetPaste = true;
  handlers["editor-paste"](event, {});
  assert.ok(read > 0);
});
