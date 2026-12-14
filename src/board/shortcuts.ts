import { t, type MessageKey } from "../i18n/index.ts";
import type { Modifier } from "obsidian";
// Board shortcuts the settings can change: each command has a default key combination, written
// as "Mod+Alt+N" (Mod is Cmd on macOS, Ctrl elsewhere). An empty string turns a command's key off.
// Undo, redo, select all, arrows, Delete, Enter, Escape and Space stay fixed.

const groupNames = { tools: "board.tools", editing: "board.editingAndView", arrange: "board.arrange" } as const;

function shortcut(id: string, groupId: keyof typeof groupNames, label: MessageKey, key: string) {
  return {
    id, groupId, key,
    get group() { return t(groupNames[groupId]); },
    get label() { return t(label); },
  };
}

import { Platform } from "obsidian";

const shortcutCommands = [
  shortcut("tool-select", "tools", "board.select", "V"),
  shortcut("tool-note", "tools", "board.note", "T"),
  shortcut("tool-text", "tools", "board.text", ""),
  shortcut("tool-sticky", "tools", "board.stickyNote", "S"),
  shortcut("tool-callout", "tools", "board.callout", "C"),
  shortcut("tool-table", "tools", "board.table", "R"),
  shortcut("tool-mindmap", "tools", "board.mindMap", "M"),
  shortcut("tool-kanban", "tools", "board.kanban", "K"),
  shortcut("tool-calendar", "tools", "board.calendar", "D"),
  shortcut("tool-column", "tools", "board.container", "U"),
  shortcut("tool-swatch", "tools", "board.colorSwatch", "I"),
  shortcut("tool-group", "tools", "board.group", "G"),
  shortcut("tool-connect", "tools", "board.connection", "L"),
  shortcut("tool-pen", "tools", "board.pen", "P"),
  shortcut("duplicate", "editing", "board.duplicate", "Mod+D"),
  shortcut("group", "editing", "board.createGroup", "Mod+G"),
  shortcut("ungroup", "editing", "board.ungroup", "Mod+Shift+G"),
  shortcut("search", "editing", "board.searchCanvas", "Mod+F"),
  shortcut("zoom-in", "editing", "board.zoomIn", "Mod+="),
  shortcut("zoom-out", "editing", "board.zoomOut", "Mod+-"),
  shortcut("zoom-reset", "editing", "board.zoomTo100", "Mod+0"),
  shortcut("fit", "editing", "board.fitCanvas", "Shift+1"),
  shortcut("fit-selection", "editing", "board.fitSelection", "Shift+2"),
  shortcut("fit-content", "editing", "board.fitCardsToContent", "Mod+Alt+F"),
  shortcut("by-name", "arrange", "board.arrangeByName", "Mod+Alt+N"),
  shortcut("by-added", "arrange", "board.arrangeByOrderAdded", "Mod+Alt+A"),
  shortcut("by-path", "arrange", "board.arrangeByPath", "Mod+Alt+D"),
  shortcut("random", "arrange", "board.shuffle", "Mod+Alt+R"),
  shortcut("stack", "arrange", "board.stack", "Mod+Alt+S"),
  shortcut("push-left", "arrange", "board.pushLeft", "Mod+ArrowLeft"),
  shortcut("push-right", "arrange", "board.pushRight", "Mod+ArrowRight"),
  shortcut("push-up", "arrange", "board.pushUp", "Mod+ArrowUp"),
  shortcut("push-down", "arrange", "board.pushDown", "Mod+ArrowDown"),
];

const MODIFIERS: readonly string[] = ["Mod", "Alt", "Shift"];
const codeKeys: Record<string, string> = { Equal: "=", Minus: "-", BracketLeft: "[", BracketRight: "]", Semicolon: ";", Quote: "'",
  Comma: ",", Period: ".", Slash: "/", Backslash: "\\", Backquote: "`" };

/** The character a physical letter or digit key prints ("KeyQ" → "Q", "Digit7" → "7"), or "". */
function physicalKey(code: string): string {
  const tail = code.charAt(code.length - 1);
  if (code.length === 4 && code.startsWith("Key") && tail >= "A" && tail <= "Z") return tail;
  if (code.length === 6 && code.startsWith("Digit") && tail >= "0" && tail <= "9") return tail;
  return Object.hasOwn(codeKeys, code) ? codeKeys[code] : "";
}

/** A key known by name (arrows, F-keys, Enter, …) as is, or a typed character in upper case. */
function namedKey(name: unknown): string {
  if (typeof name !== "string" || !name) return "";
  if (/^Arrow|^F\d+$|^(Home|End|PageUp|PageDown|Tab|Backspace|Delete|Enter|Escape)$/.test(name)) return name;
  if (name.length !== 1) return "";
  return name === "+" ? "=" : name.toUpperCase();
}

/**
 * The combination a key press stands for, or "" for a bare modifier. Letters and digits come from
 * the physical key, so Option on macOS and keyboard layouts do not change them.
 */
function comboOf(e: KeyboardEvent): string {
  const key = physicalKey(e.code || "") || namedKey(e.key);
  if (!key || ["Meta", "Control", "Alt", "Shift"].includes(e.key)) return "";
  const parts = [];
  if (e.metaKey || e.ctrlKey) parts.push("Mod");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  return [...parts, key].join("+");
}

/** Every command's combination after the user's changes (`overrides`: id → combo, "" for none). */
function resolveShortcuts(overrides: Record<string, string> = {}): Map<string, string> {
  const map: Map<string, string> = new Map();
  for (const command of shortcutCommands) {
    const own = overrides && Object.hasOwn(overrides, command.id) ? overrides[command.id] : command.key;
    map.set(command.id, typeof own === "string" ? own : command.key);
  }
  return map;
}

/** The command a combination runs, if any. */
function commandFor(combo: string, resolved: Map<string, string>): string | null {
  if (!combo) return null;
  for (const [id, own] of resolved) if (own && own === combo) return id;
  return null;
}

/** Whether Obsidian runs on macOS. */
const isMac = () => !!Platform?.isMacOS;

/** A combination for display: ⌥⌘N on macOS, Ctrl+Alt+N elsewhere. */
function formatCombo(combo: string, mac: boolean = isMac()): string {
  if (!combo) return "";
  const parts = combo.split("+");
  const key = parts.pop() || "+";
  const arrows: Record<string, string> = { ArrowLeft: "←", ArrowRight: "→", ArrowUp: "↑", ArrowDown: "↓" };
  const shown = arrows[key] || key;
  if (mac) {
    const marks: Record<string, string> = { Shift: "⇧", Alt: "⌥", Mod: "⌘" };
    return ["Alt", "Shift", "Mod"].filter((m) => parts.includes(m)).map((m) => marks[m]).join("") + shown;
  }
  return [...parts.map((m) => (m === "Mod" ? "Ctrl" : m)), shown].join("+");
}

/** [modifiers, key] pairs for Obsidian's Scope, for every combination that uses a modifier. */
function scopeBindings(resolved: Map<string, string>): Array<[Modifier[], string]> {
  const pairs: Array<[Modifier[], string]> = [];
  for (const combo of resolved.values()) {
    if (!combo) continue;
    const parts = combo.split("+");
    const key = parts.pop();
    if (!parts.length || key === undefined) continue;
    pairs.push([parts.filter((m): m is Modifier => MODIFIERS.includes(m)), key]);
  }
  return pairs;
}

export { comboOf, commandFor, formatCombo, resolveShortcuts, scopeBindings, shortcutCommands };
