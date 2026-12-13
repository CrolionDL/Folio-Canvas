const test = require("node:test");
const assert = require("node:assert/strict");
const { comboOf, commandFor, formatCombo, resolveShortcuts, scopeBindings } = require("../src/board/shortcuts.ts");

const press = (key, code, mods = {}) => ({ key, code, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...mods });

test("key presses become layout-independent combinations", () => {
  assert.equal(comboOf(press("t", "KeyT")), "T");
  assert.equal(comboOf(press("˜", "KeyN", { metaKey: true, altKey: true })), "Mod+Alt+N", "Option changed the letter");
  assert.equal(comboOf(press("!", "Digit1", { shiftKey: true })), "Shift+1");
  assert.equal(comboOf(press("=", "Equal", { ctrlKey: true })), "Mod+=");
  assert.equal(comboOf(press("ArrowLeft", "ArrowLeft", { metaKey: true })), "Mod+ArrowLeft");
  assert.equal(comboOf(press("Shift", "ShiftLeft", { shiftKey: true })), "", "a bare modifier is a combination");
});

test("user changes override defaults, and an empty string turns a key off", () => {
  const resolved = resolveShortcuts({ "tool-text": "Y", "tool-note": "" });
  assert.equal(commandFor("Y", resolved), "tool-text");
  assert.equal(commandFor("T", resolved), null, "the old key still runs the command");
  assert.equal(commandFor("N", resolved), null, "a cleared key still runs");
  assert.equal(commandFor("Mod+Alt+N", resolved), "by-name");
  assert.equal(resolveShortcuts({}).get("push-left"), "Mod+ArrowLeft");
});

test("combinations display per platform and reach the Scope only with modifiers", () => {
  assert.equal(formatCombo("Mod+Alt+N", true), "⌥⌘N");
  assert.equal(formatCombo("Mod+Shift+G", true), "⇧⌘G");
  assert.equal(formatCombo("Mod+ArrowLeft", false), "Ctrl+←");
  const pairs = scopeBindings(resolveShortcuts({}));
  assert.ok(pairs.some(([m, k]) => m.join() === "Mod,Alt" && k === "N"));
  assert.ok(!pairs.some(([m]) => m.length === 0), "bare letters went to the Scope");
});
