/** load() initializes both fields even when parsing fails. The token tree requires a valid document.
 * @typedef {CanvasDocument & {source: string, data: import("./types").CanvasData}} LoadedDocument
 */
// Preserve untouched source tokens, including whitespace, foreign extensions and
// integers beyond JavaScript's exact range. Native parsing alone loses those.
/** @typedef {import("./types").CanvasData} CanvasData */
/** @typedef {import("./types").CanvasNode} CanvasNode */
/** @typedef {import("./types").CanvasEdge} CanvasEdge */

// Extensions can contain arbitrary JSON, including mixed arrays and non-string IDs.
/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** @param {unknown} value */
function entryId(value) {
  return isRecord(value) && typeof value.id === "string" ? value.id : undefined;
}

/**
 * One token scanned from the JSON source: its exact text and byte span.
 * @typedef {object} JsonToken
 * @property {string} text
 * @property {number} start
 * @property {number} end
 */

/**
 * A span of the JSON source. Containers also map each key (or index) to the span
 * of the corresponding value, so edits can reuse the original text of untouched
 * fields; scalar spans have no `parts`.
 * @typedef {object} JsonSpan
 * @property {number} start
 * @property {number} end
 * @property {Map<string | number, JsonSpan>} [parts]
 */

const token =
  /\s*(?:"(?:\\[\s\S]|[^"\\])*"|[{}[\],:]|true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/gy;

/**
 * @param {object} object
 * @param {string | number | symbol} key
 */
const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

/**
 * @param {string} source
 * @returns {{ value: CanvasData, tree: JsonSpan }}
 */
function indexJson(source) {
  const value = /** @type {(input: string) => CanvasData} */ (JSON.parse)(source);
  token.lastIndex = 0;
  /**
   * @returns {JsonToken}
   */
  function next() {
    const match = token.exec(source);
    if (!match) throw Error("JSON 意外结束");
    const text = match[0].trimStart();
    return { text, start: token.lastIndex - text.length, end: token.lastIndex };
  }
  /**
   * @param {JsonToken} t
   * @returns {JsonSpan}
   */
  function read(t) {
    /** @type {JsonSpan} */
    const result = { start: t.start, end: t.end };
    if (t.text !== "[" && t.text !== "{") return result;
    const object = t.text === "{";
    const end = object ? "}" : "]";
    result.parts = new Map();
    let item = next();
    while (item.text !== end) {
      /** @type {string | number} */
      let key = result.parts.size;
      if (object) {
        key = /** @type {(input: string) => string} */ (JSON.parse)(item.text);
        if (result.parts.has(key)) throw Error("JSON 中存在重复字段：" + key);
        next();
        item = next();
      }
      result.parts.set(key, read(item));
      item = next();
      if (item.text === ",") item = next();
    }
    result.end = item.end;
    return result;
  }
  return { value, tree: read(next()) };
}

/**
 * Rebuilds the source span of `tree` for `value`, reusing `old`'s original text
 * wherever the value is unchanged (identity or deep equality on untouched keys),
 * so unknown extensions, field order, formatting and big integers survive.
 * @param {string} source
 * @param {JsonSpan} tree
 * @param {unknown} old
 * @param {unknown} value
 * @returns {string}
 */
function rewrite(source, tree, old, value) {
  const raw = () => source.slice(tree.start, tree.end);
  if (Object.is(old, value)) return raw();
  if (Array.isArray(value) && Array.isArray(old)) {
    // Identity matters when canvas nodes, edges or topics are inserted/reordered.
    /** @type {unknown[]} */
    const before = old;
    /** @type {unknown[]} */
    const after = value;
    /** @type {Map<string, number>} */
    const previous = new Map();
    before.forEach((entry, i) => {
      const id = entryId(entry);
      if (id !== undefined) previous.set(id, i);
    });
    // A repeated or absent ID on either side keeps the original positional matching.
    const ids = previous.size === before.length ? after.map(entryId) : null;
    const useIds = ids && !ids.includes(undefined) && new Set(ids).size === ids.length;
    const entries = after.map((v, i) => {
      const id = useIds ? ids[i] : undefined;
      const pos = id !== undefined ? previous.get(id) : i;
      return pos !== undefined && pos < old.length
        ? rewrite(
            source,
            /** @type {JsonSpan} */ (
              /** @type {Map<string | number, JsonSpan>} */ (tree.parts).get(pos)
            ),
            before[pos],
            v,
          )
        : JSON.stringify(v);
    });
    return old.length === value.length
      ? patchChildren(entries)
      : "[" + entries.join(",\n") + "]";
  }
  if (isRecord(value) && isRecord(old)) {
    const keys = Object.keys(value).filter((k) => value[k] !== undefined);
    /** @type {(k: string) => string} */
    const rendered = (k) =>
      own(old, k)
        ? rewrite(
            source,
            /** @type {JsonSpan} */ (
              /** @type {Map<string | number, JsonSpan>} */ (tree.parts).get(k)
            ),
            old[k],
            value[k],
          )
        : JSON.stringify(value[k]);
    if (
      keys.length === /** @type {Map<string | number, JsonSpan>} */ (tree.parts).size &&
      keys.every((k) => /** @type {Map<string | number, JsonSpan>} */ (tree.parts).has(k))
    )
      return patchChildren(
        [.../** @type {Map<string, JsonSpan>} */ (tree.parts).keys()].map(rendered),
      );
    return (
      "{" +
      keys.map((k) => JSON.stringify(k) + ":" + rendered(k)).join(",") +
      "}"
    );
  }
  return JSON.stringify(value);

  /**
   * @param {string[]} strings
   * @returns {string}
   */
  function patchChildren(strings) {
    let result = "",
      cursor = tree.start,
      index = 0;
    for (const child of /** @type {Map<string | number, JsonSpan>} */ (tree.parts).values()) {
      result += source.slice(cursor, child.start) + strings[index++];
      cursor = child.end;
    }
    return result + source.slice(cursor, tree.end);
  }
}

/**
 * Validates parsed canvas data, reporting the first structural problem found
 * (bad root, duplicate or missing IDs, broken edge endpoints). Returns "" when
 * the data is sound.
 * @param {CanvasData} data
 * @returns {string}
 */
function inspect(data) {
  if (!data || Array.isArray(data) || typeof data !== "object")
    return "画布根节点不是对象";
  const ids = new Set();
  for (const [key, values] of /** @type {Array<[string, Array<CanvasNode | CanvasEdge> | undefined]>} */ ([
    ["nodes", data.nodes],
    ["edges", data.edges],
    ["folio.lines", data.folio?.lines],
  ])) {
    if (values === undefined) continue;
    if (!Array.isArray(values)) return key + " 不是数组";
    for (const item of values) {
      if (!item || typeof item.id !== "string" || !item.id || ids.has(item.id))
        return key + " 存在无效或重复 ID";
      ids.add(item.id);
      if (
        key === "nodes" &&
        (typeof item.type !== "string" ||
          !["x", "y", "width", "height"].every((k) => Number.isFinite(item[k])))
      )
        return "节点坐标或类型无效：" + item.id;
    }
  }
  const nodes = new Set((data.nodes || []).map((n) => n.id));
  for (const edge of data.edges || []) {
    if (!nodes.has(edge.fromNode) || !nodes.has(edge.toNode))
      return "连线端点不存在：" + edge.id;
  }
  for (const edge of data.folio?.lines || []) {
    if ([edge.fromNode, edge.toNode].some((id) => id && !nodes.has(id)))
      return "自由端连线引用失效：" + edge.id;
  }
  return "";
}

class CanvasDocument {
  /**
   * @param {string} source
   */
  constructor(source) {
    /** @type {string[]} */
    this.undoStack = [];
    /** @type {string[]} */
    this.redoStack = [];
    this.load(source);
  }
  /**
   * @param {string} source
   */
  load(source) {
    /** @type {string} */
    this.source = source;
    /** @type {CanvasData} */
    this.data = {};
    /** @type {string} */
    this.issue = "";
    try {
      const indexed = indexJson(source);
      this.data = indexed.value;
      /** @type {JsonSpan} */
      this.tree = indexed.tree;
      this.issue = inspect(this.data);
    } catch (error) {
      this.issue = /** @type {Error} */ (error).message;
    }
  }
  /**
   * Copies the raw source spans of the given nodes plus the edges and free-end
   * lines that stay fully inside `ids`, so pasting keeps foreign fields verbatim.
   * @this {LoadedDocument}
   * @param {Set<string>} ids
   * @returns {string}
   */
  fragment(ids) {
    /**
     * @template {CanvasNode | CanvasEdge} T
     * @param {T[] | undefined} arr
     * @param {JsonSpan | undefined} tree
     * @param {(entry: T) => boolean | string} include
     * @returns {string[]}
     */
    const pick = (arr, tree, include) =>
      (arr || []).flatMap((entry, index) => {
        if (!include(entry)) return [];
        const slice = /** @type {JsonSpan} */ (
          /** @type {Map<string | number, JsonSpan>} */ (/** @type {JsonSpan} */ (tree).parts).get(index)
        );
        return [this.source.slice(slice.start, slice.end)];
      });
    const keys = /** @type {Map<string | number, JsonSpan>} */ (/** @type {JsonSpan} */ (this.tree).parts);
    const nodes = pick(this.data.nodes, keys.get("nodes"), (n) =>
      ids.has(n.id),
    );
    const edges = pick(
      this.data.edges,
      keys.get("edges"),
      (e) => ids.has(e.fromNode) && ids.has(e.toNode),
    );
    const lines = pick(
      this.data.folio?.lines,
      keys.get("folio")?.parts?.get("lines"),
      (e) =>
        (e.fromNode || e.toNode) &&
        (!e.fromNode || ids.has(e.fromNode)) &&
        (!e.toNode || ids.has(e.toNode)),
    );
    return (
      '{"nodes":[' +
      nodes.join(",") +
      '],"edges":[' +
      edges.join(",") +
      "]" +
      (lines.length ? ',"folio":{"lines":[' + lines.join(",") + "]}" : "") +
      "}"
    );
  }
  /**
   * `base`: the source an undo returns to, when quiet edits (history: false) led up to this one.
   * @this {LoadedDocument}
   * @param {(data: CanvasData) => boolean | void} change
   * @param {{ history?: boolean, base?: string }} [options]
   * @returns {boolean}
   */
  edit(change, { history = true, base } = {}) {
    if (this.issue) throw Error(this.issue);
    const next = structuredClone(this.data);
    if (change(next) === false) return false;
    const problem = inspect(next);
    if (problem) throw Error(problem);
    const body = rewrite(this.source, /** @type {JsonSpan} */ (this.tree), this.data, next);
    const source =
      this.source.slice(0, /** @type {JsonSpan} */ (this.tree).start) +
      body +
      this.source.slice(/** @type {JsonSpan} */ (this.tree).end);
    if (source === this.source) return false;
    if (history) {
      this.undoStack.push(typeof base === "string" ? base : this.source);
      if (this.undoStack.length > 80) this.undoStack.shift();
    }
    this.redoStack.length = 0;
    this.load(source);
    return true;
  }
  /**
   * @this {LoadedDocument}
   * @param {boolean} [redo]
   * @returns {boolean}
   */
  history(redo = false) {
    const from = redo ? this.redoStack : this.undoStack,
      to = redo ? this.undoStack : this.redoStack;
    if (!from.length) return false;
    to.push(this.source);
    this.load(/** @type {string} */ (from.pop()));
    return true;
  }
}

class FileSession {
  /**
   * @param {import("obsidian").Vault} vault
   * @param {import("obsidian").TFile} file
   * @param {string} source
   * @param {(local: string, original: import("obsidian").TFile) => Promise<import("obsidian").TFile>} onConflict
   */
  constructor(vault, file, source, onConflict) {
    /** @type {import("obsidian").Vault} */
    this.vault = vault;
    /** @type {import("obsidian").TFile} */
    this.file = file;
    /** @type {string} */
    this.base = source;
    /** @type {LoadedDocument} */
    this.doc = /** @type {LoadedDocument} */ (new CanvasDocument(source));
    /** @type {(local: string, original: import("obsidian").TFile) => Promise<import("obsidian").TFile>} */
    this.onConflict = onConflict;
    /** @type {Promise<void>} */
    this.queue = Promise.resolve();
  }
  /**
   * @returns {Promise<void>}
   */
  save() {
    const run = async () => {
      const target = this.doc.source;
      if (target === this.base) return;
      let conflict = false;
      // Throw inside process to avoid even a no-op write to the external original.
      const marker = Error("conflict");
      try {
        await this.vault.process(this.file, (current) => {
          if (current !== this.base && current !== target) {
            conflict = true;
            throw marker;
          }
          return target;
        });
      } catch (error) {
        if (!conflict) throw error;
        const file = await this.onConflict(target, this.file);
        this.file = file;
      }
      this.base = target;
    };
    this.queue = this.queue.catch(() => {}).then(run);
    return this.queue;
  }
}
export { CanvasDocument, FileSession, inspect };
