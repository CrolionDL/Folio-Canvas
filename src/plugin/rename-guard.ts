import type { Vault } from "obsidian";
import type { CanvasData, CanvasNode } from "../types/canvas.ts";

interface Move {
  from: string;
  to: string;
  folder: boolean;
}

function matches(path: string, target: string, folder: boolean) {
  return path === target || (folder && path.startsWith(target + "/"));
}

function linkNames(path: string) {
  const base = path.split("/").at(-1) ?? path;
  return new Set([path, base, path.replace(/\.md$/i, ""), base.replace(/\.md$/i, "")]);
}

// The native index can still point at the pre-move text. Replay its
// old ranges against the new text, including offsets of subsequent embeds.
function staleLinkPass(from: string, to: string, moves: Move[]) {
  const wiki = /!?\[\[([^#|\]\n]+)([#|][^\]\n]*)?\]\]/g;
  for (const move of moves) {
    const after = to.matchAll(wiki);
    let shift = 0, cursor = 0;
    const parts: string[] = [];
    for (const a of from.matchAll(wiki)) {
      const b = after.next().value;
      if (!b || a[2] !== b[2] || a[0].startsWith("!") !== b[0].startsWith("!")) break;
      if (a[0] === b[0]) continue;
      const path = a[1];
      const root = !move.folder && move.to.endsWith(".md") && path === move.to.slice(0,-3)
        ? move.to.slice(0,-3) : move.to;
      if (!matches(path,root,move.folder) || !linkNames(path).has(b[1])) break;
      const start = a.index + shift;
      const oldRoot = root === move.to ? move.from : move.from.replace(/\.md$/, "");
      shift += oldRoot.length - root.length;
      parts.push(from.slice(cursor,start), b[0]);
      cursor = a.index + a[0].length + shift;
    }
    if (shift && parts.join("") + from.slice(cursor) === to) return true;
  }
  return false;
}

// Compare whole links, not just the presence of a recently renamed file.
// Never treat a new alias, unrelated link or prose change as a duplicate.
function linkOnlyEdit(from: string, to: string, moves: Move[], source: string) {
  const wiki = /\[\[([^#|\]\n]+)([#|][^\]\n]*)?\]\]/g;
  const movedCanvas = moves.some(m => matches(source, m.to, m.folder));
  const after = to.matchAll(wiki);
  let left = 0, right = 0, changed = false;
  for (const a of from.matchAll(wiki)) {
    const b = after.next().value;
    if (!b || from.slice(left, a.index) !== to.slice(right, b.index) || a[2] !== b[2]) return false;
    if (a[1] !== b[1]) {
      const oldName = a[1].trim(), newName = b[1].trim();
      const relative = movedCanvas && /^\.\.?\//.test(oldName) &&
        oldName.split("/").at(-1) === newName.split("/").at(-1);
      if (!relative && !moves.some(m => {
        if (!m.folder) return linkNames(m.to).has(newName) &&
          (linkNames(m.from).has(oldName) || linkNames(m.to).has(oldName));
        const root = [m.from, m.to].find(path => oldName.startsWith(path + "/"));
        return root !== undefined && linkNames(m.to + oldName.slice(root.length)).has(newName);
      })) return false;
      changed = true;
    }
    left = a.index + a[0].length;
    right = b.index + b[0].length;
    // Stale offsets can swallow the opening of the next link or repeat the
    // end of the replaced link. Only accept a literal, broken suffix.
    if (changed) {
      const rest = to.slice(right);
      if (rest && !rest.includes("[[") && (rest.includes("]]") || rest.startsWith("]")) &&
          (from.slice(left).endsWith(rest) && from.slice(left, from.length - rest.length).includes("[[") ||
           rest.endsWith(from.slice(left)) && a[0].endsWith(rest.slice(0, rest.length - (from.length - left))))) return true;
    }
  }
  return changed && from.slice(left) === to.slice(right);
}

// Obsidian 1.15 rewrites the entire JSON when updating indexed Canvas links.
// Deduplicate only its compact tab-indented link pass, never a mixed edit.
export function duplicateLinkPass(raw: string, proposed: string, moves: Move[], source: string, indexed = true) {
  if (typeof proposed !== "string" || raw === proposed || !proposed.startsWith('{\n\t"') || !proposed.includes('"nodes":[')) return false;
  let before: CanvasData, after: CanvasData;
  try {
    before = JSON.parse(raw) as CanvasData;
    after = JSON.parse(proposed) as CanvasData;
  } catch { return false; }
  if (!Array.isArray(before?.nodes) || !Array.isArray(after?.nodes) || before.nodes.length !== after.nodes.length) return false;
  let affected = false;
  for (const [i,node] of before.nodes.entries()) {
    const other: CanvasNode = after.nodes[i];
    if (!node || !other || node.id !== other.id || node.type !== other.type) return false;
    const key = node.type === "file" ? "file" : node.type === "group" ? "background" : node.type === "text" ? "text" : null;
    if (!key) continue;
    const from = node[key], to = other[key];
    if (typeof from !== "string" || typeof to !== "string") continue;
    if (from === to) {
      if (key !== "text" && moves.some(m => matches(from,m.to,m.folder))) affected = true;
      continue;
    }
    if (key === "text") {
      if (!indexed || (!linkOnlyEdit(from, to, moves, source) && !staleLinkPass(from, to, moves))) return false;
    } else if (!moves.some(m => matches(from,m.from,m.folder) && to === m.to + from.slice(m.from.length))) return false;
    affected = true;
    other[key] = from;
  }
  return affected && JSON.stringify(before) === JSON.stringify(after);
}

export function renameGuard(vault: Vault) {
  let moves: Move[] = [];
  let timer: number | undefined;
  let restore: (() => void) | undefined;
  function clear() {
    if (timer !== undefined) window.clearTimeout(timer);
    timer = undefined;
    moves = [];
    restore?.();
    restore = undefined;
  }
  function track(from: string, to: string, folder: boolean) {
    moves.push({from,to,folder});
    if (timer !== undefined) window.clearTimeout(timer);
    timer = window.setTimeout(clear, 3000);
    if (restore) return;
    if (typeof vault.process !== "function") return;
    const original = vault.process.bind(vault);
    const previous = Object.getOwnPropertyDescriptor(vault,"process");
    let enabled = true;
    const guarded: Vault["process"] = async (file, transform, options) => {
      if (!enabled || file.extension !== "canvas") return original(file,transform,options);
      // 1.15 has separate paths for indexed links and deferred native
      // attachment maintenance. Only the named updater can change card text.
      // Unknown callers (including Folio saves) keep their own write semantics.
      const caller = new Error().stack?.split("\n")[2] ?? "";
      const indexed = /\.applyUpdates \(app:\/\/obsidian\.md\/app\.js:/.test(caller);
      if (!indexed && !/at app:\/\/obsidian\.md\/app\.js:/.test(caller))
        return original(file,transform,options);
      const skip = Error("duplicate Canvas link update");
      let unchanged = "";
      try {
        return await original(file,raw => {
          const proposed = transform(raw);
          if (enabled && duplicateLinkPass(raw, proposed, moves, file.path, indexed)) {
            unchanged = raw;
            throw skip;
          }
          return proposed;
        }, options);
      } catch (error) {
        if (error !== skip) throw error;
        return unchanged;
      }
    };
    // Do not prevent the normal rename handler on a read-only host object.
    if (!Reflect.set(vault, "process", guarded)) return;
    restore = () => {
      enabled = false;
      if (vault.process !== guarded) return;
      if (previous) Object.defineProperty(vault,"process",previous);
      else Reflect.deleteProperty(vault,"process");
    };
  }
  return { track, clear };
}
