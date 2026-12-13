/** @typedef {import("./types").CanvasData} CanvasData */
/** @typedef {import("./types").CanvasNode} CanvasNode */

/**
 * A rewritten link: the replacement text plus a stable key for the
 * (prior target, destination) pair, so repeated renames stay consistent.
 * @typedef {object} LinkChange
 * @property {string} value
 * @property {string} key
 */

/**
 * Rewrites one link target found in Markdown source. Returns null to leave the
 * target untouched.
 * @typedef {(target: string) => LinkChange | null} LinkRewriter
 */

/**
 * A half-open character range in the Markdown source that must not be scanned
 * for links (code fences, indented blocks, HTML literals).
 * @typedef {object} LiteralRange
 * @property {number} start
 * @property {number} end
 */

/**
 * Options for {@link createRewrite}.
 * @typedef {object} RewriteOptions
 * @property {boolean} [folder] Whether the renamed path is a folder.
 * @property {string} [sourcePath] Path of the canvas file being rewritten.
 * @property {(path: string, sourcePath: string) => string | { path?: string } | null | undefined} [resolve]
 * Resolves a basename in the vault, for links without an explicit path.
 */

/**
 * The pair of rewriters built from one rename: `storedPath` adjusts stored file
 * paths, `link` adjusts `[[...]]` link targets.
 * @typedef {object} PathRewrite
 * @property {(path: string) => string} storedPath
 * @property {LinkRewriter} link
 */

const MARKDOWN_KINDS = new Set(["note", "text", "sticky", "callout", "table", "swatch"]);
const TICK = String.fromCharCode(96);

/**
 * Normalizes a vault-relative path, resolving `.` and `..` against `base`.
 * Returns null for URLs, absolute system paths and malformed input.
 * @param {unknown} path
 * @param {string} [base]
 * @returns {string | null}
 */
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

/**
 * @param {string} path
 * @returns {string}
 */
function parentPath(path) {
  return path?.slice(0, Math.max(0, path.lastIndexOf("/"))) ?? "";
}

/**
 * @param {string} from
 * @param {string} to
 * @returns {string}
 */
function relativePath(from, to) {
  const base = from ? from.split("/") : [];
  const target = to.split("/");
  let shared = 0;
  while (shared < base.length && shared < target.length && base[shared] === target[shared]) shared++;
  return (shared === base.length ? "./" : "../".repeat(base.length - shared)) + target.slice(shared).join("/");
}

/**
 * @param {string} path
 * @returns {boolean}
 */
function isMarkdown(path) {
  return /\.md$/i.test(path);
}

/**
 * Builds the rewriters for one rename or move of a file or folder.
 * @param {string} oldPath
 * @param {string} newPath
 * @param {RewriteOptions} [options]
 * @returns {PathRewrite | null}
 */
function createRewrite(oldPath, newPath, { folder, sourcePath, resolve } = {}) {
  const old = canonicalPath(oldPath);
  const next = canonicalPath(newPath);
  if (!old || !next || old === next) return null;
  const isFolder = folder ?? (!/\.[^/]+$/.test(old) || oldPath.endsWith("/"));
  /** @type {(path: string, from?: string, to?: string) => string} */
  const mapPath = (path, from = old, to = next) => {
    if (path === from || (isFolder && path.startsWith(from + "/"))) return to + path.slice(from.length);
    return path;
  };
  const source = canonicalPath(sourcePath) ?? "";
  const beforeSource = mapPath(source, next, old);
  const fromDirectory = parentPath(beforeSource);
  const toDirectory = parentPath(source);

  /**
   * Adjusts a stored path (a card's `file` or `background`), keeping any
   * `#heading` or `|alias` suffix. Non-strings pass through unchanged.
   * @param {string} path
   * @returns {string}
   */
  function storedPath(path) {
    if (typeof path !== "string") return path;
    const split = path.indexOf("#");
    const value = split < 0 ? path : path.slice(0, split);
    const suffix = split < 0 ? "" : path.slice(split);
    const destination = mapPath(value);
    return destination === value ? path : destination + suffix;
  }

  /**
   * Rewrites one `[[...]]` link target, choosing the representation (relative,
   * absolute or basename) that keeps working from the canvas file's location.
   * @param {string} path
   * @returns {LinkChange | null}
   */
  function link(path) {
    const absolute = path.startsWith("/");
    const relative = /^\.\.?\//.test(path);
    const normalized = canonicalPath(path, relative ? fromDirectory : "");
    if (!normalized || (relative && !source)) return null;

    /** @type {string | undefined} */
    let prior;
    if (absolute || relative || normalized.includes("/")) {
      if (mapPath(normalized) !== normalized) prior = normalized;
      if (old && isMarkdown(old) && normalized === old.slice(0, -3)) prior = old;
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

/**
 * Applies `rewrite` to the target of one `[[...]]` inner text, preserving the
 * alias and escaping around it.
 * @param {string} raw
 * @param {LinkRewriter} rewrite
 * @returns {LinkChange | null}
 */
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

/**
 * End offset just past the inline-code span starting at `start`.
 * @param {string} text
 * @param {number} start
 * @returns {number}
 */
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

/**
 * End offset just past the literal starting at `start` (inline code, comment,
 * HTML tag or raw block), or `start` when the position begins ordinary text.
 * @param {string} text
 * @param {number} start
 * @returns {number}
 */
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

/**
 * Rewrites every `[[...]]` link in `text` outside the protected `ranges`,
 * appending each applied change's key to `keys`.
 * @param {string} text
 * @param {LinkRewriter} rewrite
 * @param {string[]} keys
 * @param {LiteralRange[]} ranges
 * @returns {string}
 */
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

/**
 * Rewrites links in one Markdown document, skipping fenced, indented and HTML
 * literal ranges so links inside code stay untouched.
 * @param {string} text
 * @param {LinkRewriter} rewrite
 * @returns {{ output: string, keys: string[] }}
 */
function rewriteMarkdown(text, rewrite) {
  /** @type {string[]} */
  const keys = [];
  /** @type {LiteralRange[]} */
  const ranges = [];
  let cursor = 0;
  /** @type {string | undefined} */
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

/**
 * Rewrites links inside one text-like card's Markdown body. Returns whether the
 * card text changed. Non-Markdown cards and missing text are left alone.
 * @param {CanvasNode} node
 * @param {LinkRewriter} rewrite
 * @returns {boolean}
 */
function relinkText(node, rewrite) {
  if (node.folio?.kind && !MARKDOWN_KINDS.has(node.folio.kind)) return false;
  if (typeof node.text !== "string") return false;
  const markdown = rewriteMarkdown(node.text, rewrite);
  if (!markdown.keys.length) return false;
  node.text = markdown.output;
  return true;
}

/**
 * Updates every reference to `oldPath` in the parsed canvas `data`: Markdown
 * link targets in text-like cards and stored `file`/`background` paths on the
 * other cards. Returns whether anything changed.
 * @param {CanvasData} data
 * @param {string} oldPath
 * @param {string} newPath
 * @param {RewriteOptions} [options]
 * @returns {boolean}
 */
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

export { relink };
