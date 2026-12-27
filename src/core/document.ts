import { edgeIssue, markExtensionEdit, nodeIssue, versionIssue } from "./schema.ts";
import type { CanvasData, CanvasNode, CanvasEdge } from "../types/canvas.ts";

// Preserve untouched source tokens, including whitespace, foreign extensions and
// integers beyond JavaScript's exact range. Native parsing alone loses those.

// Extensions can contain arbitrary JSON, including mixed arrays and non-string IDs.
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function entryId(value: unknown) {
  return isRecord(value) && typeof value.id === "string" ? value.id : undefined;
}

/** One token scanned from the JSON source: its exact text and byte span. */
interface JsonToken {
  text: string;
  start: number;
  end: number;
}

/**
 * A span of the JSON source. Containers also map each key (or index) to the span
 * of the corresponding value, so edits can reuse the original text of untouched
 * fields; scalar spans have no `parts`.
 */
interface JsonSpan {
  start: number;
  end: number;
  parts?: Map<string | number, JsonSpan>;
}

const token =
  /\s*(?:"(?:\\[\s\S]|[^"\\])*"|[{}[\],:]|true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/gy;

const own = (object: object, key: string | number | symbol) => Object.prototype.hasOwnProperty.call(object, key);

type IssueCode = Exclude<ReturnType<typeof versionIssue | typeof nodeIssue | typeof edgeIssue>, "">
  | "issue.end" | "issue.duplicate" | "issue.root" | "issue.array" | "issue.id" | "issue.node"
  | "issue.broken" | "issue.free" | "issue.syntax";

export class DocumentIssue extends Error {
  readonly code: IssueCode;
  readonly params: Record<string, string>;
  constructor(code: IssueCode, params: Record<string, string> = {}) {
    super(code);
    this.code = code;
    this.params = params;
  }
}

function indexJson(source: string): { value: CanvasData, tree: JsonSpan } {
  const value = (JSON.parse as (input: string) => CanvasData)(source);
  token.lastIndex = 0;
  function next(): JsonToken {
    const match = token.exec(source);
    if (!match) throw new DocumentIssue("issue.end");
    const text = match[0].trimStart();
    return { text, start: token.lastIndex - text.length, end: token.lastIndex };
  }
  function read(t: JsonToken): JsonSpan {
    const result: JsonSpan = { start: t.start, end: t.end };
    if (t.text !== "[" && t.text !== "{") return result;
    const object = t.text === "{";
    const end = object ? "}" : "]";
    result.parts = new Map();
    let item = next();
    while (item.text !== end) {
      let key: string | number = result.parts.size;
      if (object) {
        key = (JSON.parse as (input: string) => string)(item.text);
        if (result.parts.has(key)) throw new DocumentIssue("issue.duplicate", { key });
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

// Index only the two connection arrays. A matching ID in a plugin's
// unrelated nested data must never borrow the source of a connection.
function connectionRenderer(source: string, root: JsonSpan, before: CanvasData, next: CanvasData) {
  const origins = new Map<string, { edge: CanvasEdge; span: JsonSpan }>();
  function index(edges: CanvasEdge[] | undefined, array?: JsonSpan) {
    edges?.forEach((edge, i) => {
      const span = array?.parts?.get(i);
      if (span) origins.set(edge.id, { edge, span });
    });
  }
  function render(value: unknown): string {
    if (value === next.folio && isRecord(value))
      return "{" + Object.keys(value).filter(k => value[k] !== undefined)
        .map(k => JSON.stringify(k) + ":" + (k === "lines" ? render(value[k]) : JSON.stringify(value[k]))).join(",") + "}";
    if (Array.isArray(value) && (value === next.edges || value === next.folio?.lines))
      return "[" + (value as CanvasEdge[]).map(edge => render(edge)).join(",") + "]";
    if (isRecord(value) && typeof value.id === "string" && !origins.size) {
      index(before.edges, root.parts?.get("edges"));
      index(before.folio?.lines, root.parts?.get("folio")?.parts?.get("lines"));
    }
    const origin = origins.get(entryId(value) ?? "");
    return origin ? rewrite(source, origin.span, origin.edge, value) : JSON.stringify(value);
  }
  return render;
}

/**
 * Rebuilds the source span of `tree` for `value`, reusing `old`'s original text
 * wherever the value is unchanged (identity or deep equality on untouched keys),
 * so unknown extensions, field order, formatting and big integers survive.
 */
function rewrite(source: string, tree: JsonSpan, old: unknown, value: unknown,
  connections?: (value: unknown) => string, level: "root" | "folio" | "connections" | "other" = "root"): string {
  const raw = () => source.slice(tree.start, tree.end);
  if (Object.is(old, value)) return raw();
  if (Array.isArray(value) && Array.isArray(old)) {
    // Identity matters when canvas nodes, edges or topics are inserted/reordered.
    const before: unknown[] = old;
    const after: unknown[] = value;
    const previous: Map<string, number> = new Map();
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
            (
              (tree.parts as Map<string | number, JsonSpan>).get(pos) as JsonSpan
            ),
            before[pos],
            v,
          )
        : level === "connections" && connections ? connections(v) : JSON.stringify(v);
    });
    return old.length === value.length
      ? patchChildren(entries)
      : "[" + entries.join(",\n") + "]";
  }
  if (isRecord(value) && isRecord(old)) {
    const keys = Object.keys(value).filter((k) => value[k] !== undefined);
    const rendered = (k: string): string => {
      const child = level === "root" && k === "folio" ? "folio" :
        (level === "root" && k === "edges") || (level === "folio" && k === "lines") ? "connections" : "other";
      return own(old, k)
        ? rewrite(
            source,
            (
              (tree.parts as Map<string | number, JsonSpan>).get(k) as JsonSpan
            ),
            old[k],
            value[k], connections, child,
          )
        : connections && child !== "other" ? connections(value[k]) : JSON.stringify(value[k]);
    };
    const parts = tree.parts as Map<string, JsonSpan>;
    // Adding a namespace/version must not re-encode existing keys or reorder numeric keys.
    if ([...parts.keys()].every(k => own(value, k) && value[k] !== undefined)) {
      const existing = patchChildren([...parts.keys()].map(rendered));
      const added = keys.filter(k => !parts.has(k));
      if (!added.length) return existing;
      const fields = added.map(k => JSON.stringify(k) + ":" + rendered(k)).join(",");
      return existing.slice(0, -1) + (parts.size ? "," : "") + fields + "}";
    }
    return (
      "{" +
      keys.map((k) => JSON.stringify(k) + ":" + rendered(k)).join(",") +
      "}"
    );
  }
  return JSON.stringify(value);

  function patchChildren(strings: string[]): string {
    let result = "",
      cursor = tree.start,
      index = 0;
    for (const child of (tree.parts as Map<string | number, JsonSpan>).values()) {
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
 */
function inspect(data: CanvasData): DocumentIssue | "" {
  if (!data || Array.isArray(data) || typeof data !== "object")
    return new DocumentIssue("issue.root");
  const version = versionIssue(data);
  if (version) return new DocumentIssue(version);
  const ids = new Set();
  for (const [key, values] of ([
    ["nodes", data.nodes],
    ["edges", data.edges],
    ["folio.lines", data.folio?.lines],
  ] as Array<[string, Array<CanvasNode | CanvasEdge> | undefined]>)) {
    if (values === undefined) continue;
    if (!Array.isArray(values)) return new DocumentIssue("issue.array", { key });
    for (const item of values) {
      if (!item || typeof item.id !== "string" || !item.id || ids.has(item.id))
        return new DocumentIssue("issue.id", { key });
      ids.add(item.id);
      if (
        key === "nodes" &&
        (typeof item.type !== "string" ||
          !["x", "y", "width", "height"].every((k) => Number.isFinite(item[k])))
      )
        return new DocumentIssue("issue.node", { id: item.id });
    }
  }
  for (const node of data.nodes || []) {
    const issue = nodeIssue(node, data.folio?.schemaVersion !== undefined);
    if (issue) return new DocumentIssue(issue, { id: node.id });
  }
  const nodes = new Set((data.nodes || []).map((n) => n.id));
  for (const edge of data.edges || []) {
    const issue = edgeIssue(edge, false);
    if (issue) return new DocumentIssue(issue, { id: edge.id });
    if (!nodes.has(edge.fromNode) || !nodes.has(edge.toNode))
      return new DocumentIssue("issue.broken", { id: edge.id });
  }
  for (const edge of data.folio?.lines || []) {
    const issue = edgeIssue(edge, data.folio?.schemaVersion !== undefined);
    if (issue) return new DocumentIssue(issue, { id: edge.id });
    if ([edge.fromNode, edge.toNode].some((id) => id && !nodes.has(id)))
      return new DocumentIssue("issue.free", { id: edge.id });
  }
  return "";
}

/** A non-content update that also belongs on matching snapshots. Keep it independent of the view. */
export interface HistoryUpdate {
  key: string;
  since?: number;
  apply: (draft: CanvasData, before: CanvasData) => void;
}

export interface EditOptions {
  /** False folds a content edit into the current step. Unlike an amendment it still branches. */
  history?: boolean;
  base?: string;
  /** Persist a preview or navigation without creating a step or discarding redo. */
  amend?: HistoryUpdate;
}

interface Snapshot {
  source: string;
  position: number;
  updates?: Map<string, HistoryUpdate["apply"]>;
}

class CanvasDocument {
  declare undoStack: Snapshot[];
  declare redoStack: Snapshot[];
  position = 0;
  // A growing editor can later supply a base captured before an asynchronous update.
  private baseUpdates?: Snapshot["updates"];
  declare source: string;
  declare data: CanvasData;
  declare issue: DocumentIssue | "";
  declare tree?: JsonSpan;
  /** The text the spans in `tree` index: `source`, or `{}` for a file with no content yet. */
  declare parsed: string;

  constructor(source: string) {
    this.undoStack = [];
    this.redoStack = [];
    this.load(source);
  }
  load(source: string) {
    this.source = source;
    this.data = {};
    this.issue = "";
    // A canvas file freshly created by Obsidian (or any tool) is empty: JSON Canvas
    // reads that as a canvas with no nodes. It stays byte-identical until the first edit.
    this.parsed = source.trim() ? source : "{}";
    try {
      const indexed = indexJson(this.parsed);
      this.data = indexed.value;
      this.tree = indexed.tree;
      this.issue = inspect(this.data);
    } catch (error) {
      this.issue = error instanceof DocumentIssue ? error : new DocumentIssue("issue.syntax", { message: (error as Error).message });
    }
  }
  /**
   * Copies the raw source spans of the given nodes plus the edges and free-end
   * lines that stay fully inside `ids`, so pasting keeps foreign fields verbatim.
   */
  fragment(ids: Set<string>): string {
    if (this.issue) throw this.issue;
    const pick = <T extends CanvasNode | CanvasEdge>(arr: T[] | undefined, tree: JsonSpan | undefined, include: (entry: T) => boolean | string): string[] =>
      (arr || []).flatMap((entry, index) => {
        if (!include(entry)) return [];
        const slice = (
          ((tree as JsonSpan).parts as Map<string | number, JsonSpan>).get(index) as JsonSpan
        );
        return [this.parsed.slice(slice.start, slice.end)];
      });
    const keys = ((this.tree as JsonSpan).parts as Map<string | number, JsonSpan>);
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
    const metadata = [];
    if (this.data.folio?.schemaVersion !== undefined)
      metadata.push('"schemaVersion":' + this.data.folio.schemaVersion);
    if (lines.length) metadata.push('"lines":[' + lines.join(",") + "]");
    return (
      '{"nodes":[' +
      nodes.join(",") +
      '],"edges":[' +
      edges.join(",") +
      "]" +
      (metadata.length ? ',"folio":{' + metadata.join(",") + "}" : "") +
      "}"
    );
  }
  private changedSource(change: (data: CanvasData) => boolean | void): string | null {
    if (this.issue) throw this.issue;
    const next = structuredClone(this.data);
    if (change(next) === false) return null;
    const problem = inspect(next);
    if (problem) throw problem;
    markExtensionEdit(this.data, next);
    const root = this.tree as JsonSpan;
    const text = this.parsed;
    const body = rewrite(text, root, this.data, next, connectionRenderer(text, root, this.data, next));
    const source = text.slice(0, root.start) + body + text.slice(root.end);
    return source === text ? null : source;
  }
  /** `base`: the source an undo returns to, when quiet edits (history: false) led up to this one. */
  edit(change: (data: CanvasData) => boolean | void, { history = true, base, amend }: EditOptions = {}): boolean {
    const source = this.changedSource(change);
    if (source === null) return false;
    if (amend) {
      (this.baseUpdates ??= new Map()).set(amend.key, amend.apply);
      // Parse only the snapshots actually visited, and keep just the latest view per card.
      for (const entry of [...this.undoStack, ...this.redoStack]) {
        if (entry.position < (amend.since ?? 0)) continue;
        (entry.updates ??= new Map()).set(amend.key, amend.apply);
      }
    } else {
      if (history) {
        this.undoStack.push({ source: base ?? this.source, position: this.position, updates: base ? this.baseUpdates : undefined });
        this.baseUpdates = undefined;
        this.position++;
        if (this.undoStack.length > 80) this.undoStack.shift();
      }
      this.redoStack.length = 0;
    }
    this.load(source);
    return true;
  }
  history(redo: boolean = false): boolean {
    if (this.issue) return false;
    const from = redo ? this.redoStack : this.undoStack,
      to = redo ? this.undoStack : this.redoStack;
    const entry = from.at(-1);
    if (!entry) return false;
    let source = entry.source;
    if (entry.updates) {
      const snapshot = new CanvasDocument(source);
      const updates = entry.updates;
      source = snapshot.changedSource(draft => {
        for (const apply of updates.values()) apply(draft, snapshot.data);
      }) ?? source;
    }
    from.pop();
    to.push({ source: this.source, position: this.position });
    this.baseUpdates = undefined;
    this.position = entry.position;
    this.load(source);
    return true;
  }
}

export { CanvasDocument, inspect };
