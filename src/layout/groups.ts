import type { CanvasNode } from "../types/canvas.ts";
import { boundsOf, center, contains, containsRect, isRect } from "./geometry.ts";

type FitOptions = { quiet?: boolean, movedIds?: Iterable<string> };
type GroupFitState = { members: Set<string>, affected: boolean };
const GROUP_GAP = 24;

function geometricallyInside(group: CanvasNode, node: CanvasNode): boolean {
  if (!isRect(group) || !isRect(node) || group.id === node.id) return false;
  if (node.type === "group") {
    const groupInsideNode = containsRect(node, group);
    const nodeInsideGroup = containsRect(group, node);
    if (groupInsideNode) return nodeInsideGroup && group.id < node.id;
    if (nodeInsideGroup) return true;
    const groupCenter = center(group);
    if (contains(node, groupCenter.x, groupCenter.y)) {
      const groupArea = group.width * group.height;
      const nodeArea = node.width * node.height;
      if (groupArea < nodeArea || (groupArea === nodeArea && group.id > node.id)) return false;
    }
  }
  const root = node.folio;
  const anchor = root?.kind === "mindmap" && Number.isFinite(root.ox) && Number.isFinite(root.oy)
    ? { x: node.x + (root.ox as number), y: node.y + (root.oy as number) }
    : center(node);
  return contains(group, anchor.x, anchor.y);
}

function groupExclusions(group: CanvasNode | null | undefined): string[] {
  const ids = group?.folio?.groupExclusions;
  return Array.isArray(ids) && ids.every(id => typeof id === "string") ? ids : [];
}

function withGroupExclusions(group: CanvasNode, ids: string[]): CanvasNode {
  const previous = groupExclusions(group);
  if (ids.length === previous.length && ids.every((id, i) => id === previous[i])) return group;
  const next = { ...group, folio: { ...group.folio } };
  if (ids.length) next.folio.groupExclusions = ids;
  else {
    delete next.folio.groupExclusions;
    if (!Object.keys(next.folio).length) return { ...group, folio: undefined };
  }
  return next;
}

function remapGroupExclusions(group: CanvasNode, ids: Map<string, string>, existing: Map<string, CanvasNode>): CanvasNode {
  if (group.type !== "group") return group;
  const exclusions = groupExclusions(group).flatMap((id) => {
    const matches: string[] = [];
    if (ids.has(id)) matches.push((ids.get(id) as string));
    if (geometricallyInside(group, (existing.get(id) as CanvasNode))) matches.push(id);
    return matches;
  });
  return withGroupExclusions(group, exclusions);
}

function memberOf(group: CanvasNode, node: CanvasNode): boolean {
  return geometricallyInside(group, node) && !groupExclusions(group).includes(node.id);
}

function groupMembers(nodes: CanvasNode[], id: string): string[] {
  const group = nodes.find(node => node.id === id && node.type === "group");
  if (!group) return [];
  const visited: Set<string> = new Set([id]);
  const pending: CanvasNode[] = [group];
  while (pending.length) {
    const parent = pending.pop();
    for (const node of nodes) {
      if (visited.has(node.id) || !memberOf((parent as CanvasNode), node)) continue;
      visited.add(node.id);
      if (node.type === "group") pending.push(node);
    }
  }
  return nodes.filter(node => node.id !== id && visited.has(node.id)).map(node => node.id);
}

function fitGroups(beforeNodes: CanvasNode[], afterNodes: CanvasNode[], changedIds: Iterable<string>, { quiet = false, movedIds = [] }: FitOptions = {}): CanvasNode[] {
  if (quiet) return afterNodes;
  const changed: Set<string> = new Set(changedIds);
  if (!changed.size) return afterNodes;

  const moved: Set<string> = new Set(movedIds);
  const before: Map<string, CanvasNode> = new Map(beforeNodes.map(node => [node.id, node]));
  const indexes: Map<string, number> = new Map(afterNodes.map((node, index) => [node.id, index]));
  const groups: Map<string, GroupFitState> = new Map();
  for (const group of afterNodes) {
    if (group.type !== "group" || group.folio?.kind === "column" || changed.has(group.id) || !isRect(group)) continue;
    const original = (before.get(group.id) as CanvasNode);
    const members: Set<string> = new Set();
    const excluded: Set<string> = new Set(groupExclusions(group));
    let affected = false;
    for (const node of afterNodes) {
      const wasMember = memberOf(original, (before.get(node.id) as CanvasNode));
      const isMember = changed.has(node.id)
        ? geometricallyInside(group, node) && (moved.has(node.id) || !excluded.has(node.id))
        : wasMember;
      if (isMember) members.add(node.id);
      if (changed.has(node.id) && (wasMember || isMember)) affected = true;
    }
    if (!affected) {
      for (const id of changed) {
        if (!indexes.has(id) && memberOf(original, (before.get(id) as CanvasNode))) {
          affected = true;
          break;
        }
      }
    }
    groups.set(group.id, { members, affected });
  }

  const visited: Set<string> = new Set();
  const fitted: Set<string> = new Set();
  function fit(id: string): boolean {
    const group = groups.get(id);
    if (!group || visited.has(id)) return fitted.has(id);
    visited.add(id);
    let affected = group.affected;
    for (const child of group.members) {
      if (fit(child)) affected = true;
    }
    if (!affected) return false;

    const index = (indexes.get(id) as number);
    const node = afterNodes[index];
    const bounds = boundsOf([...group.members].map(member => afterNodes[(indexes.get(member) as number)]));
    const dimensions: Record<string, number> = bounds ? {
      x: bounds.x - GROUP_GAP,
      y: bounds.y - GROUP_GAP,
      width: bounds.width + 2 * GROUP_GAP,
      height: bounds.height + 2 * GROUP_GAP
    } : { width: Math.min(node.width, 200), height: Math.min(node.height, 100) };
    const resized = Object.keys(dimensions).some(key => node[key] !== dimensions[key]);
    const fittedGroup = resized ? { ...node, ...dimensions } : node;
    // A member can enlarge the frame past an unchanged neighbour. Keep that
    // neighbour outside the group when the saved canvas is opened again.
    const excluded = afterNodes.filter(candidate => !group.members.has(candidate.id)
      && geometricallyInside(fittedGroup, candidate)).map(candidate => candidate.id);
    afterNodes[index] = withGroupExclusions(fittedGroup, excluded);
    if (!resized) return false;
    fitted.add(id);
    return true;
  }

  for (const id of groups.keys()) fit(id);
  return afterNodes;
}

export { fitGroups, groupMembers, remapGroupExclusions };
