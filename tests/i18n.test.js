"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const obsidian = require("obsidian");
const { DICTIONARIES, isLanguageSetting, language, resolveLanguage, setLanguage, t } = require("../src/i18n/index.ts");
const { readPreferences } = require("../src/plugin/preferences.ts");
const { default: FolioCanvas } = require("../src/main.ts");

const placeholders = (text) => [...String(text).matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();

test("auto follows Obsidian: any Chinese reads Simplified Chinese, every other language English", () => {
  for (const host of ["zh", "zh-TW", "zh_CN", "ZH"]) assert.equal(resolveLanguage("auto", host), "zh", host);
  for (const host of ["en", "en-GB", "ja", "fr", "", "zhx"]) assert.equal(resolveLanguage("auto", host), "en", host);
  assert.equal(resolveLanguage("en", "zh"), "en");
  assert.equal(resolveLanguage("zh", "en"), "zh");
});

test("every dictionary has the English keys, the same placeholders and no Chinese left in English", () => {
  const keys = Object.keys(DICTIONARIES.en).sort();
  for (const [name, dictionary] of Object.entries(DICTIONARIES)) {
    assert.deepEqual(Object.keys(dictionary).sort(), keys, name);
    for (const key of keys) {
      if (typeof dictionary[key] === "string")
        assert.deepEqual(placeholders(dictionary[key]), placeholders(DICTIONARIES.en[key]), `${name} ${key}`);
    }
  }
  for (const [key, text] of Object.entries(DICTIONARIES.en))
    assert.doesNotMatch(String(text), /[㐀-鿿]/, key);
});

test("messages follow the current language and fill placeholders, leaving unknown ones", () => {
  try {
    setLanguage("zh");
    assert.equal(language(), "zh");
    assert.equal(t("notice.relinkFailed", { message: "x" }), "画布引用更新失败：x");
    setLanguage("en");
    assert.equal(t("notice.relinkFailed", { message: "x" }), "Couldn't update canvas links: x");
    assert.equal(t("notice.relinkFailed"), "Couldn't update canvas links: {message}");
    assert.equal(t("settings.language.auto", { other: 1 }), "Follow Obsidian ({language})");
  } finally {
    setLanguage("en");
  }
});

test("the language preference defaults to auto and keeps only known values", () => {
  assert.equal(readPreferences(null).settings.language, "auto");
  for (const value of ["auto", "en", "zh"]) {
    assert.equal(isLanguageSetting(value), true);
    assert.equal(readPreferences({ language: value }).settings.language, value);
  }
  for (const value of ["zh-TW", "fr", "", 1, null]) assert.equal(readPreferences({ language: value }).settings.language, "auto");
});

async function loadPlugin(input, host) {
  obsidian.language = host;
  const plugin = new FolioCanvas();
  const commands = new Map();
  const removed = [];
  const ribbon = { label: "", setAttribute(name, value) { if (name === "aria-label") this.label = value; } };
  let updates = 0;
  const noop = () => {};
  Object.assign(plugin, {
    app: { workspace: { on: noop, getLeavesOfType: () => [] }, vault: { on: noop } },
    loadData: async () => input, saveData: async () => {},
    registerEvent: noop, registerView: noop,
    addSettingTab: (tab) => { tab.update = () => { updates++; }; },
    addCommand: (command) => { commands.set(command.id, command.name); },
    removeCommand: (id) => { removed.push(id); commands.delete(id); },
    addRibbonIcon: (_icon, title) => { ribbon.label = title; return ribbon; },
  });
  await plugin.onload();
  return { plugin, commands, removed, ribbon, updates: () => updates };
}

test("the plugin starts in Obsidian's language and renames commands, ribbon and settings when switched", async () => {
  try {
    const { plugin, commands, removed, ribbon, updates } = await loadPlugin(null, "zh-TW");
    assert.equal(language(), "zh");
    assert.equal(commands.get("open-board"), "打开当前画布");
    assert.equal(ribbon.label, "Folio Canvas：打开当前画布或新建");
    assert.deepEqual(removed, []);

    plugin.setPreference("language", "en");
    assert.equal(language(), "en");
    assert.deepEqual(removed, ["open-board", "new-board"]);
    assert.equal(commands.get("open-board"), "Open current canvas");
    assert.equal(commands.get("new-board"), "Create new canvas");
    assert.equal(ribbon.label, "Folio Canvas: open current canvas or create new");
    assert.equal(updates(), 1);

    plugin.setPreference("language", "auto");
    assert.equal(commands.get("open-board"), "打开当前画布");

    const english = await loadPlugin({ language: "en" }, "zh");
    assert.equal(language(), "en");
    assert.equal(english.commands.get("open-board"), "Open current canvas");
  } finally {
    obsidian.language = "en";
    setLanguage("en");
  }
});

test("counts, read-only diagnostics and creation defaults follow runtime language changes", (context) => {
  const { CanvasDocument } = require("../src/core/document.ts");
  const { cardFields } = require("../src/board/creation.ts");
  const { shortcutCommands } = require("../src/board/shortcuts.ts");
  const { newKanbanText } = require("../src/cards/kanban/model.ts");
  const { locale } = require("../src/i18n/index.ts");
  const { comparators } = require("../src/layout/arrange.ts");
  const { issue } = new CanvasDocument('{"nodes":[],"nodes":[]}');
  const command = shortcutCommands.find(item => item.id === "tool-note");
  context.after(() => setLanguage("en"));
  for (const lang of ["zh", "en", "zh"]) {
    setLanguage(lang);
    const zh = lang === "zh";
    assert.equal(t(issue.code, issue.params), zh ? "JSON 中存在重复字段：nodes" : "Duplicate JSON field: nodes");
    assert.equal(t("widget.more", { count: 1 }), zh ? "还有 1 项" : "1 more item");
    assert.equal(t("widget.more", { count: 3 }), zh ? "还有 3 项" : "3 more items");
    assert.equal(t("card.frameCount", { count: 1 }), zh ? "1 帧" : "1 frame");
    assert.equal(t("card.frameCount", { count: 2 }), zh ? "2 帧" : "2 frames");
    assert.equal(command.groupId, "tools");
    assert.equal(command.label, zh ? "文本" : "Note");
    assert.equal(cardFields({}, "group").label, zh ? "群组" : "Group");
    assert.equal(cardFields({}, "column").label, zh ? "容器" : "Container");
    assert.equal(cardFields({}, "mindmap").folio.mm.root.text, zh ? "中心主题" : "Central topic");
    assert.match(cardFields({}, "table").text, zh ? /列一.*列二/ : /Column 1.*Column 2/);
    assert.equal(newKanbanText(), zh ? "## 待办\n\n## 进行中\n\n## 已完成" : "## To do\n\n## In progress\n\n## Done");
    assert.equal(locale(), zh ? "zh-CN" : "en");
    assert.equal(comparators(locale()).compareNames({ text: "安" }, { text: "Z" }) < 0, zh);
  }
});
