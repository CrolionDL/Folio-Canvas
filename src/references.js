"use strict";

const MARKDOWN_KINDS = new Set(["note", "text", "sticky", "callout", "table", "swatch"]);
const TICK = String.fromCharCode(96);

function canonicalPath(path, base = "") {
  if (typeof path !== "string" || !path || /[\\\0\r\n]/.test(path) || /^[a-z][\w+.-]*:/i.test(path)) return null;
  const parts = path.startsWith("/") || !base ? [] : base.split("/");
  for (const part of path.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (!parts.length) return null;
      parts.pop();
    } else {
      parts.push(part);
    }
  }
  return parts.join("/");
}

function parentPath(path) {
  return path?.slice(0, Math.max(0, path.lastIndexOf("/"))) ?? "";
}

function relativePath(from, to) {
  const base = from ? from.split("/") : [];
  const target = to.split("/");
  let shared = 0;
  while (shared < base.length && shared < target.length && base[shared] === target[shared]) shared++;
  return (shared === base.length ? "./" : "../".repeat(base.length - shared)) + target.slice(shared).join("/");
}

function isMarkdown(path) {
  return /\.md$/i.test(path);
}

function createRewrite(oldPath, newPath, { folder, sourcePath, resolve } = {}) {
  const old = canonicalPath(oldPath);
  const next = canonicalPath(newPath);
  if (!old || !next || old === next) return null;
  const isFolder = folder ?? (!/\.[^/]+$/.test(old) || oldPath.endsWith("/"));
  const mapPath = (path, from = old, to = next) => {
    if (path === from || (isFolder && path.startsWith(from + "/"))) return to + path.slice(from.length);
    return path;
  };
  const source = canonicalPath(sourcePath) ?? "";
  const beforeSource = mapPath(source, next, old);
  const fromDirectory = parentPath(beforeSource);
  const toDirectory = parentPath(source);

  function storedPath(path) {
    if (typeof path !== "string") return path;
    const split = path.indexOf("#");
    const value = split < 0 ? path : path.slice(0, split);
    const suffix = split < 0 ? "" : path.slice(split);
    const destination = mapPath(value);
    return destination === value ? path : destination + suffix;
  }

  function link(path) {
    const absolute = path.startsWith("/");
    const relative = /^\.\.?\//.test(path);
    const normalized = canonicalPath(path, relative ? fromDirectory : "");
    if (!normalized || (relative && !source)) return null;

    let prior;
    if (absolute || relative || normalized.includes("/")) {
      if (mapPath(normalized) !== normalized) prior = normalized;
      if (isMarkdown(old) && normalized === old.slice(0, -3)) prior = old;
    }
    if (!prior && !absolute && !relative && typeof resolve === "function") {
      const resolved = resolve(path, beforeSource);
      const full = canonicalPath(typeof resolved === "string" ? resolved : resolved?.path);
      if (full && mapPath(full) !== full) prior = full;
    }
    if (!prior && relative && fromDirectory !== toDirectory) prior = normalized;
    if (!prior) return null;

    const destination = mapPath(prior);
    const keepExtensionless = isMarkdown(prior) && !isMarkdown(path) && isMarkdown(destination);
    const representation = keepExtensionless ? destination.slice(0, -3) : destination;
    if (/[[\]#|]/.test(representation)) return null;
    let replacement = representation;
    if (relative || (!representation.includes("/") && toDirectory && !absolute)) {
      replacement = relativePath(toDirectory, representation);
    } else if (absolute) {
      replacement = "/" + representation;
    }
    return replacement === path ? null : { value: replacement, key: JSON.stringify([prior, destination]) };
  }

  return { storedPath, link };
}

function targetChange(raw, rewrite) {
  const split = raw.search(/[|#]/);
  const escapedPipe = split > 0 && raw[split] === "|" && raw[split - 1] === "\\";
  const index = escapedPipe ? split - 1 : split;
  const head = index < 0 ? raw : raw.slice(0, index);
  const target = head.trim();
  if (!target) return null;
  const replacement = rewrite(target);
  if (!replacement) return null;
  const start = head.indexOf(target);
  return {
    value: raw.slice(0, start) + replacement.value + raw.slice(start + target.length),
    key: replacement.key
  };
}

function inlineCodeEnd(text, start) {
  let end = start;
  while (text[end] === TICK) end++;
  let next = end;
  while ((next = text.indexOf(TICK, next)) >= 0) {
    let last = next;
    while (text[last] === TICK) last++;
    if (last - next === end - start) return last;
    next = last;
  }
  return end;
}

function literalEnd(text, start) {
  if (text[start] === TICK) return inlineCodeEnd(text, start);
  if (text.startsWith("<!--", start) || text.startsWith("%%", start)) {
    const html = text.startsWith("<!--", start);
    const closing = html ? "-->" : "%%";
    const end = text.indexOf(closing, start + (html ? 4 : 2));
    return end < 0 ? text.length : end + closing.length;
  }
  if (text[start] === "<") {
    const tag = /^<(\/?)([a-z][\w-]*)\b(?:[^<>"']|"[^"]*"|'[^']*')*>/i.exec(text.slice(start));
    if (!tag) return start;
    const end = start + tag[0].length;
    if (!tag[1] && /^(?:code|pre|script|style)$/i.test(tag[2]) && !tag[0].endsWith("/>")) {
      const close = new RegExp("</" + tag[2] + "\\s*>", "gi");
      close.lastIndex = end;
      const match = close.exec(text);
      return match ? match.index + match[0].length : text.length;
    }
    return end;
  }
  return start;
}

function rewriteInline(text, rewrite, keys, ranges) {
  let output = "";
  let last = 0;
  let block = 0;
  for (let i = 0; i < text.length;) {
    while (block < ranges.length && ranges[block].end <= i) block++;
    if (ranges[block]?.start <= i) {
      i = ranges[block].end;
      continue;
    }
    if (text[i] === "\\") {
      i += 2;
      continue;
    }
    const literal = literalEnd(text, i);
    if (literal > i) {
      i = literal;
      continue;
    }
    if (text.startsWith("[[", i)) {
      const link = /^\[\[([^\r\n]*?)\]\]/.exec(text.slice(i));
      if (link) {
        const change = !link[1].includes("[[") && targetChange(link[1], rewrite);
        if (change) {
          output += text.slice(last, i) + "[[" + change.value + "]]";
          last = i + link[0].length;
          keys.push(change.key);
        }
        i += link[0].length;
        continue;
      }
    }
    i++;
  }
  return output + text.slice(last);
}

function rewriteMarkdown(text, rewrite) {
  const keys = [];
  const ranges = [];
  let cursor = 0;
  let fence;
  for (const line of text.match(/[^\r\n]+(?:\r\n|\n|\r)?|\r\n|\n|\r/g) ?? []) {
    const body = line.replace(/^(?:[ \t]{0,3}>[ \t]?)+/, "");
    const marker = /^[ \t]*(?:(?:[-+*]|\d+[.)])[ \t]+)?(\x60{3,}|~{3,})([^\r\n]*)/.exec(body);
    const open = !fence && marker && (marker[1][0] !== TICK || !marker[2].includes(TICK));
    const closed = fence && marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim();
    const indented = /^(?: {4}| {0,3}\t)/.test(body);
    if (fence || open || indented) ranges.push({ start: cursor, end: cursor + line.length });
    if (open) fence = marker[1];
    else if (closed) fence = undefined;
    cursor += line.length;
  }
  const output = rewriteInline(text, rewrite, keys, ranges);
  return { output, keys };
}

function relinkText(node, rewrite) {
  if (node.folio?.kind && !MARKDOWN_KINDS.has(node.folio.kind)) return false;
  if (typeof node.text !== "string") return false;
  const markdown = rewriteMarkdown(node.text, rewrite);
  if (!markdown.keys.length) return false;
  node.text = markdown.output;
  return true;
}

function relink(data, oldPath, newPath, options) {
  const rewrite = createRewrite(oldPath, newPath, options);
  if (!rewrite || !Array.isArray(data?.nodes)) return false;
  let changed = false;
  for (const node of data.nodes) {
    if (node?.type === "text") {
      if (relinkText(node, rewrite.link)) changed = true;
      continue;
    }
    const key = node?.type === "file" ? "file" : node?.type === "group" ? "background" : null;
    if (!key || typeof node[key] !== "string") continue;
    const path = rewrite.storedPath(node[key]);
    if (path !== node[key]) {
      node[key] = path;
      changed = true;
    }
  }
  return changed;
}

module.exports = { relink };
