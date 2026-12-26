import type { CanvasData, CanvasNode } from "../types/canvas.ts";

/**
 * A rewritten link: the replacement text plus a stable key for the
 * (prior target, destination) pair, so repeated renames stay consistent.
 */
interface LinkChange {
  value: string;
  key: string;
}

/**
 * Rewrites one link target found in Markdown source. Returns null to leave the
 * target untouched.
 */
type LinkRewriter = (target: string) => LinkChange | null;

/**
 * A half-open character range in the Markdown source that must not be scanned
 * for links (code fences, indented blocks, HTML literals).
 */
interface LiteralRange {
  start: number;
  end: number;
}

/** Options for {@link createRewrite}. */
interface RewriteOptions {
  folder?: boolean; // Whether the renamed path is a folder.
  sourcePath?: string; // Path of the canvas file being rewritten.
  resolve?: (path: string, sourcePath: string) => string | { path?: string } | null | undefined; // Resolves a basename in the vault, for links without an explicit path.
}

/**
 * The pair of rewriters built from one rename: `storedPath` adjusts stored file
 * paths, `link` adjusts `[[...]]` link targets.
 */
interface PathRewrite {
  storedPath: (path: string) => string;
  link: LinkRewriter;
  scope?: string; // Canvases with the same scope get the same link answers.
}

const MARKDOWN_KINDS = new Set(["note", "text", "sticky", "callout", "table", "swatch"]);
const TICK = String.fromCharCode(96);

/**
 * Normalizes a vault-relative path, resolving `.` and `..` against `base`.
 * Returns null for URLs, absolute system paths and malformed input.
 */
function canonicalPath(path: unknown, base: string = ""): string | null {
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

function parentPath(path: string): string {
  return path?.slice(0, Math.max(0, path.lastIndexOf("/"))) ?? "";
}

function relativePath(from: string, to: string): string {
  const base = from ? from.split("/") : [];
  const target = to.split("/");
  let shared = 0;
  while (shared < base.length && shared < target.length && base[shared] === target[shared]) shared++;
  return (shared === base.length ? "./" : "../".repeat(base.length - shared)) + target.slice(shared).join("/");
}

function isMarkdown(path: string): boolean {
  return /\.md$/i.test(path);
}

/** Builds the rewriters for one rename or move of a file or folder. */
function createRewrite(oldPath: string, newPath: string, { folder, sourcePath, resolve }: RewriteOptions = {}): PathRewrite | null {
  const old = canonicalPath(oldPath);
  const next = canonicalPath(newPath);
  if (!old || !next || old === next) return null;
  const isFolder = folder ?? (!/\.[^/]+$/.test(old) || oldPath.endsWith("/"));
  const mapPath: (path: string, from?: string, to?: string) => string = (path, from = old, to = next) => {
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
   */
  function storedPath(path: string): string {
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
   */
  function link(path: string): LinkChange | null {
    const absolute = path.startsWith("/");
    const relative = /^\.\.?\//.test(path);
    const normalized = canonicalPath(path, relative ? fromDirectory : "");
    if (!normalized || (relative && !source)) return null;

    let prior: string | undefined;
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

  // Links resolve against the canvas folder, or its old folder when the rename moves the canvas.
  const scope = (source ? "" : "!") + (beforeSource === source ? toDirectory : "@" + source);
  return { storedPath, link, scope };
}

/**
 * Applies `rewrite` to the target of one `[[...]]` inner text, preserving the
 * alias and escaping around it.
 */
function targetChange(raw: string, rewrite: LinkRewriter): LinkChange | null {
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

/** End offset just past the inline-code span starting at `start`. */
function inlineCodeEnd(text: string, start: number): number {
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
 */
function literalEnd(text: string, start: number): number {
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
 */
function rewriteInline(text: string, rewrite: LinkRewriter, keys: string[], ranges: LiteralRange[]): string {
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
 */
function rewriteMarkdown(text: string, rewrite: LinkRewriter): { output: string, keys: string[] } {
  const keys: string[] = [];
  const ranges: LiteralRange[] = [];
  let cursor = 0;
  let fence: string | undefined;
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
 */
function relinkText(node: CanvasNode, rewrite: LinkRewriter): boolean {
  if (node.folio?.kind && !MARKDOWN_KINDS.has(node.folio.kind)) return false;
  if (typeof node.text !== "string") return false;
  const markdown = rewriteMarkdown(node.text, rewrite);
  if (!markdown.keys.length) return false;
  node.text = markdown.output;
  return true;
}

/**
 * Applies `rewrite` to every reference in the parsed canvas `data`: Markdown link
 * targets in text-like cards, calendar day pictures, link covers, and stored `file`/`background`
 * paths on the other cards. Returns whether anything changed.
 */
function applyRewrite(data: CanvasData, rewrite: PathRewrite): boolean {
  if (!Array.isArray(data?.nodes)) return false;
  let changed = false;
  for (const node of data.nodes) {
    if (node?.type === "text") {
      if (node.folio?.kind === "calendar" && node.folio.days && !Array.isArray(node.folio.days)) {
        for (const [date, day] of Object.entries(node.folio.days)) {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || typeof day?.image !== "string") continue;
          const image = rewrite.storedPath(day.image);
          if (image !== day.image) {
            day.image = image;
            changed = true;
          }
        }
      }
      if (relinkText(node, rewrite.link)) changed = true;
      continue;
    }
    const preview = node?.type === "link" ? node.folio?.preview : null;
    if (typeof preview?.cover === "string") {
      const cover = rewrite.storedPath(preview.cover);
      if (cover !== preview.cover) {
        preview.cover = cover;
        changed = true;
      }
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

/**
 * Updates every reference to `oldPath` in the parsed canvas `data`: Markdown
 * link targets in text-like cards and stored `file`/`background` paths on the
 * other cards. Returns whether anything changed.
 */
function relink(data: CanvasData, oldPath: string, newPath: string, options?: RewriteOptions): boolean {
  const rewrite = createRewrite(oldPath, newPath, options);
  return !!rewrite && applyRewrite(data, rewrite);
}

/**
 * What relink looks at in one canvas: the stored paths and the link targets it would
 * offer a rewrite, each once. Collected by the same walk, so nothing else can change.
 */
interface References {
  paths: string[];
  links: string[];
}

const NO_REFERENCES: References = { paths: [], links: [] };

function collectReferences(data: CanvasData): References {
  const paths = new Set<string>(), links = new Set<string>();
  applyRewrite(data, {
    storedPath: (path) => { paths.add(path); return path; },
    link: (target) => { links.add(target); return null; },
  });
  return { paths: [...paths], links: [...links] };
}

/**
 * The references in the canvas stored as `source`, or null when the text does not parse:
 * CanvasDocument parses the same text first and never writes it.
 */
function readReferences(source: string): References | null {
  let data: CanvasData;
  try {
    data = JSON.parse(source) as CanvasData;
  } catch {
    return null;
  }
  return collectReferences(data);
}

/**
 * Answers, for one rename, whether relink would change a canvas with the given references
 * at `sourcePath`: exactly relink's answer on the parsed canvas, without its text. Answers
 * are shared between canvases in a folder the rename does not move, so `resolve` must not
 * depend on the source path it is given.
 */
function renameTest(oldPath: string, newPath: string, options: Omit<RewriteOptions, "sourcePath"> = {}) {
  const pathAnswers = new Map<string, boolean>();
  const linkAnswers = new Map<string | undefined, Map<string, boolean>>();
  // A rewrite reads its canvas's path only for the folder links resolve against, unless the
  // rename moved the canvas itself: canvases in one folder the rename left alone share one.
  const next = canonicalPath(newPath);
  const shared = new Map<string, PathRewrite | null>();
  return (references: References, sourcePath: string): boolean => {
    if (!references.paths.length && !references.links.length) return false;
    const moved = !next || canonicalPath(sourcePath) !== sourcePath || sourcePath === next || sourcePath.startsWith(next + "/");
    const folder = moved ? undefined : parentPath(sourcePath);
    let rewrite = folder === undefined ? undefined : shared.get(folder);
    if (rewrite === undefined) {
      rewrite = createRewrite(oldPath, newPath, { ...options, sourcePath });
      if (folder !== undefined) shared.set(folder, rewrite);
    }
    if (!rewrite) return false;
    for (const path of references.paths) {
      let changes = pathAnswers.get(path);
      if (changes === undefined) pathAnswers.set(path, changes = rewrite.storedPath(path) !== path);
      if (changes) return true;
    }
    if (!references.links.length) return false;
    let answers = linkAnswers.get(rewrite.scope);
    if (!answers) linkAnswers.set(rewrite.scope, answers = new Map<string, boolean>());
    for (const target of references.links) {
      let changes = answers.get(target);
      if (changes === undefined) answers.set(target, changes = rewrite.link(target) !== null);
      if (changes) return true;
    }
    return false;
  };
}

export { NO_REFERENCES, readReferences, relink, renameTest };
export type { References };
