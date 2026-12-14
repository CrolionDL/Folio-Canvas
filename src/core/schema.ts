import type { CanvasData, CanvasNode, CanvasEdge, CardKind, MindmapData, MindmapTopic, FolioNodeData } from "../types/canvas.ts";

export const SCHEMA_VERSION = 1;

export function emptyCanvas() {
  return JSON.stringify({ nodes: [], edges: [], folio: { schemaVersion: SCHEMA_VERSION } }, null, 2) + "\n";
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function versionIssue(data: CanvasData) {
  const root = data?.folio;
  if (root === undefined) return "";
  if (!isObject(root)) return "issue.folio";
  if (!Object.hasOwn(root, "schemaVersion")) return "";
  const version = root.schemaVersion;
  if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 1)
    return "issue.versionInvalid";
  return version > SCHEMA_VERSION ? "issue.versionNewer" : "";
}

const kinds = {
  note: "text", text: "text", sticky: "text", callout: "text", checklist: "text",
  table: "text", mindmap: "text", calendar: "text", drawing: "text", kanban: "text",
  swatch: "text", column: "group",
} satisfies Record<CardKind, CanvasNode["type"]>;

function stringList(value: unknown): boolean {
  return Array.isArray(value) && value.every(v => typeof v === "string");
}

function nonnegative(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

export function readMindmap(folio: FolioNodeData | undefined): MindmapData | null {
  if (!isObject(folio?.mm) || !isObject(folio.mm.root)) return null;
  const pending: [MindmapTopic, number][] = [[folio.mm.root, 0]];
  const ids = new Set<string>();
  while (pending.length) {
    const [topic, depth] = (pending.pop() as [MindmapTopic, number]);
    if (!isObject(topic) || typeof topic.id !== 'string' || !topic.id || ids.has(topic.id)
      || typeof topic.text !== 'string' || !Array.isArray(topic.children) || depth > 200) return null;
    ids.add(topic.id);
    for (const child of topic.children) pending.push([child, depth + 1]);
  }
  return folio.mm;
}

export function nodeIssue(node: CanvasNode, versioned: boolean) {
  const f = node.folio;
  if (f === undefined) return "";
  if (!isObject(f)) return "issue.nodeFolio";
  if (f.kind !== undefined && typeof f.kind !== "string") return "issue.kind";
  if (f.kind && Object.hasOwn(kinds, f.kind) && kinds[f.kind] !== node.type) return "issue.mismatch";
  if (f.groupExclusions !== undefined && (node.type !== "group" || !stringList(f.groupExclusions))) return "issue.exclusions";
  if ((f.caption !== undefined && typeof f.caption !== "string") ||
      (f.captionHeight !== undefined && !nonnegative(f.captionHeight))) return "issue.caption";
  if (versioned && f.kind === "mindmap" && !readMindmap(f)) return "issue.mindMap";
  if (versioned && f.kind === "drawing" && (!Array.isArray(f.strokes) ||
      f.strokes.some(stroke => !isObject(stroke) || !Array.isArray(stroke.p) ||
        !stroke.p.every(Number.isFinite) || !Number.isFinite(stroke.s)))) return "issue.stroke";
  if (f.kind === "table" && f.cellBg !== undefined &&
      (!Array.isArray(f.cellBg) || !f.cellBg.every(row => Array.isArray(row) && row.every(v => v === null || typeof v === "string"))))
    return "issue.matrix";
  if (f.kind === "calendar" && ((f.notes !== undefined && !Array.isArray(f.notes)) ||
      (f.days !== undefined && !isObject(f.days)))) return "issue.calendar";
  if (versioned && f.kind === "calendar") {
    const ids = new Set<string>();
    for (const note of f.notes ?? []) {
      if (!isObject(note) || typeof note.id !== "string" || !note.id || ids.has(note.id) ||
          typeof note.text !== "string" || typeof note.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(note.date))
        return "issue.record";
      ids.add(note.id);
    }
    if (Object.values(f.days ?? {}).some(day => !isObject(day))) return "issue.day";
  }
  if (f.kind === "drawing" && f.strokes !== undefined && !Array.isArray(f.strokes)) return "issue.strokes";
  return "";
}

export function edgeIssue(edge: CanvasEdge, free: boolean) {
  if (edge.folio !== undefined && !isObject(edge.folio)) return "issue.edgeFolio";
  if (free) for (const end of ["from", "to"] as const) {
    if (edge[end === "from" ? "fromNode" : "toNode"]) continue;
    const point = edge.folio?.[end];
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return "issue.endpoint";
  }
  return "";
}

// A standard edit or a reorder must not upgrade an unversioned document.
// Match by ID so an insertion does not make every later card look changed.
function changedExtension(before: (CanvasNode | CanvasEdge)[], after: (CanvasNode | CanvasEdge)[]) {
  if (!after.some(item => item.folio)) return false;
  const previous = new Map(before.map(item => [item.id, item.folio]));
  return after.some(item => item.folio && JSON.stringify(item.folio) !== JSON.stringify(previous.get(item.id)));
}

export function markExtensionEdit(before: CanvasData, next: CanvasData) {
  if (before.folio?.schemaVersion !== undefined) {
    if (next.folio?.schemaVersion !== before.folio.schemaVersion) throw Error("issue.versionChanged");
    return;
  }
  if (next.folio?.schemaVersion !== undefined) throw Error("issue.versionManaged");
  // Legacy private structures stay opaque. Do not certify a partial conversion.
  if (next.folio?.lines?.some(edge => edgeIssue(edge, true))) return;
  if (next.nodes?.some(n => {
    const f = n.folio;
    return Object.hasOwn(n, "folioGroupExclusions") || (f && (
      Object.hasOwn(f, "desc") || Object.hasOwn(f, "descH") ||
      (f.kind !== undefined && !Object.hasOwn(kinds, f.kind)) ||
      nodeIssue(n, true)));
  })) return;
  if (changedExtension(before.nodes ?? [], next.nodes ?? []) ||
      changedExtension(before.edges ?? [], next.edges ?? []) ||
      JSON.stringify(before.folio?.lines) !== JSON.stringify(next.folio?.lines)) {
    (next.folio ??= {}).schemaVersion = SCHEMA_VERSION;
  }
}
