"use strict";

const { execFileSync } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { layoutMindmap } = require("../src/cards/mindmap/model.ts");

const vaultPath = process.argv[2];
if (!vaultPath || !path.isAbsolute(vaultPath) || path.basename(vaultPath) !== "FolioCanvas-TestVault")
  throw Error("Pass the absolute path of the dedicated FolioCanvas-TestVault.");

function run(...args) {
  const cli = process.env.OBSIDIAN_CLI || "/Applications/Obsidian.app/Contents/MacOS/obsidian-cli";
  return execFileSync(cli, ["vault=" + path.basename(vaultPath), ...args], {
    encoding: "utf8", timeout: 30000, maxBuffer: 1024 * 1024,
  }).trim();
}

function evaluate(fn, ...args) {
  const code = "(" + fn + ")(" + args.map(arg => JSON.stringify(arg)).join(",") + ")";
  // The Obsidian CLI may read requests in several chunks.
  const ascii = code.replace(/[^\x00-\x7f]/g, ch => "\\u" + ch.charCodeAt(0).toString(16).padStart(4, "0"));
  return JSON.parse(run("eval", "code=" + ascii).replace(/^=>\s*/, ""));
}

function groupFixture(branches, depth, nearFit = false) {
  function tree(id, remaining) {
    const text = remaining === depth ? "研究主题" : "兼容样本中的长分支主题，同时保留扩展字段 " + id;
    const children = remaining ? Array.from({ length: branches }, (_, i) => tree(id + "-" + i, remaining - 1)) : [];
    return { id, text, children, foreign: { preserved: true } };
  }
  const mm = { root: tree("root", depth), layout: "right", theme: 0, size: "compact" };
  const { bounds, rects } = layoutMindmap(mm);
  const ox = Math.ceil(14 - bounds.left);
  const oy = Math.ceil(14 - bounds.top);
  const map = {
    id: "map", type: "text", x: 0, y: -oy, text: mm.root.text,
    width: Math.ceil(bounds.right + ox + 14), height: Math.ceil(bounds.bottom + oy + 14),
    folio: { kind: "mindmap", ox, oy, mm },
  };
  return {
    count: rects.length,
    data: { nodes: [
      { id: "group", type: "group", x: -120, y: -120, width: 270, height: 240, label: "研究工作区" },
      map,
      { id: "near", type: "text", x: nearFit ? 156 : map.width + 32, y: -26, width: 180, height: 52,
        text: "独立相邻卡", folio: { kind: "text" } },
    ], edges: [], foreign: { source: "constructed legacy-shaped fixture" } },
  };
}

async function exercise(expectedPath, fixtures, requested) {
  if (app.vault.adapter.getBasePath() !== expectedPath) throw Error("Unexpected vault.");
  const plugin = app.plugins.plugins["folio-canvas"];
  if (!plugin) throw Error("Enable Folio Canvas in the dedicated vault.");
  const previous = app.workspace.activeLeaf;
  const prefix = "工程/Folio-Table-Map-" + crypto.randomUUID().slice(0, 8);
  const files = [];
  const leaves = new Set();
  const results = [];
  let view;

  function check(value, message) { if (!value) throw Error(message); }
  function equal(actual, expected, message) {
    check(JSON.stringify(actual) === JSON.stringify(expected),
      message + "（实际 " + JSON.stringify(actual) + "，预期 " + JSON.stringify(expected) + "）");
  }
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  async function sample(name, raw) {
    const file = await app.vault.create(prefix + "-" + name + ".canvas", raw);
    files.push(file);
    await open(file);
    return file;
  }
  async function open(file) {
    await plugin.openBoard(file);
    view = plugin.views().find(item => item.session?.file === file);
    check(view?.board, "临时副本未取得 Folio 画布");
    leaves.add(view.leaf);
    await wait(65);
    check(view.board.stage.clientWidth > 100 && view.board.stage.clientHeight > 100, "桌面视图未完成布局");
  }
  async function close(leaf = view.leaf) {
    await leaf.view.closeBoard();
    leaf.detach();
    leaves.delete(leaf);
  }
  async function saved(file) {
    await view.flush();
    return app.vault.read(file);
  }
  async function scenario(id, test) {
    if (requested && !requested.includes(id)) return;
    try {
      results.push({ id, detail: await test() });
    } catch (error) {
      results.push({ id, error: error.message });
      for (const leaf of leaves) await close(leaf);
    }
  }
  function query(selector, root = view.contentEl) {
    const el = root.querySelector(selector);
    check(el, "找不到 " + selector);
    return el;
  }
  function button(label, selector = ".fc-tools button", root = view.contentEl) {
    const el = [...root.querySelectorAll(selector)].find(item =>
      item.getAttribute("aria-label") === label || item.textContent.trim() === label);
    check(el && !el.disabled, "找不到可用按钮 " + label);
    el.click();
  }
  function value(element, text, type = "input") {
    element.value = String(text);
    element.dispatchEvent(new Event(type, { bubbles: true }));
  }
  function key(name, target = document.activeElement, modifiers = {}, consumed = true) {
    const event = new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...modifiers });
    target.dispatchEvent(event);
    if (consumed) check(event.defaultPrevented, "快捷键未由 Folio 处理 " + name);
  }
  function node(id) { return view.board.nodes.find(item => item.id === id); }
  function frame(id) { return query('.fc-frame[data-id="' + id + '"]'); }
  function dimensions(item) { return [item.x, item.y, item.width, item.height]; }
  function point(el, fx = .5, fy = .5) {
    const rect = el.getBoundingClientRect();
    return [rect.left + rect.width * fx, rect.top + rect.height * fy];
  }
  function pointer(type, [x, y]) {
    const target = document.elementFromPoint(x, y);
    check(target, "指针超出桌面视图");
    target.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, pointerId: 27, pointerType: "mouse", clientX: x, clientY: y,
      button: 0, buttons: type === "pointerup" ? 0 : 1,
    }));
    return target;
  }
  function drag(at, offset) {
    const end = [at[0] + offset[0], at[1] + offset[1]];
    const hit = pointer("pointerdown", at);
    if (offset[0] || offset[1]) pointer("pointermove", end);
    pointer("pointerup", end);
    return hit;
  }
  function topic(id) { return query('.folio-map-topic[data-topic-id="' + id + '"]'); }
  function rootCenter(item) {
    const el = topic(item.folio.mm.root.id);
    return [item.x + parseFloat(el.style.left) + parseFloat(el.style.width) / 2,
      item.y + parseFloat(el.style.top) + parseFloat(el.style.height) / 2];
  }
  function selectTopic(id) {
    const el = query(".folio-map-topic-text", topic(id));
    const at = point(el);
    // A map inside a group answers its first press through the group; a click then goes one
    // level in, until the map itself is picked.
    const mapId = topic(id).closest(".fc-frame").dataset.id;
    for (let i = 0; i < 4 && !view.board.selected.has(mapId); i++) {
      const first = drag(at, [0, 0]);
      first.dispatchEvent(new MouseEvent("click", { clientX: at[0], clientY: at[1], bubbles: true }));
    }
    const hit = drag(at, [0, 0]);
    check(el.contains(hit), "指针未命中主题 " + id);
    hit.dispatchEvent(new MouseEvent("click", { clientX: at[0], clientY: at[1], bubbles: true }));
    check(document.activeElement === topic(id), "选中主题后未取得焦点 " + id);
  }
  function toggle(id, expanded) {
    const label = expanded ? "展开分支" : "折叠分支";
    if (getComputedStyle(query(".folio-map-toggle", topic(id))).display === "none") selectTopic(id);
    button(label, ".folio-map-toggle", topic(id));
    equal(query(".folio-map-toggle", topic(id)).getAttribute("aria-expanded"), String(expanded), label + " 后状态错误");
  }

  async function tableReflow() {
    const file = await sample("table", '{"nodes":[],"edges":[]}');
    button("表格");
    const id = view.board.nodes[0].id;
    const table = () => query(".fc-table");
    const viewport = () => query(".fc-table-viewport");
    const font = () => parseFloat(getComputedStyle(table()).fontSize);
    const cell = (row, col) => query('.fc-table-cell[data-row="' + row + '"][data-col="' + col + '"]');
    const columnWidths = () => [...table().querySelectorAll("thead th")].map(el => el.getBoundingClientRect().width);
    const edit = (row, col) => {
      cell(row, col).dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, button: 0 }));
      return query(".fc-table-editor");
    };
    function menu(action) {
      // The table's options open from its context menu, or Shift+F10 on the table.
      query(".fc-table-card").dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "F10", shiftKey: true }));
      const insert = { "插入行": "rows", "插入列": "columns" }[action];
      if (insert) query('.fc-table-menu [data-insert="' + insert + '"] .fc-table-menu-insert-run', document).click();
      else if (action) button(action, ".fc-table-menu button", document);
    }
    function checkFit(context) {
      equal(node(id).height, Math.max(48, table().offsetHeight + 18), context + " 退出后高度未紧贴内容");
      check(viewport().scrollHeight <= viewport().clientHeight + 1, context + " 退出后仍有纵向溢出");
    }
    function setFont(size) {
      const priorWidth = node(id).width;
      menu();
      const field = query('.fc-table-menu [data-field="fontSize"]', document);
      value(field, size, "change");
      key("Escape", field, {}, false);
      check(!document.querySelector(".fc-table-menu"), "Esc 未关闭表格设置");
      equal([node(id).folio.fontSize, font()], [size, size], "实际字号与写盘字号不同");
      check(node(id).width >= priorWidth, "修改字号缩窄卡片");
      checkFit("设置字号 " + size);
    }
    const initial = dimensions(node(id));
    const initialWidths = columnWidths();
    edit(0, 0);
    equal(dimensions(node(id)), initial, "无改动进入时卡片尺寸变化");
    check(columnWidths().every((width, index) => Math.abs(width - initialWidths[index]) < 1), "进入编辑改变了列宽");
    check(table().offsetWidth <= viewport().clientWidth + 1, "第二列被截断");
    key("Escape");
    equal(dimensions(node(id)), initial, "无改动退出时卡片尺寸变化");
    check(columnWidths().every((width, index) => Math.abs(width - initialWidths[index]) < 1), "退出编辑改变了列宽");
    check(drag(point(query(".fc-resize", frame(id))), [56, 0]).classList.contains("fc-resize"), "未拖到尺寸手柄");
    const manualWidth = node(id).width;
    check(manualWidth > initial[2], "未拖宽卡片");
    equal(font(), 13, "拖宽时默认字号改变");
    setFont(24);
    setFont(10);
    setFont(64);
    setFont(10);
    const compactHeight = node(id).height;
    menu("插入行");
    check(node(id).height > compactHeight, "插入行未增高");
    checkFit("插入行");
    const rowHeight = node(id).height;

    const tall = Array.from({ length: 7 }, (_, i) => "分支" + (i + 1) + " " + "未换列长字串".repeat(12)).join("\n");
    const editor = edit(2, 0);
    const editingWidth = node(id).width;
    const fixed = columnWidths();
    value(editor, tall);
    const draftHeight = node(id).height;
    check(draftHeight > rowHeight && editor.scrollHeight <= editor.clientHeight + 1, "输入多行时未自动增高或输入框裁切");
    equal(node(id).width, editingWidth, "编辑时固定列宽不应撑宽");
    check(columnWidths().every((width, i) => Math.abs(width - fixed[i]) < 1), "复杂输入改变冻结的列宽");
    key("Escape");
    checkFit("提交多行");
    const tallHeight = node(id).height;
    const grownWidth = node(id).width;
    check(tallHeight > rowHeight && grownWidth > manualWidth, "长内容未撑宽，或未保留实际多行高度");
    check(node(id).text.includes("<br>分支7"), "多行未全部提交为格内换行");
    const shorter = edit(2, 0);
    value(shorter, "短");
    key("Escape");
    equal(node(id).height, rowHeight, "缩为单行未回收卡片高度");
    equal(node(id).width, grownWidth, "缩短输入缩窄了已有卡片");
    checkFit("缩短输入");
    menu("删除选中行");
    equal(node(id).height, compactHeight, "删除行未回收卡片高度");
    equal(node(id).width, grownWidth, "删除行缩窄了已有卡片");
    checkFit("删行后合法最小表");
    const minimal = { height: compactHeight, measured: table().offsetHeight, rows: table().rows.length, font: font() };
    equal([minimal.rows, minimal.font], [2, 10], "下限样本不是一行表头与一行表体、10 号字");
    const raw = await saved(file);
    const persisted = node(id);
    await close();
    await open(file);
    equal(node(id), persisted, "重开后尺寸或内容不同");
    checkFit("重开");
    await close();
    equal(await app.vault.read(file), raw, "重开未编辑却改变了字节");
    return { manualWidth, grownWidth, rowHeight, draftHeight, tallHeight, minimal, floor: await tableHeightFloor() };
  }

  async function tableHeightFloor() {
    const file = await sample("table-floor", '{"nodes":[],"edges":[]}');
    const style = document.createElement("style");
    style.textContent = `
      .folio-table-floor .fc-table { line-height: 1px; }
      .folio-table-floor .fc-table .fc-table-cell { padding-block: 0; }
      .folio-table-floor .fc-table-value { min-height: 1px; }`;
    try {
      document.head.append(style);
      view.contentEl.classList.add("folio-table-floor");
      button("表格");
      query('.fc-table-cell[data-row="1"][data-col="0"]').dispatchEvent(
        new MouseEvent("dblclick", { bubbles: true, cancelable: true, button: 0 }));
      value(query(".fc-table-editor"), "短");
      key("Escape");
      const unclamped = query(".fc-table").offsetHeight + 18;
      check(unclamped < 48, "控制条件没有让内容总高度低于 48");
      equal(view.board.nodes[0].height, 48, "高度适配没有钳在 48");
      const raw = await saved(file);
      equal(JSON.parse(raw).nodes[0].height, 48, "高度下限未写盘");
      await close();
      await open(file);
      equal(view.board.nodes[0].height, 48, "重开后未保留高度下限");
      await close();
      equal(await app.vault.read(file), raw, "重开高度下限样本改变了字节");
      return { controlledCss: true, unclamped, height: 48 };
    } finally {
      style.remove();
    }
  }

  function focusWorld(x, y) {
    view.board.restoreViewport({ centerX: x, centerY: y, zoom: .85 });
  }
  function groupDrag(dx) {
    const g = node("group");
    const root = rootCenter(node("map"));
    focusWorld(root[0], root[1]);
    const rect = frame("group").getBoundingClientRect();
    const at = [rect.left + 7, point(topic("root"))[1] + 33];
    const hit = document.elementFromPoint(...at);
    check(hit?.closest(".fc-frame")?.dataset.id === "group", "拖动落点未命中群组留白");
    drag(at, [dx * view.board.camera.z, 0]);
    equal(node("group").x - g.x, dx, "群组拖动位移错误");
  }
  async function groupReopens(fixture) {
    const raw = JSON.stringify(fixture.data, null, 2) + "\n";
    const file = await sample("group-" + fixture.count, raw);
    const neighbour = dimensions(node("near"));
    const countTopics = () => frame("map").querySelectorAll(".folio-map-topic").length;
    const membership = () => [...view.board.expanded(["group"])].sort();
    const map = node("map");
    const originalRoot = rootCenter(map);
    check(map.x + map.width / 2 > node("group").x + node("group").width,
      "脑图中心仍在组内，本样本无法区分按根锚点计算");
    equal(membership(), ["group", "map"], "初次打开的归属不正确");
    equal(countTopics(), fixture.count, "初次打开的可见主题数错误");
    groupDrag(-38);
    equal(dimensions(node("map")), [map.x - 38, map.y, map.width, map.height], "移动群组没有带走整张脑图");
    equal(dimensions(node("near")), neighbour, "首次移动群组带动相邻卡");
    const root = rootCenter(node("map"));
    equal(root, [originalRoot[0] - 38, originalRoot[1]], "群组移动后的根主题位置错误");
    toggle("root", false);
    equal(countTopics(), 1, "折叠后旧分支仍可见");
    const collapsed = dimensions(node("group"));
    equal(rootCenter(node("map")), root, "折叠时根主题移动");
    toggle("root", true);
    equal(countTopics(), fixture.count, "展开后旧分支数量改变");
    equal(rootCenter(node("map")), root, "展开时根主题移动");
    const expanded = dimensions(node("group"));
    check(expanded[2] > collapsed[2] && expanded[3] > collapsed[3], "折叠与展开未对应收缩和扩张群组");
    equal(expanded.slice(2), [node("map").width + 48, node("map").height + 48], "群组未按脑图外框加 24 单位留白");
    equal(dimensions(node("near")), neighbour, "折叠或展开移动相邻卡");
    const persisted = await saved(file);
    await close();
    for (let reopen = 0; reopen < 2; reopen++) {
      await open(file);
      await wait(2050);
      equal(await saved(file), persisted, "重开后字节变化");
      equal(membership(), ["group", "map"], "重开后群组吞并相邻卡");
      equal(countTopics(), fixture.count, "重开后可见主题数错误");
      equal(dimensions(node("group")), expanded, "重开后群组坐标或尺寸变化");
      equal(rootCenter(node("map")), root, "重开后脑图根坐标变化");
      if (reopen === 0) await close();
    }
    const after = dimensions(node("map"));
    groupDrag(-30);
    equal(dimensions(node("map")), [after[0] - 30, ...after.slice(1)], "重开后移动群组没有带走脑图");
    equal(dimensions(node("near")), neighbour, "重开后移动群组带动相邻卡");
    if (fixture.count === 7) {
      const beforeDrop = await saved(file);
      const near = node("near");
      focusWorld(near.x + near.width / 2, near.y + near.height / 2);
      const hit = drag(point(frame("near")), [34, 0]);
      check(hit.closest(".fc-frame")?.dataset.id === "near", "显式拖入未命中相邻卡");
      equal(membership(), ["group", "map", "near"], "显式拖入未允许加入群组");
      key("z", view.board.stage, { metaKey: true });
      equal(await saved(file), beforeDrop, "撤销拖入未还原完整画布字节");
      equal(membership(), ["group", "map"], "撤销拖入未恢复邻卡独立归属");
    }
    await close();
    return { topics: fixture.count, collapsed: collapsed.slice(2), expanded: expanded.slice(2), neighbour, reopens: 2 };
  }

  async function editLegacyTree() {
    await openSource();
    const map = () => node("map");
    const rootId = map().folio.mm.root.id;
    const oldChild = map().folio.mm.root.children[0].id;
    const root = rootCenter(map());
    const trees = () => map().folio.mm.root.children;
    function nameEditor(text) {
      const editor = view.contentEl.querySelector(".folio-card-editor");
      check(editor, "缺少主题编辑器，待写入“" + text + "”，当前根的子主题为 " + trees().map(t => t.text).join("、"));
      value(editor, text);
      key("Enter", editor, { metaKey: true });
      check(!view.contentEl.querySelector(".folio-card-editor"), "主题编辑未提交");
    }
    function allTopics(rootTopic) {
      return [rootTopic.id, ...rootTopic.children.flatMap(allTopics)];
    }
    selectTopic(rootId);
    key("Tab");
    nameEditor("新增子主题");
    const childId = trees()[1].id;
    equal(trees().map(t => t.id), [oldChild, childId], "旧分支或新子主题不正确");
    equal(trees()[1].text, "新增子主题", "Tab 子主题未改名");
    selectTopic(oldChild);
    key("Enter");
    nameEditor("新增同级");
    const siblingId = trees()[1].id;
    equal(trees().map(t => t.id), [oldChild, siblingId, childId], "同级插入位置不正确");
    selectTopic(siblingId);
    key("F2");
    nameEditor("同级改名");
    equal(trees()[1].text, "同级改名", "F2 改名未生效");
    selectTopic(siblingId);
    button("主题操作", ".fc-context-tools button");
    const parent = query('select[aria-label="选择主题的新父主题"]');
    check([...parent.options].some(o => o.value === childId), "移动到菜单没有目标父主题");
    value(parent, childId, "change");
    equal(trees().map(t => t.id), [oldChild, childId], "改挂后旧父主题仍有该分支");
    equal(trees()[1].children.map(t => [t.id, t.text]), [[siblingId, "同级改名"]], "改挂后新父主题关系错误");
    const ids = allTopics(map().folio.mm.root);
    equal(new Set(ids).size, 4, "改挂后丢失分支或出现重复主题");
    equal(ids.length, 4, "改挂后树上同时存在两个相同 ID");
    toggle(childId, false);
    check(!view.contentEl.querySelector('[data-topic-id="' + siblingId + '"]'), "折叠后仍显示下一级主题");
    toggle(childId, true);
    equal(topic(siblingId).getAttribute("aria-label"), "同级改名", "展开未恢复改挂的主题");
    toggle(childId, false);

    button("脑图设置", ".fc-context-tools button");
    function setting(field, selected) {
      const control = query('[data-map-field="' + field + '"]');
      if (control instanceof HTMLSelectElement) value(control, selected, "change");
      else query('[data-value="' + selected + '"]', control).click();
      equal(rootCenter(map()), root, "切换 " + field + " 改变根主题位置");
      check(map().folio.mm[field] === selected, "设置未写入 " + field);
    }
    setting("layout", "down");
    setting("size", "large");
    const mm = map().folio.mm;
    const old = JSON.parse(sourceText);
    equal(mm.theme, old.nodes.find(item => item.id === "map").folio.mm.theme, "切换布局意外改写旧主题样式");
    const savedRaw = await saved(sourceCopy);
    await close();
    await open(sourceCopy);
    equal(map().folio.mm, mm, "重开后旧树、主题名、改挂、折叠或布局设置变化");
    equal(rootCenter(map()), root, "重开后根主题位置变化");
    check(!view.contentEl.querySelector('[data-topic-id="' + siblingId + '"]'), "重开后没有保留折叠");
    await close();
    equal(await app.vault.read(sourceCopy), savedRaw, "重开写改了未编辑的画布");
    equal(await app.vault.read(originalSource), originalText, "旧输入原件被改动");
    return { initialTopics: 2, finalTopics: 4, layout: mm.layout, size: mm.size, root, original: originalSource.path };
  }

  let originalSource, originalText, sourceText, sourceCopy;
  async function openSource() {
    originalSource = app.vault.getAbstractFileByPath("工程/基准/混合基准.canvas");
    check(originalSource, "测试库缺少工程/基准/混合基准.canvas");
    originalText = await app.vault.read(originalSource);
    sourceText = fixtures.mixed;
    sourceCopy = await sample("legacy", sourceText);
  }

  try {
    await scenario("E2", tableReflow);
    await scenario("C4", () => groupReopens(fixtures.large));
    await scenario("F1", editLegacyTree);
    await scenario("C4-overlap", () => groupReopens(fixtures.overlap));
  } finally {
    for (const leaf of leaves) await close(leaf);
    if (previous) await app.workspace.revealLeaf(previous);
    for (const file of files) {
      if (file.path.startsWith(prefix) && app.vault.getAbstractFileByPath(file.path) === file)
        await app.vault.delete(file);
    }
  }
  return { version: plugin.manifest.version, results };
}

async function prepareTrustedRename(expectedPath, token, mixed) {
  if (app.vault.adapter.getBasePath() !== expectedPath) throw Error("Unexpected vault.");
  const plugin = app.plugins.plugins["folio-canvas"];
  const source = app.vault.getAbstractFileByPath("工程/基准/混合基准.canvas");
  const raw = await app.vault.read(source);
  const previous = app.workspace.activeLeaf;
  const file = await app.vault.create("工程/Folio-Table-Map-" + token + ".canvas", mixed);
  window[token] = { previous, file, source, raw };
  await plugin.openBoard(file);
  const view = plugin.views().find(item => item.session?.file === file);
  window[token].view = view;
  await new Promise(resolve => setTimeout(resolve, 65));
  view.board.fit();
  const stage = view.board.stage;
  function position(selector) {
    const r = stage.querySelector(selector).getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }
  return { topic: position('[data-topic-id="topic-b"] .folio-map-topic-text'),
    note: position('.fc-frame[data-id="note"]') };
}

async function trustedRenameState(token, operation) {
  const { view, file, source, raw } = window[token];
  if (operation === "disk") {
    await view.flush();
    const node = JSON.parse(await app.vault.read(file)).nodes.find(item => item.id === "map");
    return { name: node.folio.mm.root.children[0].text, sourceUnchanged: await app.vault.read(source) === raw };
  }
  const editor = view.contentEl.querySelector(".folio-card-editor");
  return { editing: !!editor || !!view.contentEl.querySelector(".folio-live-editor"), focused: !!editor && document.activeElement === editor, value: editor?.value,
    selectedTopic: document.activeElement.dataset.topicId, selected: [...view.board.selected] };
}

async function closeTrustedRename(token) {
  const state = window[token];
  if (!state) return true;
  delete window[token];
  const { view, file, previous } = state;
  try {
    await view?.closeBoard();
  } finally {
    view?.leaf.detach();
    if (previous) await app.workspace.revealLeaf(previous);
    if (app.vault.getAbstractFileByPath(file.path) === file) await app.vault.delete(file);
  }
  return !app.vault.getAbstractFileByPath(file.path);
}

function verifyTrustedRename(realVault) {
  const token = "trusted-f2-" + randomUUID().slice(0, 8);
  function cdp(method, params) {
    const reply = run("dev:cdp", "method=Input." + method, "params=" + JSON.stringify(params));
    if (/^(?:error|failed|unable|debugger is)/i.test(reply)) throw Error(reply);
  }
  function key(name, windowsVirtualKeyCode, modifiers = 0) {
    const options = { key: name, code: name, windowsVirtualKeyCode, modifiers };
    cdp("dispatchKeyEvent", { type: "rawKeyDown", ...options });
    cdp("dispatchKeyEvent", { type: "keyUp", ...options });
  }
  function click(point) {
    cdp("dispatchMouseEvent", { ...point, type: "mousePressed", button: "left", buttons: 1, clickCount: 1 });
    cdp("dispatchMouseEvent", { ...point, type: "mouseReleased", button: "left", buttons: 0, clickCount: 1 });
  }
  const state = (operation = "") => evaluate(trustedRenameState, token, operation);
  try {
    const { note, topic } = evaluate(prepareTrustedRename, realVault, token, fixtures.mixed);
    // The note sits in a group: the first press picks the group, the second the note.
    click(note);
    click(note);
    if (!state().selected.includes("note")) throw Error("可信指针未选中普通笔记");
    key("F2", 113);
    if (state().editing) throw Error("F2 作用到了普通笔记编辑器");
    key("Escape", 27);
    click(topic);
    // Escape cleared the selection, so the map's group takes the first press again; each further
    // click goes one level in, to the map and then its topic.
    for (let i = 0; i < 3 && state().selectedTopic !== "topic-b"; i++) click(topic);
    if (state().selectedTopic !== "topic-b") throw Error("可信指针未将焦点交给旧主题");
    key("F2", 113);
    const input = state();
    if (!input.focused || input.value !== "下一步") throw Error("可信 F2 未打开选中主题的改名框");
    cdp("insertText", { text: "已改名" });
    key("Enter", 13, 4);
    const disk = state("disk");
    if (state().editing || disk.name !== "下一步已改名" || !disk.sourceUnchanged)
      throw Error("可信 F2 改名没有保存到临时副本，或原始样本被改动");
    console.log("PASS F1-trusted · 可信桌面 F2 打开旧主题改名，⌘Enter 保存；普通笔记未进入 Folio 编辑器");
  } finally {
    if (!evaluate(closeTrustedRename, token)) throw Error("未清除可信键盘临时副本");
  }
}

const realVault = fs.realpathSync(vaultPath);
if (fs.realpathSync(run("vault", "info=path")) !== realVault)
  throw Error("Obsidian CLI resolved the wrong vault.");
const ids = process.argv.find(arg => arg.startsWith("--scenarios="))?.slice(12).split(",") ?? ["E2", "C4", "F1", "C4-overlap"];
const fixtures = { mixed: fs.readFileSync(path.join(__dirname, "../fixtures/legacy-mixed.canvas"), "utf8"), large: groupFixture(4, 3), overlap: groupFixture(2, 2, true) };
const summary = evaluate(exercise, realVault, fixtures, ids);
console.log("Folio Canvas " + summary.version + " · Obsidian desktop DOM with synthetic browser events");
for (const row of summary.results) console.log(row.error ? "FAIL " + row.id + " " + row.error : "PASS " + row.id + " " + JSON.stringify(row.detail));
if (summary.results.some(row => row.error)) process.exitCode = 1;
if (ids.includes("F1") || ids.includes("F1-trusted")) verifyTrustedRename(realVault);
