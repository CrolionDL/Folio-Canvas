"use strict";

// Exercises macOS keys in Obsidian through CDP; only its own temporary file is changed.
const { execFileSync } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const vault = process.argv[2];
if (!vault || !path.isAbsolute(vault) || path.basename(vault) !== "FolioCanvas-TestVault")
  throw Error("Pass the absolute path of the dedicated FolioCanvas-TestVault.");

const cli = process.env.OBSIDIAN_CLI || "/Applications/Obsidian.app/Contents/MacOS/obsidian-cli";
const token = "folioTrusted_" + randomUUID().slice(0, 8);
function run(...args) {
  return execFileSync(cli, ["vault=" + path.basename(vault), ...args], {
    timeout: 8000, killSignal: "SIGKILL", encoding: "utf8",
  }).trim();
}
if (fs.realpathSync(run("vault", "info=path")) !== fs.realpathSync(vault))
  throw Error("Obsidian CLI resolved the wrong vault.");
function evaluate(fn, ...args) {
  const code = "(" + fn + ")(" + args.map(arg => JSON.stringify(arg)).join(",") + ")";
  return JSON.parse(run("eval", "code=" + code).replace(/^=>\s*/, ""));
}
function cdp(method, params) {
  const response = run("dev:cdp", "method=Input." + method, "params=" + JSON.stringify(params));
  if (/^(?:error|failed|unable|debugger is)/i.test(response)) throw Error(response);
}
function key(key, code, windowsVirtualKeyCode, modifiers = 0) {
  const options = { key, code, windowsVirtualKeyCode, modifiers };
  cdp("dispatchKeyEvent", { type: "rawKeyDown", ...options });
  cdp("dispatchKeyEvent", { type: "keyUp", ...options });
}
function click(point) {
  cdp("dispatchMouseEvent", { ...point, type: "mousePressed", button: "left", buttons: 1, clickCount: 1 });
  cdp("dispatchMouseEvent", { ...point, type: "mouseReleased", button: "left", buttons: 0, clickCount: 1 });
}
const check = (condition, message) => { if (!condition) throw Error(message); };

async function prepare(token, vault) {
  if (app.vault.adapter.getBasePath() !== vault) throw Error("Unexpected vault.");
  const previous = app.workspace.activeLeaf;
  const plugin = app.plugins.plugins["folio-canvas"];
  if (!plugin) throw Error("Enable Folio Canvas in the dedicated vault.");
  const nodes = ["first", "second"].map((id, index) => ({
    id, type: "text", x: index * 250, y: index * 135, width: 220, height: 110,
    text: index ? "参照" : "起始", folio: { kind: "text" },
  }));
  const file = await app.vault.create("工程/Folio-Accept-" + token + ".canvas", JSON.stringify({ nodes, edges: [] }));
  const entry = { previous, file, pressed: [], wheels: [], listeners: new AbortController() };
  window[token] = entry;
  await plugin.openBoard(file);
  const leaf = app.workspace.getLeavesOfType("folio-canvas-view").find(item => item.view.session?.file === file);
  if (!leaf?.view.board) throw Error("Could not open the disposable canvas.");
  entry.leaf = leaf;
  const stage = leaf.view.board.stage;
  stage.focus();
  stage.addEventListener("keydown", event => {
    entry.pressed.push([event.key, event.metaKey, event.isTrusted]);
  }, { capture: true, signal: entry.listeners.signal });
  stage.addEventListener("wheel", event => {
    entry.wheels.push({ trusted: event.isTrusted, delta: event.deltaY, mode: event.deltaMode });
  }, { capture: true, passive: true, signal: entry.listeners.signal });
  return { version: plugin.manifest.version };
}

async function state(token, operation, point) {
  const { leaf, file, pressed } = window[token];
  const view = leaf.view;
  const stage = view.board.stage;
  if (operation === "card") {
    const { left, top, width, height } = stage.querySelector('.fc-frame[data-id="first"]').getBoundingClientRect();
    return { x: left + width / 2, y: top + height / 2 };
  }
  if (operation === "blank") {
    const { left, top, width, height } = stage.getBoundingClientRect();
    for (const y of [.07, .92, .18, .75]) for (const x of [.85, .65, .25, .12]) {
      const point = { x: left + width * x, y: top + height * y };
      const hit = document.elementFromPoint(point.x, point.y);
      if (hit === stage || hit === view.board.world) return point;
    }
    throw Error("Could not find a blank canvas point.");
  }
  if (operation === "wheel") {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return { point: view.board.point({ clientX: point.x, clientY: point.y }),
      zoom: view.board.camera.z, events: window[token].wheels };
  }
  if (operation === "disk") {
    await view.flush();
    return { text: JSON.parse(await app.vault.read(file)).nodes.find(node => node.id === "first").text };
  }
  // Markdown bodies edit in Obsidian's live preview (CodeMirror); plain fields use a textarea.
  const live = stage.querySelector(".folio-live-editor .cm-content");
  const input = live || stage.querySelector(".folio-card-editor");
  const prompt = document.querySelector(".prompt input");
  return {
    prompt: prompt?.placeholder,
    promptFocused: !!prompt && document.activeElement === prompt,
    editing: Boolean(input),
    inputFocused: !!input && document.activeElement === input,
    value: live ? app.workspace.activeEditor?.editor?.getValue() : input?.value,
    selected: stage.querySelectorAll(".fc-frame.is-picked").length,
    pressed,
  };
}

async function cleanup(token) {
  const entry = window[token];
  if (!entry) return true;
  delete window[token];
  const { file, leaf, previous, listeners } = entry;
  listeners.abort();
  try {
    await leaf?.view.closeBoard();
  } finally {
    leaf?.detach();
    if (previous) await app.workspace.revealLeaf(previous);
    if (app.vault.getAbstractFileByPath(file.path) === file)
      await app.vault.delete(file);
  }
  return !app.vault.getAbstractFileByPath(file.path);
}

const read = (operation = "") => evaluate(state, token, operation);
const macCommand = 4; // Chrome DevTools Protocol modifiers bit for Meta.
let promptOpen = false;
try {
  const { version } = evaluate(prepare, token, vault);
  click(read("blank"));
  key("p", "KeyP", 80, macCommand);
  const commands = read();
  promptOpen = commands.promptFocused;
  check(commands.promptFocused && /选择命令|command/i.test(commands.prompt), "⌘P 未打开 Obsidian 命令面板");
  key("Escape", "Escape", 27);
  promptOpen = false;

  key("o", "KeyO", 79, macCommand);
  const files = read();
  promptOpen = files.promptFocused;
  check(files.promptFocused && /切换|文件|file|switch/i.test(files.prompt) && files.prompt !== commands.prompt,
    "⌘O 未打开 Obsidian 快速切换");
  key("Escape", "Escape", 27);
  promptOpen = false;

  click(read("blank"));
  key("a", "KeyA", 65, macCommand);
  const all = read();
  check(all.selected === 2 && all.pressed.some(([key, mod, trusted]) => key === "a" && mod && trusted),
    "可信 ⌘A 未选择全部卡片 · " + JSON.stringify(all));
  click(read("blank"));
  click(read("card"));
  key("Enter", "Enter", 13);
  const opened = read();
  check(opened.inputFocused && opened.pressed.some(([key, mod, trusted]) => key === "Enter" && !mod && trusted),
    "可信 Enter 未打开卡片编辑器");
  cdp("insertText", { text: "中文输入" });
  check(read().value === "起始中文输入", "CDP 未将汉字插入当前编辑器");
  key("Enter", "Enter", 13, macCommand);
  check(!read().editing && read("disk").text === "起始中文输入", "可信 ⌘Enter 未退出编辑并保存");
  console.log("PASS B2 Folio Canvas " + version + " · 可信桌面 ⌘P、⌘O、⌘A、Enter、中文插入及 ⌘Enter 写盘。此脚本仅覆盖宿主快捷键与文本插入。");
  const blank = read("blank");
  const point = { x: Math.round(blank.x), y: Math.round(blank.y) };
  const wheelState = () => evaluate(state, token, "wheel", point);
  let previous = wheelState();
  for (const deltaY of [-20, 20, -100, 100]) {
    cdp("dispatchMouseEvent", { ...point, type: "mouseWheel", deltaX: 0, deltaY, modifiers: macCommand });
    const next = wheelState();
    const event = next.events.at(-1);
    check(next.events.length === previous.events.length + 1 && event.trusted && event.mode === 0,
      "客户端未向画布派发可信滚轮事件");
    const ratio = Math.exp(Math.max(-.15, Math.min(.15, -event.delta * .002)));
    check(Math.abs(next.zoom / previous.zoom - ratio) < 1e-6 &&
      Math.hypot(previous.point.x - next.point.x, previous.point.y - next.point.y) < 1e-5,
      "客户端真实派发的滚轮事件未保持倍率或指针锚点");
    previous = next;
  }
  console.log("PASS B3 可信 ⌘ 滚轮保持光标锚点，小步使用 0.002 系数，大步限幅。");
} finally {
  try {
    if (promptOpen) key("Escape", "Escape", 27);
  } finally {
    check(evaluate(cleanup, token), "Could not remove the disposable keyboard fixture.");
  }
}
