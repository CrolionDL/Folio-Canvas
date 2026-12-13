// Preserve untouched source tokens, including whitespace, foreign extensions and
// integers beyond JavaScript's exact range. Native parsing alone loses those.
const token =
  /\s*(?:"(?:\\[\s\S]|[^"\\])*"|[{}[\],:]|true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/gy;
const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

function indexJson(source) {
  const value = JSON.parse(source);
  token.lastIndex = 0;
  function next() {
    const match = token.exec(source);
    if (!match) throw Error("JSON 意外结束");
    const text = match[0].trimStart();
    return { text, start: token.lastIndex - text.length, end: token.lastIndex };
  }
  function read(t) {
    const result = { start: t.start, end: t.end };
    if (t.text !== "[" && t.text !== "{") return result;
    const object = t.text === "{";
    const end = object ? "}" : "]";
    result.parts = new Map();
    let item = next();
    while (item.text !== end) {
      let key = result.parts.size;
      if (object) {
        key = JSON.parse(item.text);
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

function rewrite(source, tree, old, value) {
  const raw = () => source.slice(tree.start, tree.end);
  if (Object.is(old, value)) return raw();
  if (Array.isArray(value) && Array.isArray(old)) {
    // Identity matters when canvas nodes, edges or topics are inserted/reordered.
    const previous = new Map(
      old.flatMap((v, i) => (v && typeof v.id === "string" ? [[v.id, i]] : [])),
    );
    const useIds =
      previous.size === old.length &&
      value.every((v) => v && typeof v.id === "string") &&
      new Set(value.map((v) => v.id)).size === value.length;
    const entries = value.map((v, i) => {
      const pos = useIds ? previous.get(v.id) : i;
      return pos !== undefined && pos < old.length
        ? rewrite(source, tree.parts.get(pos), old[pos], v)
        : JSON.stringify(v);
    });
    return old.length === value.length
      ? patchChildren(entries)
      : "[" + entries.join(",\n") + "]";
  }
  if (
    value &&
    old &&
    typeof value === "object" &&
    typeof old === "object" &&
    !Array.isArray(value) &&
    !Array.isArray(old)
  ) {
    const keys = Object.keys(value).filter((k) => value[k] !== undefined);
    const rendered = (k) =>
      own(old, k)
        ? rewrite(source, tree.parts.get(k), old[k], value[k])
        : JSON.stringify(value[k]);
    if (keys.length === tree.parts.size && keys.every((k) => tree.parts.has(k)))
      return patchChildren([...tree.parts.keys()].map(rendered));
    return (
      "{" +
      keys.map((k) => JSON.stringify(k) + ":" + rendered(k)).join(",") +
      "}"
    );
  }
  return JSON.stringify(value);

  function patchChildren(strings) {
    let result = "",
      cursor = tree.start,
      index = 0;
    for (const child of tree.parts.values()) {
      result += source.slice(cursor, child.start) + strings[index++];
      cursor = child.end;
    }
    return result + source.slice(cursor, tree.end);
  }
}

function inspect(data) {
  if (!data || Array.isArray(data) || typeof data !== "object")
    return "画布根节点不是对象";
  const ids = new Set();
  for (const [key, values] of [
    ["nodes", data.nodes],
    ["edges", data.edges],
    ["folio.lines", data.folio?.lines],
  ]) {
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
  constructor(source) {
    this.undoStack = [];
    this.redoStack = [];
    this.load(source);
  }
  load(source) {
    this.source = source;
    this.data = {};
    this.issue = "";
    try {
      const indexed = indexJson(source);
      this.data = indexed.value;
      this.tree = indexed.tree;
      this.issue = inspect(this.data);
    } catch (error) {
      this.issue = error.message;
    }
  }
  fragment(ids) {
    const pick = (arr, tree, include) =>
      (arr || []).flatMap((entry, index) => {
        if (!include(entry)) return [];
        const slice = tree.parts.get(index);
        return [this.source.slice(slice.start, slice.end)];
      });
    const keys = this.tree.parts;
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
  /** `base`: the source an undo returns to, when quiet edits (history: false) led up to this one. */
  edit(change, { history = true, base } = {}) {
    if (this.issue) throw Error(this.issue);
    const next = structuredClone(this.data);
    if (change(next) === false) return false;
    const problem = inspect(next);
    if (problem) throw Error(problem);
    const body = rewrite(this.source, this.tree, this.data, next);
    const source =
      this.source.slice(0, this.tree.start) +
      body +
      this.source.slice(this.tree.end);
    if (source === this.source) return false;
    if (history) {
      this.undoStack.push(typeof base === "string" ? base : this.source);
      if (this.undoStack.length > 80) this.undoStack.shift();
    }
    this.redoStack.length = 0;
    this.load(source);
    return true;
  }
  history(redo = false) {
    const from = redo ? this.redoStack : this.undoStack,
      to = redo ? this.undoStack : this.redoStack;
    if (!from.length) return false;
    to.push(this.source);
    this.load(from.pop());
    return true;
  }
}

class FileSession {
  constructor(vault, file, source, onConflict) {
    this.vault = vault;
    this.file = file;
    this.base = source;
    this.doc = new CanvasDocument(source);
    this.onConflict = onConflict;
    this.queue = Promise.resolve();
  }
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
module.exports = { CanvasDocument, FileSession, inspect };
