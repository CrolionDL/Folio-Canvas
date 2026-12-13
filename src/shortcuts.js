// Board shortcuts the settings can change: each command has a default key combination, written
// as "Mod+Alt+N" (Mod is Cmd on macOS, Ctrl elsewhere). An empty string turns a command's key off.
// Undo, redo, select all, arrows, Delete, Enter, Escape and Space stay fixed.

const shortcutCommands = [
  { id: "tool-select", group: "工具", label: "选择", key: "V" },
  { id: "tool-note", group: "工具", label: "文本", key: "T" },
  { id: "tool-text", group: "工具", label: "无框文字", key: "" },
  { id: "tool-sticky", group: "工具", label: "便签", key: "S" },
  { id: "tool-callout", group: "工具", label: "提示框", key: "C" },
  { id: "tool-table", group: "工具", label: "表格", key: "R" },
  { id: "tool-mindmap", group: "工具", label: "脑图", key: "M" },
  { id: "tool-kanban", group: "工具", label: "看板", key: "K" },
  { id: "tool-calendar", group: "工具", label: "日历", key: "D" },
  { id: "tool-column", group: "工具", label: "容器", key: "U" },
  { id: "tool-swatch", group: "工具", label: "色卡", key: "I" },
  { id: "tool-group", group: "工具", label: "群组", key: "G" },
  { id: "tool-connect", group: "工具", label: "连线", key: "L" },
  { id: "tool-pen", group: "工具", label: "画笔", key: "P" },
  { id: "duplicate", group: "编辑与视图", label: "建副本", key: "Mod+D" },
  { id: "group", group: "编辑与视图", label: "建组", key: "Mod+G" },
  { id: "ungroup", group: "编辑与视图", label: "解组", key: "Mod+Shift+G" },
  { id: "search", group: "编辑与视图", label: "搜索画布", key: "Mod+F" },
  { id: "zoom-in", group: "编辑与视图", label: "放大", key: "Mod+=" },
  { id: "zoom-out", group: "编辑与视图", label: "缩小", key: "Mod+-" },
  { id: "zoom-reset", group: "编辑与视图", label: "缩放至 100%", key: "Mod+0" },
  { id: "fit", group: "编辑与视图", label: "适应画布", key: "Shift+1" },
  { id: "fit-selection", group: "编辑与视图", label: "缩放到选区", key: "Shift+2" },
  { id: "fit-content", group: "编辑与视图", label: "卡片适应内容大小", key: "Mod+Alt+F" },
  { id: "by-name", group: "排列", label: "按名称排列", key: "Mod+Alt+N" },
  { id: "by-added", group: "排列", label: "按加入顺序排列", key: "Mod+Alt+A" },
  { id: "by-path", group: "排列", label: "按路径排列", key: "Mod+Alt+D" },
  { id: "random", group: "排列", label: "随机排列", key: "Mod+Alt+R" },
  { id: "stack", group: "排列", label: "堆叠", key: "Mod+Alt+S" },
  { id: "push-left", group: "排列", label: "向左推齐", key: "Mod+ArrowLeft" },
  { id: "push-right", group: "排列", label: "向右推齐", key: "Mod+ArrowRight" },
  { id: "push-up", group: "排列", label: "向上推齐", key: "Mod+ArrowUp" },
  { id: "push-down", group: "排列", label: "向下推齐", key: "Mod+ArrowDown" },
];

const MODIFIERS = ["Mod", "Alt", "Shift"];
const codeKeys = { Equal: "=", Minus: "-", BracketLeft: "[", BracketRight: "]", Semicolon: ";", Quote: "'",
  Comma: ",", Period: ".", Slash: "/", Backslash: "\\", Backquote: "`" };

/** The character a physical letter or digit key prints ("KeyQ" → "Q", "Digit7" → "7"), or "". */
function physicalKey(code) {
  const tail = code.charAt(code.length - 1);
  if (code.length === 4 && code.startsWith("Key") && tail >= "A" && tail <= "Z") return tail;
  if (code.length === 6 && code.startsWith("Digit") && tail >= "0" && tail <= "9") return tail;
  return Object.hasOwn(codeKeys, code) ? codeKeys[code] : "";
}

/** A key known by name (arrows, F-keys, Enter, …) as is, or a typed character in upper case. */
function namedKey(name) {
  if (typeof name !== "string" || !name) return "";
  if (/^Arrow|^F\d+$|^(Home|End|PageUp|PageDown|Tab|Backspace|Delete|Enter|Escape)$/.test(name)) return name;
  if (name.length !== 1) return "";
  return name === "+" ? "=" : name.toUpperCase();
}

/**
 * The combination a key press stands for, or "" for a bare modifier. Letters and digits come from
 * the physical key, so Option on macOS and keyboard layouts do not change them.
 */
function comboOf(e) {
  const key = physicalKey(e.code || "") || namedKey(e.key);
  if (!key || ["Meta", "Control", "Alt", "Shift"].includes(e.key)) return "";
  const parts = [];
  if (e.metaKey || e.ctrlKey) parts.push("Mod");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  return [...parts, key].join("+");
}

/** Every command's combination after the user's changes (`overrides`: id → combo, "" for none). */
function resolveShortcuts(overrides = {}) {
  const map = new Map();
  for (const command of shortcutCommands) {
    const own = overrides && Object.hasOwn(overrides, command.id) ? overrides[command.id] : command.key;
    map.set(command.id, typeof own === "string" ? own : command.key);
  }
  return map;
}

/** The command a combination runs, if any. */
function commandFor(combo, resolved) {
  if (!combo) return null;
  for (const [id, own] of resolved) if (own && own === combo) return id;
  return null;
}

/** Whether Obsidian runs on macOS. Loaded lazily so the module still runs outside Obsidian. */
const isMac = () => {
  try {
    return !!require("obsidian").Platform?.isMacOS;
  } catch {
    return false;
  }
};

/** A combination for display: ⌥⌘N on macOS, Ctrl+Alt+N elsewhere. */
function formatCombo(combo, mac = isMac()) {
  if (!combo) return "";
  const parts = combo.split("+");
  const key = parts.pop() || "+";
  const arrows = { ArrowLeft: "←", ArrowRight: "→", ArrowUp: "↑", ArrowDown: "↓" };
  const shown = arrows[key] || key;
  if (mac) {
    const marks = { Shift: "⇧", Alt: "⌥", Mod: "⌘" };
    return ["Alt", "Shift", "Mod"].filter((m) => parts.includes(m)).map((m) => marks[m]).join("") + shown;
  }
  return [...parts.map((m) => (m === "Mod" ? "Ctrl" : m)), shown].join("+");
}

/** [modifiers, key] pairs for Obsidian's Scope, for every combination that uses a modifier. */
function scopeBindings(resolved) {
  const pairs = [];
  for (const combo of resolved.values()) {
    if (!combo) continue;
    const parts = combo.split("+");
    const key = parts.pop();
    if (!parts.length) continue;
    pairs.push([parts.filter((m) => MODIFIERS.includes(m)), key]);
  }
  return pairs;
}

module.exports = { comboOf, commandFor, formatCombo, resolveShortcuts, scopeBindings, shortcutCommands };
