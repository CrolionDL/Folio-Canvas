"use strict";

const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const vaultPath = process.argv[2];
const trustedKeysOnly = process.argv.includes("--trusted-keys-only");
const trustedKeys = trustedKeysOnly || process.argv.includes("--trusted-keys");
if (!vaultPath || !path.isAbsolute(vaultPath) || path.basename(vaultPath) !== "FolioCanvas-TestVault")
  throw Error("Pass the absolute path of the dedicated FolioCanvas-TestVault.");

const cli = process.env.OBSIDIAN_CLI ||
  "/Applications/Obsidian.app/Contents/MacOS/obsidian-cli";
function runWithTimeout(timeout, ...args) {
  return execFileSync(cli, ["vault=" + path.basename(vaultPath), ...args], {
    encoding: "utf8", timeout, killSignal: "SIGKILL", maxBuffer: 1024 * 1024,
  }).trim();
}
const run = (...args) => runWithTimeout(60000, ...args);
if (fs.realpathSync(run("vault", "info=path")) !== fs.realpathSync(vaultPath))
  throw Error("Obsidian CLI resolved the wrong vault.");
function evaluate(fn, ...args) {
  const code = "(" + fn + ")(" + args.map(arg => JSON.stringify(arg)).join(",") + ")";
  // Keep the long CLI request ASCII-only when Obsidian reads IPC in chunks.
  const ascii = code.replace(/[^\x00-\x7f]/g, ch => "\\u" + ch.charCodeAt(0).toString(16).padStart(4, "0"));
  // The whole scenario set runs in one eval, which takes longer than a single CLI call.
  return JSON.parse(runWithTimeout(300000, "eval", "code=" + ascii).replace(/^=>\s*/, ""));
}

async function exercise(expectedPath, canonicalMixed, only) {
  if (app.vault.adapter.getBasePath() !== expectedPath) throw Error("Unexpected vault.");
  const plugin = app.plugins.plugins["folio-canvas"];
  if (!plugin) throw Error("Enable Folio Canvas in the dedicated vault.");
  const previous = app.workspace.activeLeaf;
  const prefix = "工程/Folio-Accept-" + crypto.randomUUID().slice(0, 8);
  const results = [];
  const files = [];
  const leaves = new Set();
  const blank = '{"nodes":[],"edges":[]}';
  const fixtures = {
    text: "工程/基准/旧文本与色票.canvas",
    directory: "工程/基准/目录.canvas",
    mixed: "工程/基准/混合画布.canvas",
  };
  let view;
  const expect = (value, message) => { if (!value) throw Error(message); };
  const equal = (received, expected, message) =>
    expect(JSON.stringify(received) === JSON.stringify(expected),
      message + " · 实际 " + JSON.stringify(received) + " · 预期 " + JSON.stringify(expected));
  const wait = (ms = 35) => new Promise(resolve => setTimeout(resolve, ms));
  async function until(test, message) {
    for (let n = 0; n < 40; n++) {
      const found = test();
      if (found) return found;
      await wait();
    }
    throw Error(message);
  }
  async function scenario(id, detail, fn) {
    if (only && !only.includes(id)) return;
    try {
      const observation = await fn();
      results.push({ id, status: observation?.status || "PASS", detail: observation?.detail || detail });
    } catch (error) {
      results.push({ id, status: "FAIL", detail: detail + " · " + error.message });
    }
  }
  async function source(name) {
    const file = app.vault.getAbstractFileByPath(fixtures[name]);
    expect(file, "找不到样本 " + fixtures[name]);
    return app.vault.read(file);
  }
  async function add(name, raw = blank) {
    const file = await app.vault.create(prefix + "-" + name + ".canvas", raw);
    files.push(file);
    return file;
  }
  async function open(file) {
    await plugin.openBoard(file);
    const leaf = await until(() => app.workspace.getLeavesOfType("folio-canvas-view")
      .find(item => item.view.session?.file === file), "未打开 Folio 标签");
    leaves.add(leaf);
    view = leaf.view;
    if (view.board) await until(() => view.board.stage.clientWidth > 100 && view.board.stage.clientHeight > 100,
      "画布未取得可验证的桌面布局");
    return view;
  }
  async function close() {
    await view.closeBoard();
    view.leaf.detach();
    leaves.delete(view.leaf);
  }
  function query(selector, root = view.contentEl) {
    const element = root.querySelector(selector);
    expect(element, "找不到 " + selector);
    return element;
  }
  /**
   * The open card editor: the plain textarea, or Obsidian's live-preview editor wrapped in the same
   * textarea-like calls (value, selection, setRangeText, events) so a scenario drives either.
   */
  function editorIn(root) {
    const area = root.querySelector(".folio-card-editor");
    if (area) return area;
    const content = root.querySelector(".folio-live-editor .cm-content");
    expect(content, "找不到卡片编辑器");
    // A focused live editor becomes the workspace's active editor.
    const cm = app.workspace.activeEditor?.editor?.cm;
    expect(cm?.contentDOM === content, "实时预览编辑器不是当前活动编辑器");
    const shell = content.closest(".folio-live-editor");
    const clamp = offset => Math.max(0, Math.min(Number(offset) || 0, cm.state.doc.length));
    return {
      live: true,
      get value() { return cm.state.doc.toString(); },
      set value(next) { cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: String(next) } }); },
      get selectionStart() { return cm.state.selection.main.from; },
      get selectionEnd() { return cm.state.selection.main.to; },
      get isConnected() { return shell.isConnected; },
      setSelectionRange(start, end = start) { cm.dispatch({ selection: { anchor: clamp(start), head: clamp(end) } }); },
      setRangeText(text, start = this.selectionStart, end = this.selectionEnd, mode = "preserve") {
        const from = clamp(start), to = clamp(end), insert = String(text);
        const selection = mode === "select" ? { anchor: from, head: from + insert.length }
          : mode === "end" ? { anchor: from + insert.length } : mode === "start" ? { anchor: from } : undefined;
        cm.dispatch({ changes: { from, to, insert }, ...(selection ? { selection } : {}) });
      },
      focus() { cm.focus(); },
      addEventListener(type, listener, options) {
        shell.addEventListener(type, listener, { ...(typeof options === "object" ? options : {}), capture: true });
      },
      dispatchEvent(event) { return content.dispatchEvent(event); },
    };
  }
  function button(label, selector = ".fc-tools button, .fc-view-tools button", root = view.contentEl) {
    const element = Array.from(root.querySelectorAll(selector)).find(element =>
      element.getAttribute("aria-label") === label || element.textContent.trim() === label);
    expect(element, "找不到按钮 " + label);
    element.click();
  }
  function point(element, fx = .5, fy = .5) {
    const box = element.getBoundingClientRect();
    return { x: box.left + fx * box.width, y: box.top + fy * box.height };
  }
  function pointer(type, at, options = {}) {
    const target = document.elementFromPoint(at.x, at.y);
    expect(target, "指针落点超出 Obsidian 窗口");
    target.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse",
      button: 0, buttons: type === "pointerup" ? 0 : 1, clientX: at.x, clientY: at.y, ...options,
    }));
    return target;
  }
  function clickAt(at, options) {
    const target = pointer("pointerdown", at, options);
    pointer("pointerup", at, options);
    return target;
  }
  function drag(start, end, options) {
    pointer("pointerdown", start, options);
    pointer("pointermove", end, options);
    pointer("pointerup", end, options);
  }
  function key(name, options = {}, target = document.activeElement) {
    // In Chromium a key the input method takes while composing arrives as "Process" with keyCode 229.
    if (options.isComposing) name = "Process";
    const event = new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...options });
    if (options.isComposing) Object.defineProperty(event, "keyCode", { value: 229 });
    target.dispatchEvent(event);
    (target.isConnected ? target : document.activeElement).dispatchEvent(
      new KeyboardEvent("keyup", { key: name, bubbles: true, cancelable: true, ...options }));
    return event.defaultPrevented;
  }
  function input(element, value) {
    element.value = value;
    element.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText" }));
  }
  function dbl(element) {
    element.dispatchEvent(new MouseEvent("dblclick", { button: 0, bubbles: true, cancelable: true }));
  }
  function wheel(deltaY, options = {}, target = stage()) {
    const at = point(target);
    target.dispatchEvent(new WheelEvent("wheel", {
      bubbles: true, cancelable: true, clientX: at.x, clientY: at.y, deltaY, ...options,
    }));
  }
  function clipboard(type, plain, target = document.activeElement) {
    const data = new DataTransfer();
    if (plain !== undefined) data.setData("text/plain", plain);
    const event = new ClipboardEvent(type, { bubbles: true, cancelable: true, clipboardData: data });
    target.dispatchEvent(event);
    return { handled: event.defaultPrevented, data };
  }
  function stage() { return query(".fc-stage"); }
  function frame(id) { return query('.fc-frame[data-id="' + CSS.escape(id) + '"]'); }
  function nodes() { return view.board.nodes; }
  function select(id) {
    const hit = clickAt(point(frame(id)));
    equal(hit.closest(".fc-frame")?.dataset.id, id, "落点没有命中当前卡片");
    // A card inside groups is reached one press per level, from the outermost group.
    for (let level = 0; level < 4 && !frame(id).classList.contains("is-picked"); level++) clickAt(point(frame(id)));
    expect(frame(id).classList.contains("is-picked"), "卡片未选中");
  }
  function blankPoint() {
    for (const fy of [.04, .11, .45, .75, .94]) {
      for (const fx of [.97, .89, .65, .40, .22, .03]) {
        const at = point(stage(), fx, fy);
        const element = document.elementFromPoint(at.x, at.y);
        if (element === stage() || element?.classList.contains("fc-world")) return at;
      }
    }
    throw Error("找不到空白画布局部");
  }
  function textNode(id, x, y, text) {
    return { id, x, y, width: 132, height: 80, type: "text", text, folio: { kind: "text" } };
  }
  function group(id, x, y, width, height, label, column = false) {
    return { id, x, y, width, height, type: "group", label, ...(column ? { folio: { kind: "column" } } : {}) };
  }
  function rect(id) {
    const { x, y, width, height } = nodes().find(n => n.id === id);
    return [x, y, width, height];
  }
  async function saved(file) {
    await view.flush();
    return app.vault.read(file);
  }
  async function openEditedText(name) {
    // Seed a Folio swatch only in this disposable working copy. A1 uses untouched inputs.
    const sample = await source("text");
    const swatch = JSON.parse(sample).nodes.find(n => n.text?.includes("#815476"));
    expect(swatch && !swatch.folio, "缺少可用于色票测试的普通文本卡");
    const raw = sample.replace(JSON.stringify(swatch.id), id => id + ',"folio":{"kind":"swatch","color":"#815476"}');
    const node = JSON.parse(raw).nodes.find(n => n.text === "测试：文本");
    expect(node, "旧文本样本缺少测试文字");
    const file = await add(name, raw);
    await open(file);
    select(node.id);
    dbl(query(".folio-card-body", frame(node.id)));
    const editor = editorIn(frame(node.id));
    input(editor, "测试：文本【验收】");
    key("Enter", { metaKey: true }, editor);
    return { file, raw, node };
  }

  try {
    await scenario("A1", "打开、平移、缩放、选卡、关闭后三份源样本逐字节保持", async () => {
      for (const name of Object.keys(fixtures)) {
        const raw = await source(name);
        const file = await add("browse-" + name, raw);
        await open(file);
        button("适应");
        const camera = { ...view.board.camera };
        wheel(2, { metaKey: true });
        wheel(3, { deltaX: 6 });
        expect(view.board.camera.z !== camera.z && view.board.camera.x !== camera.x, "缩放或平移未实际发生");
        select(nodes().find(item => item.type !== "group").id);
        await close();
        equal(await app.vault.read(file), raw, "只浏览时改写了 " + name);
      }
    });

    await scenario("A2", "旧文本由桌面编辑器提交，重新打开后仅改写目标文字字面值", async () => {
      const { file, raw, node } = await openEditedText("edited");
      await close();
      const expected = raw.replace('"测试：文本"', '"测试：文本【验收】"');
      expect(expected !== raw, "原始字面值未找到");
      equal(await app.vault.read(file), expected, "桌面修改未限定为目标文字");
      await open(file);
      expect(frame(node.id).textContent.includes("测试：文本【验收】"), "重开未显示修改");
      const swatch = nodes().find(n => n.folio?.kind === "swatch");
      expect(swatch?.folio.color === "#815476" && frame(swatch.id).textContent.includes("#815476"), "重开未保留原色票");
      equal(view.contentEl.querySelectorAll(".fc-frame").length, 4, "缺少其他旧卡");
      await close();
    });

    await scenario("A3", "原生 Canvas 读出编辑后的旧文本，回 Folio 后能打开目录文件卡指向的原有 .base", async () => {
      const { file, node } = await openEditedText("native-edited");
      const native = view.leaf;
      // Ask the host to render this temporary view's menu in the DOM.
      // OS-native menu tracking blocks renderer input in unattended tests.
      const populate = view.onPaneMenu;
      view.onPaneMenu = function(menu, source) {
        populate.call(this, menu, source);
        menu.setUseNativeMenu(false);
      };
      async function requestNative() {
        button("分屏与更多选项", ".view-action.fc-split-action", view.containerEl);
        const item = await until(() => Array.from(document.querySelectorAll(".menu-item"))
          .find(el => el.textContent.trim() === "用原生画布打开"), "缺少原生画布菜单项");
        item.click();
        await until(() => document.querySelector(".fc-native-confirm"), "没有切换提示");
      }
      await requestNative();
      button("取消", ".fc-native-confirm button", document);
      await wait(250);
      expect(native.view === view, "取消后视图改变");
      await requestNative();
      button("继续打开", ".fc-native-confirm button", document);
      await until(() => native.view.getViewType() === "canvas" && native.view.file === file, "原生视图未打开同一文件");
      const data = await until(() => native.view.canvas?.getData?.().nodes?.length && native.view.canvas.getData(), "原生画布未加载节点");
      equal(data.nodes.find(n => n.id === node.id)?.text, "测试：文本【验收】", "原生画布未读到编辑");
      await open(file);
      expect(view.contentEl.textContent.includes("#815476"), "回到 Folio 后未显示原色票");
      await close();
      const raw = await source("directory");
      const folder = await add("base", raw);
      await open(folder);
      const target = JSON.parse(raw).nodes[0].file;
      const first = new Set();
      app.workspace.iterateAllLeaves(leaf => { first.add(leaf); });
      query(".folio-file-open").click();
      await until(() => app.workspace.getActiveFile()?.path === target, "未定位库内 .base 文件");
      const opened = app.workspace.activeLeaf;
      if (opened !== previous && !first.has(opened)) opened.detach();
      if (leaves.has(view.leaf) && view.leaf.view === view) await close();
      if (leaves.delete(native)) native.detach();
      if (previous) await app.workspace.revealLeaf(previous);
      // Let the host finish tearing down the modal, native canvas and base
      // before sending Enter to a new editor in another tab.
      await wait(500);
    });

    await scenario("A4", "通过桌面指针拖动未知卡，只改该卡的横坐标字面值，大整数及陌生字段原样保留", async () => {
      const raw = canonicalMixed;
      const file = await add("move", raw);
      await open(file);
      equal(view.contentEl.querySelectorAll(".fc-frame").length, 6, "混合画布未渲染六张卡");
      equal(view.contentEl.querySelectorAll(".fc-hit").length, 2, "原生连线与自由线未渲染");
      const initial = nodes().find(n => n.folio?.kind === "future-widget");
      const start = point(frame(initial.id));
      const zoom = view.board.camera.z;
      drag(start, { x: start.x + 20, y: start.y });
      const changed = nodes().find(n => n.id === initial.id);
      const x = initial.x + Math.round(20 / zoom);
      equal([changed.x, changed.y], [x, initial.y], "卡片未按指针位移");
      const rawCoordinates = new RegExp('"x"\\s*:\\s*' + initial.x + '\\s*,\\s*"y"\\s*:\\s*' + initial.y);
      const expected = raw.replace(rawCoordinates, old => old.replace(String(initial.x), String(x)));
      expect(expected !== raw, "未找到待替换坐标");
      equal(await saved(file), expected, "拖动额外改写了混合画布");
      expect(expected.includes("900719925474099312345") && expected.includes("foreign-plugin") && expected.includes('"lines"'),
        "样本未覆盖陌生数值及扩展字段");
      await close();
    });

    await scenario("A5", "重复节点 ID 和缺失端点均显示具体只读原因，关闭后原文字节保持", async () => {
      for (const [kind, id, edges, reason] of [
        ["duplicate", "a", [], "重复 ID"],
        ["dangling", "b", [{ id: "e", fromNode: "a", toNode: "missing" }], "连线端点不存在：e"],
      ]) {
        const raw = JSON.stringify({ nodes: [
          textNode("a", 0, 0, "甲"), textNode(id, 160, 0, "乙"),
        ], edges });
        const file = await add(kind, raw);
        await open(file);
        const readOnly = query(".fc-readonly");
        equal(query("h3", readOnly).textContent, "画布以只读方式打开", "只读标题错误");
        expect(query("p", readOnly).textContent.includes(reason), "只读原因错误");
        equal(query("pre", readOnly).textContent, raw, "只读窗口未保留原文");
        expect(!view.contentEl.querySelector(".fc-stage"), "坏文件打开了编辑画布");
        await close();
        equal(await app.vault.read(file), raw, "坏文件被改写");
      }
    });

    await scenario("B1", "重复打开 Folio 回同一个标签，原生视图可并存", async () => {
      const file = await add("tabs");
      await open(file);
      const first = view.leaf;
      if (previous && previous !== first) await app.workspace.revealLeaf(previous);
      await open(file);
      equal(view.leaf.id, first.id, "首次重复打开没有复用");
      await open(file);
      equal(view.leaf.id, first.id, "第二次重复打开没有复用");
      const native = app.workspace.getLeaf("tab");
      leaves.add(native);
      await native.openFile(file);
      equal(native.view.getViewType(), "canvas", "普通文件入口没有打开原生画布");
      await open(file);
      equal(view.leaf.id, first.id, "原生视图并存后没有复用 Folio 标签");
      native.detach();
      leaves.delete(native);
      await close();
    });

    await scenario("B2", "单击选整卡、选卡拖动、⌘A 全选、Enter 进入编辑、模拟中文提交", async () => {
      const file = await add("keys", JSON.stringify({ nodes: [
        textNode("first", 0, 0, "甲"), textNode("second", 240, 150, "乙"),
      ], edges: [] }));
      await open(file);
      select("first");
      expect(!frame("first").querySelector(".folio-card-editor, .folio-live-editor"), "单击直接进入编辑");
      const start = point(frame("first"));
      drag(start, { x: start.x + 16, y: start.y + 10 });
      expect(rect("first")[0] > 0, "卡片不能拖动");
      clickAt(blankPoint());
      key("a", { metaKey: true });
      equal(view.contentEl.querySelectorAll(".fc-frame.is-picked").length, 2, "⌘A 未选两卡");
      clickAt(blankPoint());
      select("first");
      key("Enter");
      const editor = editorIn(frame("first"));
      input(editor, "中文输入");
      key("Enter", { metaKey: true, isComposing: true }, editor);
      expect(editor.isConnected, "模拟组合键错误提交");
      let shortcutReachedEditor = false;
      editor.addEventListener("keydown", () => { shortcutReachedEditor = true; }, { once: true });
      key("Enter", { metaKey: true }, editor);
      const shortcutSubmitted = !editor.isConnected;
      if (!shortcutSubmitted) clickAt(blankPoint());
      equal(JSON.parse(await saved(file)).nodes.find(n => n.id === "first").text, "中文输入", "提交的中文文字错误");
      await close();
      const shortcut = shortcutSubmitted ? "合成 ⌘Enter 提交成功" :
        shortcutReachedEditor ? "合成 ⌘Enter 到达编辑器后未提交，失焦提交成功" :
          "合成 ⌘Enter 在到达编辑器前被宿主拦截，失焦提交成功";
      return { status: "PARTIAL", detail: "选卡、拖动、全选、Enter 编辑及模拟组合态过滤通过。" +
        shortcut + "。宿主全局快捷键另用可信键盘流程核对，系统输入法候选需通过原生键入另验" };
    });

    await scenario("B3", "首开获得有效布局、内容全见、模拟大步滚轮的锚点和限幅", async () => {
      const file = await add("viewport", await source("mixed"));
      await open(file);
      if (previous) {
        await app.workspace.revealLeaf(previous);
        await app.workspace.revealLeaf(view.leaf);
      }
      button("适应");
      const before = view.board.viewport();
      expect(nodes().every(n => n.x >= before.x && n.y >= before.y && n.x + n.width <= before.x + before.width &&
        n.y + n.height <= before.y + before.height), "适应后有卡片被裁切");
      const at = point(frame("table"), .1, .5);
      const center = { x: Math.trunc(at.x), y: Math.trunc(at.y) };
      const anchor = view.board.point({ clientX: center.x, clientY: center.y });
      // MouseEvent client coordinates are integers in this renderer. Measure at the delivered anchor.
      const ratios = [];
      for (const [mode, delta, exponent] of [[0, 100, .15], [1, 3, .15], [2, 1, .15], [0, .36, .0036]]) {
        for (const sign of [-1, 1]) {
          const previousZoom = view.board.camera.z;
          wheel(sign * delta, { deltaMode: mode, ctrlKey: true, clientX: center.x, clientY: center.y });
          const ratio = view.board.camera.z / previousZoom;
          expect(Math.abs(ratio - Math.exp(-sign * exponent)) < .00001, "缩放增量错误，deltaMode=" + mode);
          const after = view.board.point({ clientX: center.x, clientY: center.y });
          expect(Math.hypot(anchor.x - after.x, anchor.y - after.y) < .00001, "缩放时指针下锚点漂移");
          ratios.push(Number(ratio.toFixed(5)));
        }
      }
      await close();
      return { status: "PARTIAL", detail: "首开/切回与适应通过；像素、行、页和亚像素滚轮模拟事件均保持锚点，正反倍率 " +
        JSON.stringify(ratios) + "。Windows 鼠标与物理触控板仍待验" };
    });

    await scenario("C6", "群组和列标题经 Enter 改名保存，并测量标题行和输入框的实际布局", async () => {
      const file = await add("titles", JSON.stringify({ nodes: [
        group("g", 0, 0, 220, 135, "普通群组"), group("c", 300, 30, 220, 160, "我的列", true),
        textNode("a", 0, 265, "参照正文"),
      ], edges: [] }));
      await open(file);
      const title = id => query(".folio-group-title", frame(id));
      const normalRatio = Number.parseFloat(getComputedStyle(title("g")).fontSize) /
        Number.parseFloat(getComputedStyle(query(".folio-card-body", frame("a"))).fontSize);
      for (let i = 0; i < 25 && view.board.camera.z > .29; i++) wheel(160, { metaKey: true });
      const lowScreenSize = Number.parseFloat(getComputedStyle(title("g")).fontSize) * view.board.camera.z;
      button("适应");
      const measurements = [];
      for (const id of ["g", "c"]) {
        select(id);
        const normal = getComputedStyle(title(id));
        const initialFont = Number.parseFloat(normal.fontSize);
        const initialWeight = normal.fontWeight;
        const titleHeight = title(id).offsetHeight;
        const position = rect(id);
        key("Enter");
        const field = query(".folio-card-editor", title(id));
        const style = getComputedStyle(field);
        const hit = [.08, .5, .92].map(fraction => {
          const at = point(title(id), .5, fraction);
          return document.elementFromPoint(at.x, at.y) === field;
        });
        measurements.push({ id, font: [initialFont, Number.parseFloat(style.fontSize)], weight: [initialWeight, style.fontWeight],
          interval: [titleHeight, field.offsetHeight], hit });
        input(field, id === "g" ? "修改后的群组" : "修改后的列");
        key("Enter", {}, field);
        equal(rect(id), position, "编辑标题改动了卡片位置");
      }
      const got = JSON.parse(await saved(file)).nodes.map(n => n.label ?? "");
      equal(got, ["修改后的群组", "修改后的列", ""], "标题改名未写盘");
      await close();
      const continuous = measurements.every(m => m.font[0] === m.font[1] && m.weight[0] === m.weight[1]);
      const fullColumn = measurements[1].hit.every(Boolean);
      const ratioMatches = Math.abs(normalRatio - 1.15) <= .05;
      const readable = lowScreenSize >= 13.5;
      return { status: continuous && fullColumn && ratioMatches && readable ? "PASS" : "PARTIAL",
        detail: "标题改名和位置稳定。默认群组标题/正文 " + normalRatio.toFixed(2) +
        "，27% 左右缩放时群组标题 " + lowScreenSize.toFixed(1) + " 屏幕像素。" +
        "字号、字重、容器及输入框像素、上中下命中 " + JSON.stringify(measurements) };
    });

    await scenario("D4", "混合画布中线段可命中，桌面拖动仅改接表格端到文件卡，重开保持", async () => {
      const raw = canonicalMixed;
      const file = await add("edge", raw);
      await open(file);
      const line = query(".fc-hit");
      const at = line.getPointAtLength(line.getTotalLength() / 2);
      const middle = new DOMPoint(at.x, at.y).matrixTransform(line.getScreenCTM());
      expect(clickAt(middle).classList.contains("fc-hit"), "组内线段被覆盖");
      const ports = view.contentEl.querySelectorAll(".fc-port");
      expect(ports.length >= 2, "连线未显示端点手柄");
      const port = point(ports[1]);
      const cap = [{ x: port.x - 3, y: port.y }, { x: port.x + 3, y: port.y }, port]
        .find(p => document.elementFromPoint(p.x, p.y) === ports[1]);
      expect(cap, "表格端口被遮挡");
      drag(cap, point(frame("file")));
      const parsed = JSON.parse(raw);
      const updated = JSON.parse(await saved(file));
      equal(updated.edges.map(e => [e.id, e.fromNode, e.toNode]), [["edge-a", "note", "file"]], "改接结果错误");
      equal(updated.nodes, parsed.nodes, "改接改变了群组或卡片");
      await close();
      await open(file);
      equal(view.board.data.edges[0].toNode, "file", "重开未保留改接");
      await close();
    });

    function cell(row, col, root = view.contentEl) {
      return query('.fc-table-cell[data-row="' + row + '"][data-col="' + col + '"]', root);
    }
    function table() { return query(".fc-table-card"); }
    function range() {
      return Array.from(view.contentEl.querySelectorAll(".fc-table-cell.is-selected"), el => el.dataset.row + "," + el.dataset.col);
    }
    function grid() {
      return [...table().querySelectorAll("tr")].map(row => [...row.querySelectorAll(".fc-table-cell")]
        .map(item => item.textContent.trim()));
    }
    function menu(label) {
      // The table's options open from its context menu, or Shift+F10 on the table.
      query(".fc-table-card").dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "F10", shiftKey: true }));
      const insert = { "插入行": "rows", "插入列": "columns" }[label];
      if (insert) query('.fc-table-menu [data-insert="' + insert + '"] .fc-table-menu-insert-run', document).click();
      else if (label) button(label, ".fc-table-menu button", document);
    }
    function choose(row, col, mods) { return clickAt(point(cell(row, col)), mods); }
    function paste(value, target = document.activeElement) { return clipboard("paste", value, target).handled; }
    const sampleGrid = "项目\t状态\n甲\t完成\n乙\t待办";
    async function tableBoard(name, value = sampleGrid) {
      const file = await add(name);
      await open(file);
      clickAt(blankPoint());
      expect(paste(value), "多格内容未通过正常剪贴板事件进入画布");
      button("适应");
      return file;
    }

    await scenario("E1", "表格实编辑的 Tab、Shift+Tab、Enter、Esc 及换行数据重开保持", async () => {
      const file = await tableBoard("table-edit");
      dbl(cell(0, 0));
      const field = () => query("textarea", table());
      equal(field().value, "项目", "表头编辑内容错误");
      key("Tab");
      equal(field().value, "状态", "Tab 未向右");
      key("Tab", { shiftKey: true });
      equal(field().value, "项目", "Shift+Tab 未向左");
      key("Enter");
      equal(field().value, "甲", "Enter 未向下");
      expect(!key("Enter", { shiftKey: true }), "Shift+Enter 被错误拦截");
      input(field(), "第一行\n第二行");
      key("Escape");
      expect(!table().querySelector("textarea"), "Esc 未退出单元格");
      const [node] = JSON.parse(await saved(file)).nodes;
      expect(node.type === "text" && node.folio.kind === "table" && node.text.includes("第一行<br>第二行"),
        "Markdown、类型或格内换行保存不正确");
      await close();
      await open(file);
      const value = query(".fc-table-value", cell(1, 0));
      equal(value.textContent, "第一行\n第二行", "重开未显示格内换行");
      expect(getComputedStyle(value).whiteSpace === "pre-wrap", "格内换行被布局折叠");
      await close();
    });

    await scenario("E2", "编辑开合尺寸稳定，桌面拖宽后仍为默认字号，菜单可保存 24、10、64", async () => {
      const file = await tableBoard("table-layout", "项目\t很长的另一列标题\n甲\t完成");
      const dimensions = () => [table().getBoundingClientRect().height, ...[0, 1].map(col => cell(0, col).getBoundingClientRect().width)];
      const before = dimensions();
      dbl(cell(0, 0));
      expect(dimensions().every((v, i) => Math.abs(v - before[i]) < 1), "进入编辑改变了表高或列宽");
      key("Escape");
      expect(dimensions().every((v, i) => Math.abs(v - before[i]) < 1), "无修改退出改变了表高或列宽");
      const id = nodes()[0].id;
      choose(0, 0);
      const resize = point(query(".fc-resize", frame(id)));
      const initialWidth = nodes()[0].width;
      drag(resize, { x: resize.x + 36, y: resize.y });
      expect(nodes()[0].width > initialWidth, "拖动未拉宽卡片");
      expect((nodes()[0].folio.fontSize ?? 13) === 13, "卡片变宽时字号改变");
      for (const fontSize of [24, 10, 64]) {
        menu();
        const field = query('.fc-table-menu [data-field="fontSize"]', document);
        field.value = String(fontSize);
        field.dispatchEvent(new Event("change", { bubbles: true }));
        equal(nodes()[0].folio.fontSize, fontSize, "菜单字号未生效");
        key("Escape", {}, field);
      }
      await saved(file);
      await close();
      return { status: "PARTIAL", detail: "桌面无改动编辑开合、拖宽后默认字号、设置 24/10/64 通过。复杂内容退高和最低 48px 另见 verify-table-map.cjs" };
    });

    await scenario("E3", "宿主 DOM 验证选区内拖选、区外移卡、Shift 扩选、⌘单击和取消选卡清空范围", async () => {
      const file = await tableBoard("table-selection");
      choose(0, 0);
      const initial = rect(nodes()[0].id);
      drag(point(cell(0, 0)), point(cell(1, 1)));
      equal(range(), ["0,0", "0,1", "1,0", "1,1"], "选区内划选结果错误");
      equal(rect(nodes()[0].id), initial, "选区内拖选移动了卡片");
      const outside = point(cell(2, 0));
      drag(outside, { x: outside.x + 18, y: outside.y + 14 });
      expect(rect(nodes()[0].id)[0] > initial[0], "选区外拖动没有移动卡片");
      const pickedBefore = frame(nodes()[0].id).classList.contains("is-picked");
      const hit = choose(0, 1, { metaKey: true });
      const pickedAfter = frame(nodes()[0].id).classList.contains("is-picked");
      equal(range(), ["0,0", "1,0", "1,1"], "⌘单击没有把单元格移出选区（选中 " + pickedBefore + "→" + pickedAfter + "，命中 " +
        (hit?.className || hit?.tagName) + "）");
      drag(point(cell(1, 1)), point(cell(2, 0)), { shiftKey: true });
      equal(range(), ["0,0", "1,0", "1,1", "2,0", "2,1"], "Shift 拖动没有扩展选区");
      choose(0, 1, { metaKey: true });
      equal(range(), ["0,0", "0,1", "1,0", "1,1", "2,0", "2,1"], "⌘单击没有加选单元格");
      clickAt(blankPoint());
      equal(range(), [], "取消选中卡片未清空格子选区");
      await saved(file);
      await close();
    });

    await scenario("E4", "桌面菜单改变局部底色、列对齐和行列位置，重开保持；校验编辑区的右键未被表格拦截", async () => {
      const file = await tableBoard("table-menu");
      const before = cell(0, 1).getBoundingClientRect();
      dbl(cell(0, 0));
      const after = cell(0, 1).getBoundingClientRect();
      expect(Math.abs(before.top - after.top) < 1, "编辑浮钮挤动表头");
      const editor = query("textarea", table());
      const context = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 });
      editor.dispatchEvent(context);
      expect(!context.defaultPrevented && !document.querySelector(".fc-table-menu"), "输入框右键被表格劫持");
      key("Escape");
      table().dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 }));
      expect(document.querySelector(".fc-context-menu"), "表格空白处右键没有卡片菜单");
      view.board.closeToolMenus();
      choose(1, 1);
      choose(2, 1, { shiftKey: true });
      menu();
      const color = query('.fc-table-menu input[type="color"]', document);
      color.value = "#00a2c7";
      color.dispatchEvent(new Event("change", { bubbles: true }));
      key("Escape", {}, color);
      menu("居右");
      choose(0, 0);
      menu("插入列");
      // The new column is picked now: the row goes in under the first one again.
      choose(0, 0);
      menu("插入行");
      choose(1, 1);
      menu("删除选中行");
      menu("删除选中列");
      const [node] = JSON.parse(await saved(file)).nodes;
      equal(node.folio.cellBg, [[null, null], [null, "#00a2c7"], [null, "#00a2c7"]], "颜色未跟随单元格位置");
      expect(node.text.includes("---:"), "右对齐没有持久化");
      await close();
      await open(file);
      expect(cell(1, 1).style.backgroundColor && !cell(1, 0).style.backgroundColor, "重开后颜色未对应单元格");
      await close();
      return { status: "PARTIAL", detail: "表头布局、右键转发、颜色跟随单元格、列对齐及重开通过。系统菜单项见验收清单 E4 的原生操作记录" };
    });

    await scenario("E5", "桌面模拟剪贴板覆盖空白、单格扩容、选区、全选、编辑框与单词直通，以及一次撤销", async () => {
      const file = await tableBoard("table-paste");
      const before = await saved(file);
      const sample = "1\t2\n3\t4";
      choose(2, 1);
      expect(paste(sample), "表格现有末格未处理多格粘贴");
      equal(grid(), [["项目", "状态", ""], ["甲", "完成", ""], ["乙", "1", "2"], ["", "3", "4"]], "单格扩容数据错误");
      expect(key("z", { metaKey: true }), "⌘Z 未进入正常撤销");
      equal(await saved(file), before, "一次撤销没有完整回到粘贴前");
      choose(0, 0);
      choose(1, 1, { shiftKey: true });
      expect(paste(sample), "选区多格粘贴未生效");
      equal(grid(), [["1", "2"], ["3", "4"], ["乙", "待办"]], "选区粘贴起点错误");
      menu("全选");
      expect(paste(sample), "全选粘贴未生效");
      equal(grid(), [["1", "2"], ["3", "4"]], "全选粘贴未替换全表");
      dbl(cell(1, 1));
      expect(!paste("单个词"), "普通单词在编辑框中被拦截");
      expect(paste(sample), "编辑框内多格内容未铺开");
      equal(grid(), [["1", "2", ""], ["3", "1", "2"], ["", "3", "4"]], "编辑框中多格粘贴未正确铺开");
      await close();
    });

    await scenario("E6", "桌面菜单一次删多行和多列，并保留最小表体与列", async () => {
      const file = await tableBoard("table-delete", "项目\t状态\t备注\nA\t开\t一\nB\t开\t二\nC\t关\t三");
      choose(1, 0);
      choose(2, 0, { shiftKey: true });
      menu("删除选中行");
      equal(grid(), [["项目", "状态", "备注"], ["C", "关", "三"]], "未一次删除前两行");
      expect(key("z", { metaKey: true }), "批量删除行不能撤销");
      choose(0, 0);
      choose(0, 1, { shiftKey: true });
      menu("删除选中列");
      equal(grid(), [["备注"], ["一"], ["二"], ["三"]], "未一次删除前两列");
      menu("全选");
      menu("删除选中行");
      equal(grid(), [["备注"], [""]], "删除全部数据行后未保留空表体");
      menu("全选");
      menu("删除选中列");
      const after = grid();
      expect(after.length === 2 && after.every(row => row.length === 1), "删除全部列后未保留最小表体");
      await saved(file);
      await close();
    });

    await scenario("F4", "普通 Markdown 编辑格式和待办保存，关闭重开后仍渲染粗体和待办", async () => {
      const raw = await source("mixed");
      const file = await add("markdown", raw);
      await open(file);
      select("note");
      key("Enter");
      const editor = editorIn(frame("note"));
      const old = editor.value;
      const start = old.indexOf("调研记录");
      editor.setSelectionRange(start, start + "调研记录".length);
      query('.folio-author-tools button[aria-label="粗体"]').click();
      expect(editor.value.includes("**调研记录**"), "工具栏粗体未应用");
      const end = editor.value.length;
      editor.value += "\n/todo";
      editor.setSelectionRange(end + 6, end + 6);
      input(editor, editor.value);
      expect(!query(".folio-author-tools").offsetWidth, "没有选中文本时仍显示格式工具栏");
      expect(query('.folio-slash-menu [aria-label="待办列表"]'), "斜杠菜单没有匹配待办");
      key("Enter");
      expect(editor.value.endsWith("- [ ] "), "斜杠菜单没有插入待办标记，实际 " + JSON.stringify(editor.value));
      editor.setRangeText("复核", editor.selectionStart, editor.selectionEnd, "end");
      input(editor, editor.value);
      clickAt(blankPoint());
      const savedText = JSON.parse(await saved(file)).nodes.find(item => item.id === "note").text;
      expect(savedText.includes("- [ ] 复核"), "失焦未保存待办，实际 " + JSON.stringify(savedText));
      await close();
      await open(file);
      await until(() => frame("note").querySelector("strong") && frame("note").querySelector('input[type="checkbox"]'),
        "普通 Markdown 未重渲染粗体和待办");
      await close();
    });
  } finally {
    for (const leaf of leaves) {
      await leaf.view.closeBoard?.();
      leaf.detach();
    }
    if (previous && !leaves.has(previous)) await app.workspace.revealLeaf(previous);
    for (const file of files) {
      if (file.path.startsWith(prefix) && app.vault.getAbstractFileByPath(file.path) === file)
        await app.vault.delete(file);
    }
  }
  return { version: plugin.manifest.version, evidence: "Obsidian desktop DOM with synthetic browser events", results };
}

if (!trustedKeysOnly && !process.argv.includes("--minimap-only")) {
  const canonicalMixed = fs.readFileSync(path.join(__dirname, "../fixtures/legacy-mixed.canvas"), "utf8");
  const selected = process.argv.find(arg => arg.startsWith("--scenarios="))?.split("=")[1].split(",");
  const summary = evaluate(exercise, vaultPath, canonicalMixed, selected ?? null);
  console.log("Folio Canvas " + summary.version + " · " + summary.evidence);
  for (const row of summary.results) console.log(row.status + " " + row.id + " " + row.detail);
  if (summary.results.some(r => r.status === "FAIL")) process.exitCode = 1;
}

async function prepareMap(expectedPath, token) {
  if (app.vault.adapter.getBasePath() !== expectedPath) throw Error("Unexpected vault.");
  const plugin = app.plugins.plugins["folio-canvas"];
  if (!plugin) throw Error("Enable Folio Canvas in the dedicated vault.");
  const previous = app.workspace.activeLeaf;
  const reference = app.vault.getAbstractFileByPath("工程/基准/混合画布.canvas");
  const raw = await app.vault.read(reference);
  const file = await app.vault.create("工程/Folio-Accept-" + token + "-minimap.canvas", raw);
  let leaf;
  try {
    await plugin.openBoard(file);
    leaf = app.workspace.getLeavesOfType("folio-canvas-view").find(item => item.view.session?.file === file);
    if (!leaf?.view.board) throw Error("Folio could not open the disposable minimap fixture.");
    const board = leaf.view.board;
    board.stage.querySelector('.fc-view-tools [aria-label="缩略图"]').click();
    const minimap = board.stage.querySelector(".fc-minimap");
    const frame = minimap.querySelector(".fc-minimap-viewport");
    const bounds = {
      x: Math.min(...board.nodes.map(n => n.x)),
      y: Math.min(...board.nodes.map(n => n.y)),
      right: Math.max(...board.nodes.map(n => n.x + n.width)),
      bottom: Math.max(...board.nodes.map(n => n.y + n.height)),
    };
    bounds.width = bounds.right - bounds.x;
    bounds.height = bounds.bottom - bounds.y;
    const trace = [];
    const options = new AbortController();
    for (const type of ["pointerdown", "pointermove", "pointerup", "gotpointercapture", "lostpointercapture"]) {
      minimap.addEventListener(type, event => {
        trace.push({
          type, trusted: event.isTrusted, id: event.pointerId, x: event.clientX, y: event.clientY,
          captured: minimap.hasPointerCapture(event.pointerId),
          targetIsFrame: event.target === frame,
        });
      }, { signal: options.signal });
    }
    window[token] = { previous, file, leaf, board, minimap, frame, bounds, trace, raw, options };
    return { version: plugin.manifest.version };
  } catch (error) {
    leaf?.detach();
    await app.vault.delete(file);
    throw error;
  }
}

function mapState(token, operation) {
  if (!window[token]) throw Error("Disposable minimap is not open.");
  const { leaf, board, minimap, frame, bounds, trace } = window[token];
  if (operation === "fit") {
    const button = [...leaf.view.contentEl.querySelectorAll(".fc-view-tools button")]
      .find(element => element.getAttribute("aria-label") === "适应" || element.textContent.trim() === "适应");
    button.click();
  }
  if (operation === "new-trace") trace.length = 0;
  const box = element => {
    const { left, top, right, bottom, width, height } = element.getBoundingClientRect();
    return { left, top, right, bottom, width, height };
  };
  const stage = box(board.stage);
  const rect = box(frame);
  const mini = box(minimap);
  const { width, height } = document.documentElement.getBoundingClientRect();
  return {
    bounds, stage, rect, mini, width, height, trace,
    view: board.viewport(),
    // Screen pixels per world unit, from the drawn cards: the view frame is clipped to the map
    // when the view is larger than it, so its size does not give the scale.
    mapScale: (() => {
      const drawn = Array.from(minimap.querySelectorAll(".fc-minimap-node"), element => element.getBBox());
      const span = (start, size) => Math.max(...drawn.map(r => r[start] + r[size])) - Math.min(...drawn.map(r => r[start]));
      const box = minimap.viewBox.baseVal;
      return {
        x: span("x", "width") / bounds.width * mini.width / box.width,
        y: span("y", "height") / bounds.height * mini.height / box.height,
      };
    })(),
    marks: Array.from(minimap.querySelectorAll(".fc-minimap-node"),
      element => ["x", "y", "width", "height"].map(attr => element.getAttribute(attr))),
    card: box(leaf.view.contentEl.querySelector('.fc-frame[data-id="note"]')),
  };
}

async function cleanMap(token) {
  const state = window[token];
  if (!state) return { preserved: false };
  delete window[token];
  const { previous, file, leaf, raw, options } = state;
  options.abort();
  try {
    await leaf.view.closeBoard();
    const preserved = (await app.vault.read(file)) === raw;
    return { preserved };
  } finally {
    leaf.detach();
    if (previous) await app.workspace.revealLeaf(previous);
    if (app.vault.getAbstractFileByPath(file.path) === file)
      await app.vault.delete(file);
  }
}

function minimap() {
  const token = "folioAcceptance_" + require("node:crypto").randomUUID().slice(0, 8);
  const requireCheck = (condition, message) => { if (!condition) throw Error(message); };
  const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const close = (a, b, tolerance = .75) => Math.abs(a - b) < tolerance;
  const state = operation => evaluate(mapState, token, operation ?? null);
  const pause = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  // Chromium delivers pointer moves with the next frame: read the state once the move has arrived.
  function arrived({ x, y }) {
    let current = state();
    for (let i = 0; i < 20 && !current.trace.some(event => event.type === "pointermove" &&
      Math.abs(event.x - x) < 1 && Math.abs(event.y - y) < 1); i++) {
      pause(25);
      current = state();
    }
    return current;
  }
  function mouse(type, { x, y }, extra = {}) {
    const params = JSON.stringify({ type, x, y, pointerType: "mouse", ...extra });
    // Repeating a move to the same absolute point is safe even if only its reply was lost.
    const attempts = type === "mouseMoved" ? 2 : 1;
    for (let attempt = 1; attempt <= attempts; attempt++) {
      try {
        const result = runWithTimeout(8000, "dev:cdp", "method=Input.dispatchMouseEvent", "params=" + params);
        if (/^(?:error|failed|unable|debugger is)/i.test(result)) throw Error(result);
        return;
      } catch (error) {
        if (error.code !== "ETIMEDOUT" || attempt === attempts) throw error;
      }
    }
  }
  function zoom(level) {
    let current = state("fit");
    const point = { x: current.stage.left + current.stage.width / 2, y: current.stage.top + current.stage.height / 2 };
    if (level === "small") {
      for (let i = 0; i < 22 && (current.view.width > current.bounds.width * .82 ||
        current.view.height > current.bounds.height * .82); i++) {
        mouse("mouseWheel", point, { deltaX: 0, deltaY: -160, modifiers: 4 });
        current = state();
      }
      requireCheck(current.view.width < current.bounds.width && current.view.height < current.bounds.height,
        "实际滚轮事件未将两个轴缩放至小于内容。");
    } else {
      for (let i = 0; i < 2; i++) mouse("mouseWheel", point, { deltaX: 0, deltaY: 160, modifiers: 4 });
      current = state();
      requireCheck(current.view.width > current.bounds.width && current.view.height > current.bounds.height,
        "实际滚轮事件未将两个轴缩放至大于内容。");
    }
    requireCheck(current.stage.width > 100 && current.stage.height > 100, "No desktop layout");
    return current;
  }
  function edge(from, [dx, dy], level) {
    const { view, bounds, rect, mini, width, height } = from;
    function plan(axis, sign, before, worldSize, contentStart, contentSize, rectStart, rectEnd, miniStart, miniEnd, limit) {
      const lo = Math.min(contentStart, contentStart + contentSize - worldSize);
      const hi = Math.max(contentStart, contentStart + contentSize - worldSize);
      const target = sign === -1 ? lo : sign === 1 ? hi : before;
      const insideLo = Math.max(rectStart + 2, miniStart + 3);
      const insideHi = Math.min(rectEnd - 2, miniEnd - 3);
      requireCheck(insideHi > insideLo, "缩略图视野框 " + axis + " 缺少可命中区域");
      const start = insideLo + (insideHi - insideLo) * (sign < 0 ? .83 : .17);
      const scale = from.mapScale[axis];
      const overshoot = start + (target - before) * scale + sign * 10;
      const exit = sign < 0 ? Math.min(overshoot, miniStart - 6) :
        sign > 0 ? Math.max(overshoot, miniEnd + 6) : start;
      const stop = Math.max(2, Math.min(limit - 2, exit));
      // The window edge can stop the pointer before the view reaches its limit.
      const reach = before + (stop - start) / scale;
      const expected = sign < 0 ? Math.max(lo, reach) : sign > 0 ? Math.min(hi, reach) : before;
      const travel = (expected - before) * scale;
      const intermediate = start + travel * .47;
      return { start, stop, intermediate, expected, movement: expected - before, scale };
    }
    const x = plan("x", dx, view.x, view.width, bounds.x, bounds.width,
      rect.left, rect.right, mini.left, mini.right, width);
    const y = plan("y", dy, view.y, view.height, bounds.y, bounds.height,
      rect.top, rect.bottom, mini.top, mini.bottom, height);
    const at = (name) => ({ x: x[name], y: y[name] });
    const position = (tested, where, screenTolerance = 0, phase = "") => {
      requireCheck(close(tested.view.x, where.x, Math.max(.75, screenTolerance / x.scale)) &&
        close(tested.view.y, where.y, Math.max(.75, screenTolerance / y.scale)),
        "缩略图的主画面位置不符（方向 " + JSON.stringify([dx, dy]) + " " + phase + "），实际 " + JSON.stringify([tested.view.x, tested.view.y]) +
        "，预期 " + JSON.stringify([where.x, where.y]) + " · 事件 " +
        JSON.stringify(tested.trace.slice(-4).map(e => e.type + (e.captured ? "*" : "") + "@" + Math.round(e.x))) +
        " · 起点 " + JSON.stringify(at("start")) + " 途中 " + JSON.stringify(at("intermediate")) +
        " 视野框 " + JSON.stringify([Math.round(rect.left), Math.round(rect.right)]) +
        " 缩略图 " + JSON.stringify([Math.round(mini.left), Math.round(mini.right)]));
      requireCheck(equal(tested.marks, from.marks), "平移时缩略图卡片比例或位置改变");
    };

    state("new-trace");
    mouse("mousePressed", at("start"), { button: "left", buttons: 1, clickCount: 1 });
    let released = false;
    try {
      const pressed = state();
      position(pressed, { x: view.x, y: view.y }, 0, "按下");
      requireCheck(pressed.trace.some(event => event.type === "pointerdown" && event.trusted &&
        event.captured && event.targetIsFrame), "可信指针没有在缩略图视野框获得捕获");
      if (Math.abs(x.movement) > 7 || Math.abs(y.movement) > 7) {
        mouse("mouseMoved", at("intermediate"), { button: "left", buttons: 1 });
        const intermediate = arrived(at("intermediate"));
        position(intermediate, { x: view.x + x.movement * .47, y: view.y + y.movement * .47 }, 1.25, "途中");
      }
      mouse("mouseMoved", at("stop"), { button: "left", buttons: 1 });
      const stopped = arrived(at("stop"));
      position(stopped, { x: x.expected, y: y.expected }, 0, "停止");
      const point = at("stop");
      const outside = point.x < mini.left || point.x > mini.right || point.y < mini.top || point.y > mini.bottom;
      if (outside) {
        requireCheck(stopped.trace.some(event => event.type === "gotpointercapture" && event.trusted),
          "缩略图外没有可信指针捕获");
      }
      mouse("mouseReleased", at("stop"), { button: "left", buttons: 0, clickCount: 1 });
      released = true;
      const releasedState = state();
      requireCheck(releasedState.trace.some(event => event.type === "pointerup" && event.trusted),
        "缩略图没收到可信指针释放");
      mouse("mouseMoved", at("start"), { buttons: 0 });
      const ended = state();
      position(ended, { x: x.expected, y: y.expected }, 0, "松手后");
      if (dx && Math.abs(x.movement) > 7)
        requireCheck(Math.abs(ended.card.left - from.card.left) > 1, "横向拖动时主窗口卡片没有移动");
      if (dy && Math.abs(y.movement) > 7)
        requireCheck(Math.abs(ended.card.top - from.card.top) > 1, "纵向拖动时主窗口卡片没有移动");
      const tolerance = 1;
      const [viewRight, viewBottom] = [ended.view.x + ended.view.width, ended.view.y + ended.view.height];
      if (level === "large") {
        requireCheck(ended.view.x <= bounds.x + tolerance && ended.view.y <= bounds.y + tolerance &&
          viewRight >= bounds.right - tolerance && viewBottom >= bounds.bottom - tolerance,
          "大视野拖到极限时未完整包含卡片");
      } else {
        requireCheck(ended.view.x >= bounds.x - tolerance && ended.view.y >= bounds.y - tolerance &&
          viewRight <= bounds.right + tolerance && viewBottom <= bounds.bottom + tolerance,
          "小视野超出了内容边界");
      }
      return { ended, outside };
    } finally {
      if (!released) mouse("mouseReleased", at("stop"), { button: "left", buttons: 0, clickCount: 1 });
    }
  }

  const metadata = evaluate(prepareMap, vaultPath, token);
  console.log("Folio Canvas " + metadata.version + " · Obsidian desktop CDP trusted renderer events");
  try {
    for (const [id, size] of [["G1", "small"], ["G2", "large"]]) {
      try {
        let current = zoom(size);
        const initial = current.view;
        const directions = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1]];
        let outside = false;
        for (const direction of directions) {
          const result = edge(current, direction, size);
          current = result.ended;
          outside ||= result.outside;
        }
        console.log("PASS " + id + " 左右上下及斜角非中心抓取，连续更新、边界钳制、比例稳定、释放即停；" +
          "初始视野=" + [initial.width, initial.height].map(Math.round).join("×") +
          "、内容=" + [current.bounds.width, current.bounds.height].join("×") +
          "，至少一次离开缩略图=" + outside);
      } catch (error) {
        console.error("FAIL " + id + " " + error.message);
        process.exitCode = 1;
      }
    }
  } finally {
    const cleaned = evaluate(cleanMap, token);
    if (!cleaned.preserved) {
      console.error("FAIL G1/G2 只改变视野期间源文件字节不一致");
      process.exitCode = 1;
    }
  }
}

if (trustedKeys) {
  const keyCheck = require("node:child_process").spawnSync(process.execPath, [
    path.join(__dirname, "acceptance-desktop-keys.cjs"), vaultPath,
  ], { stdio: "inherit", timeout: 120000 });
  if (keyCheck.error) throw keyCheck.error;
  if (keyCheck.status !== 0) process.exitCode = 1;
}

if (!trustedKeysOnly && !process.argv.includes("--without-minimap")) minimap();
