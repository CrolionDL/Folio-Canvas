/** @typedef {import("./types").CanvasEdge} CanvasEdge */
/** @typedef {import("./types").CanvasNode} CanvasNode */
/** @typedef {import("./types").FolioEdgeData} FolioEdgeData */
/** @typedef {import("./types").Point} Point */
/** @typedef {import("./types").Rect} Rect */
/** @typedef {import("./types").Side} Side */
/** @typedef {(node: CanvasNode, topic: string) => Rect | null | undefined} TopicRect */
/** @typedef {{ node?: undefined, point: Point, nodeId?: undefined, topicId?: undefined, side?: undefined, mode: "free", t?: undefined }} FreeEndpoint */
/** @typedef {{ node: Rect & {id:string}, point?: undefined, nodeId: string, topicId?: string, side?: Side, mode: "float" | "pin", t: number }} AnchoredEndpoint */
/** @typedef {FreeEndpoint | AnchoredEndpoint} Endpoint */
/** @typedef {{ fromSide: Side | undefined, toSide: Side | undefined, score: number }} SidePair */
/** @typedef {{ edge: CanvasEdge, from: Endpoint, to: Endpoint, fromT: number, toT: number, lane: number, pairs?: SidePair[], fromSide?: Side, toSide?: Side, fromCrowded?: boolean, toCrowded?: boolean, [key: string]: unknown }} Route */
/** @typedef {{ fromNodeId?: string, toNodeId?: string, fromTopicId?: string, toTopicId?: string, fromSide?: Side, toSide?: Side }} PreviousRoute */
/** @typedef {{ d: string, samples: Point[] }} Path */
/** @typedef {{ start: Point, end: Point, vector: Point, size: number }} Segment */
/** @typedef {{ segments: Segment[], distance: number, bounds: Rect }} PathMetrics */
/** @typedef {Path & { metrics: PathMetrics, lane: number, x1: number, y1: number, x2: number, y2: number, x: number, y: number, labelX: number, labelY: number, bendX: number, bendY: number, fromSide: Side | undefined, toSide: Side | undefined, fromT: number, toT: number, fromNodeId: string | undefined, toNodeId: string | undefined, fromTopicId: string | undefined, toTopicId: string | undefined }} ShapeGeometry */
/** @typedef {{ id: string, index: number, y: number }} DropTarget */
/** @typedef {{ index: number, y: number, preceding: number, body: boolean }} ColumnSlot */
/** @typedef {{ quiet?: boolean, movedIds?: Iterable<string> }} FitOptions */
/** @typedef {{ members: Set<string>, affected: boolean }} GroupFitState */
/** @typedef {{ drop?: Pick<DropTarget, "id" | "index">, resizeColumns?: boolean }} LayoutOptions */
/** @typedef {{ lane?: number, clearBend?: boolean }} ShapeOptions */
/** @typedef {{ zoom?: number, optimize?: boolean, topicRect?: TopicRect }} RouteOptions */
/** @typedef {{ side: Side, t: number, anchor: Point, distance: number }} NearestPort */
/** @typedef {{ route: Route, name: "from" | "to", order: number }} SocketNeighbor */
/** @typedef {{ findLast(predicate: (node: CanvasNode, index: number, array: CanvasNode[]) => boolean): CanvasNode | undefined }} FindLastCanvasNodes */

const GROUP_GAP = 24;
const ALIGN_SCREEN = 48;
const COLUMN_HEADER = 44;
const COLUMN_DESCRIPTION = 64;
const COLUMN_GAP = 12;
const COLUMN_MIN_HEIGHT = 100;
const PIN_PENALTY = 80;
/** @type {Side[]} */
const SIDES = ["left", "right", "top", "bottom"];
/** @type {Record<string, Point | undefined>} */
const NORMAL = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 }
};

/** @param {number} value @param {number} min @param {number} max @returns {number} */
function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/** @param {Rect | null | undefined} node @returns {boolean | null | undefined} */
function isRect(node) {
  return node && [node.x, node.y, node.width, node.height].every(Number.isFinite)
    && node.width >= 0 && node.height >= 0;
}

/** @param {CanvasNode[]} nodes @returns {Rect | null} */
function boundsOf(nodes) {
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  for (const node of nodes) {
    if (!isRect(node)) continue;
    left = Math.min(left, node.x);
    right = Math.max(right, node.x + node.width);
    top = Math.min(top, node.y);
    bottom = Math.max(bottom, node.y + node.height);
  }
  return Number.isFinite(left) ? { x: left, y: top, width: right - left, height: bottom - top } : null;
}

/** @param {Rect} node @returns {Point} */
function center(node) {
  return { x: node.x + node.width / 2, y: node.y + node.height / 2 };
}

/** @param {Rect} rect @param {number} x @param {number} y @returns {boolean} */
function contains(rect, x, y) {
  return x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height;
}

/** @param {Rect} outer @param {Rect} inner @returns {boolean} */
function containsRect(outer, inner) {
  return contains(outer, inner.x, inner.y)
    && contains(outer, inner.x + inner.width, inner.y + inner.height);
}

/** @param {CanvasNode} group @param {CanvasNode} node @returns {boolean} */
function geometricallyInside(group, node) {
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
    ? { x: node.x + /** @type {number} */ (root.ox), y: node.y + /** @type {number} */ (root.oy) }
    : center(node);
  return contains(group, anchor.x, anchor.y);
}

/** @param {CanvasNode | null | undefined} group @returns {string[]} */
function groupExclusions(group) {
  const ids = group?.folioGroupExclusions;
  return Array.isArray(ids) && ids.every(id => typeof id === "string") ? ids : [];
}

/** @param {CanvasNode} group @param {string[]} ids @returns {CanvasNode} */
function withGroupExclusions(group, ids) {
  const previous = groupExclusions(group);
  if (ids.length === previous.length && ids.every((id, i) => id === previous[i])) return group;
  const next = { ...group };
  if (ids.length) next.folioGroupExclusions = ids;
  else delete next.folioGroupExclusions;
  return next;
}

/** @param {CanvasNode} group @param {Map<string, string>} ids @param {Map<string, CanvasNode>} existing @returns {CanvasNode} */
function remapGroupExclusions(group, ids, existing) {
  if (group.type !== "group") return group;
  const exclusions = groupExclusions(group).flatMap((id) => {
    /** @type {string[]} */
    const matches = [];
    if (ids.has(id)) matches.push(/** @type {string} */ (ids.get(id)));
    if (geometricallyInside(group, /** @type {CanvasNode} */ (existing.get(id)))) matches.push(id);
    return matches;
  });
  return withGroupExclusions(group, exclusions);
}

/** @param {CanvasNode} group @param {CanvasNode} node @returns {boolean} */
function memberOf(group, node) {
  return geometricallyInside(group, node) && !groupExclusions(group).includes(node.id);
}

/** @param {CanvasNode[]} nodes @param {string} id @returns {string[]} */
function groupMembers(nodes, id) {
  const group = nodes.find(node => node.id === id && node.type === "group");
  if (!group) return [];
  /** @type {Set<string>} */
  const visited = new Set([id]);
  /** @type {CanvasNode[]} */
  const pending = [group];
  while (pending.length) {
    const parent = pending.pop();
    for (const node of nodes) {
      if (visited.has(node.id) || !memberOf(/** @type {CanvasNode} */ (parent), node)) continue;
      visited.add(node.id);
      if (node.type === "group") pending.push(node);
    }
  }
  return nodes.filter(node => node.id !== id && visited.has(node.id)).map(node => node.id);
}

/**
 * @param {CanvasNode[]} beforeNodes
 * @param {CanvasNode[]} afterNodes
 * @param {Iterable<string>} changedIds
 * @param {FitOptions} options
 * @returns {CanvasNode[]}
 */
function fitGroups(beforeNodes, afterNodes, changedIds, { quiet = false, movedIds = [] } = {}) {
  if (quiet) return afterNodes;
  /** @type {Set<string>} */
  const changed = new Set(changedIds);
  if (!changed.size) return afterNodes;

  /** @type {Set<string>} */
  const moved = new Set(movedIds);
  /** @type {Map<string, CanvasNode>} */
  const before = new Map(beforeNodes.map(node => [node.id, node]));
  /** @type {Map<string, number>} */
  const indexes = new Map(afterNodes.map((node, index) => [node.id, index]));
  /** @type {Map<string, GroupFitState>} */
  const groups = new Map();
  for (const group of afterNodes) {
    if (group.type !== "group" || group.folio?.kind === "column" || changed.has(group.id) || !isRect(group)) continue;
    const original = /** @type {CanvasNode} */ (before.get(group.id));
    /** @type {Set<string>} */
    const members = new Set();
    /** @type {Set<string>} */
    const excluded = new Set(groupExclusions(group));
    let affected = false;
    for (const node of afterNodes) {
      const wasMember = memberOf(original, /** @type {CanvasNode} */ (before.get(node.id)));
      const isMember = changed.has(node.id)
        ? geometricallyInside(group, node) && (moved.has(node.id) || !excluded.has(node.id))
        : wasMember;
      if (isMember) members.add(node.id);
      if (changed.has(node.id) && (wasMember || isMember)) affected = true;
    }
    if (!affected) {
      for (const id of changed) {
        if (!indexes.has(id) && memberOf(original, /** @type {CanvasNode} */ (before.get(id)))) {
          affected = true;
          break;
        }
      }
    }
    groups.set(group.id, { members, affected });
  }

  /** @type {Set<string>} */
  const visited = new Set();
  /** @type {Set<string>} */
  const fitted = new Set();
  /** @param {string} id @returns {boolean} */
  function fit(id) {
    const group = groups.get(id);
    if (!group || visited.has(id)) return fitted.has(id);
    visited.add(id);
    let affected = group.affected;
    for (const child of group.members) {
      if (fit(child)) affected = true;
    }
    if (!affected) return false;

    const index = /** @type {number} */ (indexes.get(id));
    const node = afterNodes[index];
    const bounds = boundsOf([...group.members].map(member => afterNodes[/** @type {number} */ (indexes.get(member))]));
    /** @type {Record<string, number>} */
    const dimensions = bounds ? {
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

/** @param {CanvasNode[]} nodes @param {number} x @param {number} y @returns {CanvasNode | undefined} */
function nodeAt(nodes, x, y) {
  /** @type {CanvasNode | undefined} */
  let group;
  /** @type {CanvasNode | undefined} */
  let column;
  for (let index = nodes.length - 1; index >= 0; index--) {
    const node = nodes[index];
    if (!isRect(node) || !contains(node, x, y)) continue;
    if (node.type !== "group") return node;
    if (node.folio?.kind === "column") column ??= node;
    else group ??= node;
  }
  return column ?? group;
}

/** @param {CanvasNode | null | undefined} node @returns {node is CanvasNode & {type:"group", folio:{kind:"column"}}} */
function isColumn(node) {
  return node?.type === "group" && node.folio?.kind === "column" && /** @type {boolean} */ (isRect(node));
}
/** A container's body band: as tall as its text measured when last edited (`folio.descriptionHeight`);
 *  a body written before that was measured keeps the old fixed band. No body, no band. */
/** @param {CanvasNode | null | undefined} node @returns {number} */
function columnBodyHeight(node) {
  if (typeof node?.folio?.description !== "string" || !node.folio.description.trim()) return 0;
  const measured = Number(node.folio.descriptionHeight);
  return Number.isFinite(measured) && measured > 0 ? Math.round(measured) : COLUMN_DESCRIPTION;
}
/** @param {CanvasNode | null | undefined} node @returns {number} */
function columnHeader(node) {
  return COLUMN_HEADER + columnBodyHeight(node);
}

/**
 * Where a container's content stream takes something new at height `y`: its slot among the
 * cards (`index`) and the middle of that gap (`y`). `body` is true above the first card of a
 * container with no body yet, where a double click starts the body instead.
 * @param {CanvasNode[]} nodes @param {CanvasNode} column @param {number} y @returns {ColumnSlot}
 */
function columnSlotAt(nodes, column, y) {
  const members = columnContents(nodes).get(column.id) ?? [];
  const top = column.y + columnHeader(column);
  const index = members.filter(node => node.y + node.height / 2 < y).length;
  const preceding = index ? members[index - 1].y + members[index - 1].height : top;
  const following = members[index]?.y ?? Math.min(column.y + column.height, preceding + 2 * COLUMN_GAP);
  return {
    index,
    y: (preceding + following) / 2,
    preceding,
    body: !columnBodyHeight(column) && index === 0,
  };
}

/** @param {CanvasNode[]} nodes @returns {Map<string, CanvasNode[]>} */
function columnContents(nodes) {
  const columns = nodes.filter(isColumn).reverse();
  /** @type {Map<string, CanvasNode[]>} */
  const byColumn = new Map(columns.map(column => [column.id, []]));
  for (const node of nodes) {
    if (node.type === "group" || !isRect(node)) continue;
    const column = columns.find(candidate =>
      node.y >= candidate.y + columnHeader(candidate) && containsRect(candidate, node)
    );
    if (column) /** @type {CanvasNode[]} */ (byColumn.get(column.id)).push(node);
  }
  for (const members of byColumn.values()) members.sort((a, b) => a.y - b.y || a.x - b.x);
  return byColumn;
}

/** @param {CanvasNode[]} nodes @param {Iterable<string>} movingIds @param {number} x @param {number} y @returns {DropTarget | null} */
function columnDropTarget(nodes, movingIds, x, y) {
  /** @type {Set<string>} */
  const moving = new Set(movingIds);
  if (!nodes.some(node => moving.has(node.id) && node.type !== "group" && isRect(node))) return null;
  const column = /** @type {CanvasNode[] & FindLastCanvasNodes} */ (nodes).findLast(node => isColumn(node) && !moving.has(node.id) && contains(node, x, y));
  if (!column) return null;
  const members = /** @type {CanvasNode[]} */ (columnContents(nodes).get(column.id)).filter(node => !moving.has(node.id));
  const next = members.findIndex(node => y < center(node).y);
  const index = next < 0 ? members.length : next;
  const preceding = index ? members[index - 1].y + members[index - 1].height : column.y + columnHeader(column);
  const following = members[index]?.y ?? preceding + COLUMN_GAP;
  return { id: column.id, index, y: (preceding + following) / 2 };
}

/** @type {(beforeNodes: CanvasNode[], afterNodes: CanvasNode[], changedIds: Iterable<string>, options?: LayoutOptions) => Set<string>} */
function layoutColumns(beforeNodes, afterNodes, changedIds, { drop, resizeColumns = false } = {}) {
  /** @type {Set<string>} */
  const directlyChanged = new Set(changedIds);
  /** @type {Set<string>} */
  const changed = new Set(directlyChanged);
  if (!changed.size) return changed;
  const beforeContents = columnContents(beforeNodes);
  /** @type {Map<string, CanvasNode>} */
  const previousColumns = new Map(beforeNodes.filter(isColumn).map(column => [column.id, column]));
  /** @type {Map<string, number>} */
  const indexes = new Map(afterNodes.map((node, index) => [node.id, index]));
  /** @type {CanvasNode[]} */
  const moving = drop === undefined ? [] : afterNodes.filter(node =>
    changed.has(node.id) && node.type !== "group" && isRect(node)
  ).sort((a, b) => a.y - b.y || a.x - b.x);
  /** @type {Set<string>} */
  const movedIds = new Set(moving.map(node => node.id));

  /** @param {string} id @param {Record<string, number>} geometry @returns {void} */
  function write(id, geometry) {
    const index = /** @type {number} */ (indexes.get(id));
    const node = afterNodes[index];
    if (Object.keys(geometry).every(key => node[key] === geometry[key])) return;
    afterNodes[index] = { ...node, ...geometry };
    changed.add(id);
  }

  for (const column of afterNodes) {
    if (!isColumn(column)) continue;
    const original = previousColumns.get(column.id);
    const headerChanged = original && columnHeader(original) !== columnHeader(column);
    const previous = beforeContents.get(column.id) ?? [];
    // A container given a new width brings its cards to it.
    const widened = original && original.width !== column.width && previous.length;
    const resized = (resizeColumns && directlyChanged.has(column.id) && previous.length) || widened;
    if (directlyChanged.has(column.id) && !headerChanged && !resized) continue;
    /** @type {CanvasNode[]} */
    const incoming = drop?.id === column.id ? moving : [];
    if (!headerChanged && !resized && !incoming.length && !previous.some(node => changed.has(node.id))) continue;

    const children = previous
      .filter(node => indexes.has(node.id) && !movedIds.has(node.id))
      .map(node => afterNodes[/** @type {number} */ (indexes.get(node.id))])
      .filter(isRect);
    if (incoming.length) {
      const index = Number.isInteger(/** @type {Pick<DropTarget, "id" | "index">} */ (drop).index) ? clamp(/** @type {Pick<DropTarget, "id" | "index">} */ (drop).index, 0, children.length) : children.length;
      children.splice(index, 0, ...incoming);
    }

    // Cards fill the container's inner width; the container keeps the width it was given.
    let y = column.y + columnHeader(column) + COLUMN_GAP;
    const width = Math.max(40, column.width - 2 * COLUMN_GAP);
    for (const child of children) {
      write(child.id, { x: column.x + COLUMN_GAP, y, width });
      y += child.height + COLUMN_GAP;
    }
    write(column.id, { height: Math.max(COLUMN_MIN_HEIGHT, y - column.y) });
  }
  return changed;
}

/** @param {Side | string | undefined} side @returns {Side | undefined} */
function knownSide(side) {
  return SIDES.includes(/** @type {Side} */ (side)) ? /** @type {Side} */ (side) : undefined;
}

/**
 * One end of an edge. A card end is `fromNode`/`toNode` with an optional side, and in `folio` the
 * position along that side (`fromT`), a mind-map topic (`fromTopic`) and `fromFloat` when it
 * follows the card's nearest side. A free end has no card and its point in `folio.from` ({x, y}).
 * @param {CanvasEdge} edge @param {"from" | "to"} name @param {Map<string, CanvasNode>} nodes
 * @param {TopicRect | undefined} topicRect @returns {Endpoint | null}
 */
function endpoint(edge, name, nodes, topicRect) {
  /** @type {FolioEdgeData} */
  const folio = edge.folio ?? {};
  const nodeId = edge[/** @type {"fromNode"|"toNode"} */ (name + "Node")];
  const node = nodes.get(nodeId);
  if (!isRect(node)) {
    const free = /** @type {Point | undefined} */ (folio[name]);
    return Number.isFinite(free?.x) && Number.isFinite(free?.y) ? { point: { x: /** @type {Point} */ (free).x, y: /** @type {Point} */ (free).y }, mode: "free" } : null;
  }
  const side = knownSide(edge[/** @type {"fromSide"|"toSide"} */ (name + "Side")]);
  const floating = folio[name + "Float"] === true || !side;
  const t = folio[/** @type {"fromT"|"toT"} */ (name + "T")];
  const topic = folio[/** @type {"fromTopic"|"toTopic"} */ (name + "Topic")];
  const topicBounds = /** @type {Rect | null | undefined} */ (typeof topic === "string" && topicRect?.(/** @type {CanvasNode} */ (node), topic));
  const topicId = isRect(topicBounds) ? topic : undefined;
  return {
    node: topicId ? { .../** @type {Rect} */ (topicBounds), id: JSON.stringify([nodeId, topicId]) } : /** @type {CanvasNode} */ (node),
    nodeId,
    topicId,
    side,
    mode: floating ? "float" : "pin",
    t: Number.isFinite(t) ? clamp(/** @type {number} */ (t), 0, 1) : 0.5
  };
}

/** @param {{ node?: Rect, point?: Point }} end @param {Side | undefined} side @param {number} [t] @returns {Point} */
function port(end, side, t = 0.5) {
  if (!end.node) return /** @type {Point} */ (end.point);
  const { x, y, width, height } = end.node;
  if (side === "left") return { x, y: y + height * t };
  if (side === "right") return { x: x + width, y: y + height * t };
  if (side === "top") return { x: x + width * t, y };
  return { x: x + width * t, y: y + height };
}

/** @param {Rect} node @param {Point} point @returns {NearestPort} */
function nearestPort(node, point) {
  /** @type {NearestPort | undefined} */
  let nearest;
  for (const side of SIDES) {
    const horizontal = side === "top" || side === "bottom";
    const t = clamp(horizontal ? (point.x - node.x) / node.width : (point.y - node.y) / node.height, 0, 1);
    const anchor = port(/** @type {Endpoint} */ ({ node }), side, t);
    const distance = Math.hypot(point.x - anchor.x, point.y - anchor.y);
    if (!nearest || distance < nearest.distance) nearest = { side, t, anchor, distance };
  }
  // SIDES contains all four sides, so the first iteration always sets nearest.
  return /** @type {NearestPort} */ (nearest);
}

/** @param {Endpoint} end @returns {Point} */
function endpointCenter(end) {
  return end.node ? center(end.node) : end.point;
}

/** @param {Point} a @param {Point} b @returns {Point} */
function delta(a, b) {
  return { x: b.x - a.x, y: b.y - a.y };
}

/** @param {Point} a @param {Point} b @returns {number} */
function dot(a, b) {
  return a.x * b.x + a.y * b.y;
}

/** @param {Point} point @param {Point} vector @param {number} distance @returns {Point} */
function shift(point, vector, distance) {
  return { x: point.x + vector.x * distance, y: point.y + vector.y * distance };
}

/** @param {Point} a @param {Point} b @returns {Point} */
function midpoint(a, b) {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/** @param {Point} vector @returns {number} */
function length(vector) {
  return Math.hypot(vector.x, vector.y);
}

/** @param {Endpoint} a @param {Endpoint} b @returns {boolean} */
function sameAnchor(a, b) {
  return !!a.node && !!b.node && a.nodeId === b.nodeId && a.topicId === b.topicId;
}

/** @param {Endpoint} end @param {Side | undefined} side @param {Endpoint} other @returns {boolean} */
function faces(end, side, other) {
  if (!side || sameAnchor(end, other)) return false;
  return dot(/** @type {Point} */ (NORMAL[side]), delta(endpointCenter(end), endpointCenter(other))) > 0;
}

/** @param {Endpoint} end @param {Endpoint} other @param {Side | undefined} previous @param {boolean} manual @returns {Array<Side | undefined>} */
function sideChoices(end, other, previous, manual) {
  if (!end.node) return [undefined];
  if (manual && end.side) return [end.side];
  if (end.mode === "pin" && faces(end, end.side, other)) return [end.side];
  if (faces(end, previous, other)) return [previous];
  return SIDES;
}

/** @param {Endpoint} end @returns {number} */
function portFraction(end) {
  return end.mode === "pin" ? end.t : 0.5;
}

/** @param {Endpoint} end @param {Endpoint} other @param {Side | undefined} side @param {Point} point @param {Point} oppositePoint @returns {number} */
function directionCost(end, other, side, point, oppositePoint) {
  if (!side) return 0;
  const vector = delta(point, oppositePoint);
  const backwards = Math.max(0, -dot(/** @type {Point} */ (NORMAL[side]), vector));
  const behindCenter = faces(end, side, other) ? 0 : 44;
  const pin = end.mode === "pin" && end.side !== side ? PIN_PENALTY : 0;
  return backwards * 3 + behindCenter + pin;
}

/** @param {Route} route @param {PreviousRoute | undefined} previous @returns {SidePair[]} */
function sidePairs(route, previous) {
  const { from, to, edge } = route;
  const manual = edge.folio?.autoRoute === false;
  const priorFrom = previous?.fromNodeId === from.nodeId && previous?.fromTopicId === from.topicId
    ? previous?.fromSide : undefined;
  const priorTo = previous?.toNodeId === to.nodeId && previous?.toTopicId === to.topicId
    ? previous?.toSide : undefined;
  /** @type {SidePair[]} */
  const pairs = [];
  for (const fromSide of sideChoices(from, to, priorFrom, manual)) {
    for (const toSide of sideChoices(to, from, priorTo, manual)) {
      const start = port(from, fromSide, portFraction(from));
      const end = port(to, toSide, portFraction(to));
      let score = length(delta(start, end))
        + directionCost(from, to, fromSide, start, end)
        + directionCost(to, from, toSide, end, start);
      if (sameAnchor(from, to) && fromSide === toSide) score += 160;
      if (priorFrom && fromSide !== priorFrom) score += 4;
      if (priorTo && toSide !== priorTo) score += 4;
      pairs.push({ fromSide, toSide, score });
    }
  }
  return pairs.sort((a, b) => a.score - b.score);
}

/** @param {Route} route @param {(name: "from" | "to", end: Endpoint, other: Endpoint) => void} callback @returns {void} */
function eachEnd(route, callback) {
  callback("from", route.from, route.to);
  callback("to", route.to, route.from);
}

/** @param {Route[]} routes @returns {void} */
function distributePorts(routes) {
  /** @type {Map<string, SocketNeighbor[]>} */
  const sockets = new Map();
  for (const route of routes) {
    if (route.edge.folio?.autoRoute === false) continue;
    eachEnd(route, (name, end, other) => {
      const side = route[name + "Side"];
      if (!side || end.mode !== "float") return;
      const key = JSON.stringify([/** @type {AnchoredEndpoint["node"]} */ (end.node).id, side]);
      const neighbors = sockets.get(key) ?? [];
      const otherCenter = endpointCenter(other);
      const order = side === "left" || side === "right" ? otherCenter.y : otherCenter.x;
      neighbors.push({ route, name, order });
      sockets.set(key, neighbors);
    });
  }
  for (const neighbors of sockets.values()) {
    if (neighbors.length < 2) continue;
    neighbors.sort((a, b) => a.order - b.order || String(a.route.edge.id).localeCompare(String(b.route.edge.id)));
    const step = Math.min(0.28, 0.8 / (neighbors.length - 1));
    neighbors.forEach(({ route, name }, index) => {
      route[name + "T"] = 0.5 + step * (index - (neighbors.length - 1) / 2);
      route[name + "Crowded"] = true;
    });
  }
}

/** @param {Route[]} routes @returns {void} */
function assignLanes(routes) {
  /** @type {Map<string, Route[]>} */
  const parallel = new Map();
  for (const route of routes) {
    if (!route.from.node || !route.to.node) continue;
    const pair = [/** @type {AnchoredEndpoint["node"]} */ (route.from.node).id, /** @type {AnchoredEndpoint["node"]} */ (route.to.node).id].sort();
    const key = JSON.stringify(pair);
    const siblings = parallel.get(key) ?? [];
    siblings.push(route);
    parallel.set(key, siblings);
  }
  for (const siblings of parallel.values()) {
    if (siblings.length < 2) continue;
    siblings.sort((a, b) => String(a.edge.id).localeCompare(String(b.edge.id)));
    siblings.forEach((route, index) => {
      if (route.edge.folio?.autoRoute === false || route.edge.folio?.manualBend) return;
      const middle = index - (siblings.length - 1) / 2;
      route.lane = Math.sign(middle) * Math.ceil(Math.abs(middle)) * 8;
    });
  }
}

/** @param {Route} route @param {number} zoom @returns {void} */
function alignPorts(route, zoom) {
  const { from, to, fromSide, toSide } = route;
  if (!from.node || !to.node || route.lane || route.edge.folio?.manualBend || route.edge.folio?.autoRoute === false
    || (route.fromCrowded && route.toCrowded)) return;
  const opposite = (fromSide === "left" && toSide === "right") || (fromSide === "right" && toSide === "left")
    || (fromSide === "top" && toSide === "bottom") || (fromSide === "bottom" && toSide === "top");
  if (!opposite) return;
  const horizontal = fromSide === "left" || fromSide === "right";
  const axis = horizontal ? "y" : "x";
  const extent = horizontal ? "height" : "width";
  if (!from.node[extent] || !to.node[extent]) return;
  const a = port(from, fromSide, route.fromT)[axis];
  const b = port(to, toSide, route.toT)[axis];
  if (Math.abs(a - b) * zoom > ALIGN_SCREEN) return;
  const low = Math.max(from.node[axis], to.node[axis]);
  const high = Math.min(from.node[axis] + from.node[extent], to.node[axis] + to.node[extent]);
  if (low > high) return;
  const preferred = route.fromCrowded ? a : route.toCrowded ? b : (a + b) / 2;
  const aligned = clamp(preferred, low, high);
  if ((route.fromCrowded || route.toCrowded) && aligned !== preferred) return;
  route.fromT = (aligned - from.node[axis]) / from.node[extent];
  route.toT = (aligned - to.node[axis]) / to.node[extent];
}

/** @param {Point} a @param {Point} b @param {Point} c @param {Point} d @returns {Point[]} */
function cubicSamples(a, b, c, d) {
  return Array.from({ length: 13 }, (_, index) => {
    const t = index / 12;
    const s = 1 - t;
    const factors = [s ** 3, 3 * s * s * t, 3 * s * t * t, t ** 3];
    const points = [a, b, c, d];
    return points.reduce((result, point, i) => shift(result, point, factors[i]), { x: 0, y: 0 });
  });
}

/** @param {Point} point @returns {string} */
function fmt(point) {
  return point.x + " " + point.y;
}

/** @param {Point[]} points @returns {Path} */
function polyline(points) {
  return { d: "M " + points.map(fmt).join(" L "), samples: points };
}

/** @param {Point} a @param {Point} b @param {Point} mid @param {Point} startNormal @param {Point} endNormal @param {boolean} bent @returns {Path} */
function elbowPath(a, b, mid, startNormal, endNormal, bent) {
  const distance = clamp(length(delta(a, b)) * 0.2, 16, 48);
  /** @param {Point} normal @returns {Point} */
  const orthogonal = normal => Math.abs(normal.x) >= Math.abs(normal.y)
    ? { x: Math.sign(normal.x), y: 0 }
    : { x: 0, y: Math.sign(normal.y) };
  const start = shift(a, orthogonal(startNormal), distance);
  const end = shift(b, orthogonal(endNormal), distance);
  /** @type {Point[]} */
  const points = [a, start];
  // Without a bend, take the plainest orthogonal route: one that never runs back over itself
  // (a fixed channel could overshoot past the exit stub and return).
  if (!bent) {
    /** @type {Point[][]} */
    const routes = [
      [{ x: mid.x, y: start.y }, { x: mid.x, y: end.y }],
      [{ x: start.x, y: mid.y }, { x: end.x, y: mid.y }],
      [{ x: end.x, y: start.y }],
      [{ x: start.x, y: end.y }],
    ].map(corners => [a, start, ...corners, end, b]);
    const best = /** @type {[number, Point[]][]} */ (routes.map(route => [elbowCost(route), route])).sort((p, q) => p[0] - q[0])[0][1];
    return polyline(best.filter((point, index) => !index || length(delta(point, best[index - 1])) > 1e-6));
  }
  const horizontal = start.x === a.x && end.x === b.x;
  if (horizontal) {
    points.push({ x: start.x, y: mid.y });
    if (bent) points.push(mid);
    points.push({ x: end.x, y: mid.y });
  } else {
    points.push({ x: mid.x, y: start.y });
    if (bent) points.push(mid);
    points.push({ x: mid.x, y: end.y });
  }
  points.push(end, b);
  return polyline(points.filter((point, index) => !index || length(delta(point, points[index - 1])) > 1e-6));
}

/** Length plus heavy costs for reversing along a line and for diagonal steps, and a small cost per bend. */
/** @param {Point[]} route @returns {number} */
function elbowCost(route) {
  const points = route.filter((point, index) => !index || length(delta(point, route[index - 1])) > 1e-6);
  let cost = 0;
  /** @type {Point | null} */
  let previous = null;
  for (let i = 1; i < points.length; i++) {
    const step = delta(points[i - 1], points[i]);
    const size = length(step);
    cost += size;
    if (Math.abs(step.x) > 1e-6 && Math.abs(step.y) > 1e-6) cost += 1e6;
    const direction = { x: Math.sign(Math.round(step.x * 1e3)), y: Math.sign(Math.round(step.y * 1e3)) };
    if (previous) {
      if (direction.x === -previous.x && direction.y === -previous.y) cost += 1e4;
      else if (direction.x !== previous.x || direction.y !== previous.y) cost += 8;
    }
    previous = direction;
  }
  return cost;
}

/** @param {Point[]} samples @returns {PathMetrics} */
function sampleMetrics(samples) {
  /** @type {Segment[]} */
  const segments = [];
  let distance = 0;
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  samples.forEach((point, index) => {
    left = Math.min(point.x, left);
    top = Math.min(point.y, top);
    right = Math.max(point.x, right);
    bottom = Math.max(point.y, bottom);
    if (!index) return;
    const previous = samples[index - 1];
    const vector = delta(previous, point);
    const size = length(vector);
    if (!size) return;
    segments.push({ start: previous, end: point, vector, size });
    distance += size;
  });
  const bounds = { x: left, y: top, width: right - left, height: bottom - top };
  return { segments, distance, bounds };
}

/** The point a fraction t (0–1, default the middle) of the way along a sampled path. */
/** @param {Point[]} samples @param {PathMetrics} metrics @param {number} [t] @returns {Point} */
function labelPosition(samples, metrics, t = 0.5) {
  let offset = metrics.distance * t;
  for (const { start, vector, size } of metrics.segments) {
    if (offset <= size) return shift(start, vector, offset / size);
    offset -= size;
  }
  return samples[0];
}

/** @type {(route: Route, options?: ShapeOptions) => ShapeGeometry} */
function shape(route, { lane = route.lane, clearBend = false } = {}) {
  const { from, to, fromSide, toSide, fromT, toT, edge } = route;
  const a = port(from, fromSide, fromT);
  const b = port(to, toSide, toT);
  const chord = delta(a, b);
  const distance = length(chord);
  const axis = distance ? shift({ x: 0, y: 0 }, chord, 1 / distance) : { x: 1, y: 0 };
  const normal = { x: -axis.y, y: axis.x };
  const startNormal = NORMAL[/** @type {string} */ (fromSide)] ?? axis;
  const endNormal = NORMAL[/** @type {string} */ (toSide)] ?? { x: -axis.x, y: -axis.y };
  const firstId = String(from.node?.id ?? "");
  const secondId = String(to.node?.id ?? "");
  const offset = lane * (firstId > secondId ? -1 : 1);
  /** @type {FolioEdgeData} */
  const folio = edge.folio ?? {};
  const bend = clearBend ? undefined : folio.bend;
  const middle = midpoint(a, b);
  const bendPoint = Number.isFinite(bend) ? shift(middle, normal, /** @type {number} */ (bend)) : middle;
  const mid = shift(bendPoint, normal, offset);
  const bent = length(delta(middle, mid)) > 1e-6;
  const style = folio.route;
  /** @type {Path} */
  let path;
  if (style === "straight" || (!style && !from.node && !to.node && !bent)) {
    path = polyline(bent ? [a, mid, b] : [a, b]);
  } else if (style === "elbow") {
    path = elbowPath(a, b, mid, startNormal, endNormal, bent);
  } else {
    const handle = clamp(distance * 0.45, 22, 160);
    let control1 = shift(a, startNormal, handle);
    let control2 = shift(b, endNormal, handle);
    if (sameAnchor(from, to) && fromSide === toSide) {
      const tangent = { x: -startNormal.y, y: startNormal.x };
      control1 = shift(shift(a, startNormal, 52), tangent, 28);
      control2 = shift(shift(b, endNormal, 52), tangent, -28);
    }
    if (bent) {
      const tangent = clamp(distance * 0.2, 12, 75);
      const entry = shift(mid, axis, -tangent);
      const exit = shift(mid, axis, tangent);
      path = {
        d: "M " + fmt(a) + " C " + fmt(control1) + " " + fmt(entry) + " " + fmt(mid)
          + " C " + fmt(exit) + " " + fmt(control2) + " " + fmt(b),
        samples: cubicSamples(a, control1, entry, mid).concat(cubicSamples(mid, exit, control2, b).slice(1))
      };
    } else {
      path = {
        d: "M " + fmt(a) + " C " + fmt(control1) + " " + fmt(control2) + " " + fmt(b),
        samples: cubicSamples(a, control1, control2, b)
      };
    }
  }
  const metrics = sampleMetrics(path.samples);
  // The label sits in the middle unless it was dragged along the line (folio.labelT); the bend handle
  // stays in the middle either way.
  const center = labelPosition(path.samples, metrics);
  const label = Number.isFinite(folio.labelT) ? labelPosition(path.samples, metrics, clamp(/** @type {number} */ (folio.labelT), 0.04, 0.96)) : center;
  const handle = bent ? mid : center;
  return {
    ...path, metrics, lane, x1: a.x, y1: a.y, x2: b.x, y2: b.y,
    x: label.x, y: label.y, labelX: label.x, labelY: label.y, bendX: handle.x, bendY: handle.y,
    fromSide, toSide, fromT, toT,
    fromNodeId: from.nodeId, toNodeId: to.nodeId, fromTopicId: from.topicId, toTopicId: to.topicId
  };
}

/** @param {Point} a @param {Point} b @returns {number} */
function cross(a, b) {
  return a.x * b.y - a.y * b.x;
}

/** @param {ShapeGeometry} route @param {Point} point @returns {boolean} */
function isTerminal(route, point) {
  const atStart = Math.hypot(point.x - route.x1, point.y - route.y1) < 1e-6;
  const atEnd = Math.hypot(point.x - route.x2, point.y - route.y2) < 1e-6;
  return atStart || atEnd;
}

/** @param {Segment} a @param {Segment} b @param {ShapeGeometry} routeA @param {ShapeGeometry} routeB @returns {boolean} */
function segmentsIntersect(a, b, routeA, routeB) {
  const offset = delta(a.start, b.start);
  const product = cross(a.vector, b.vector);
  const eps = 1e-6;
  if (Math.abs(product) < eps) {
    if (Math.abs(cross(offset, a.vector)) >= eps) return false;
    const start = dot(offset, a.vector) / a.size;
    const end = dot(delta(a.start, b.end), a.vector) / a.size;
    return Math.min(a.size, Math.max(start, end)) - Math.max(0, Math.min(start, end)) > eps;
  }
  const ta = cross(offset, b.vector) / product;
  const tb = cross(offset, a.vector) / product;
  if (ta < -eps || ta > 1 + eps || tb < -eps || tb > 1 + eps) return false;
  const point = shift(a.start, a.vector, ta);
  return !(isTerminal(routeA, point) && isTerminal(routeB, point));
}

/** @param {Rect} a @param {Rect} b @returns {boolean} */
function overlap(a, b) {
  return a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height;
}

/** @param {ShapeGeometry} a @param {ShapeGeometry} b @returns {boolean} */
function crosses(a, b) {
  return overlap(a.metrics.bounds, b.metrics.bounds)
    && a.metrics.segments.some(first => b.metrics.segments.some(second => segmentsIntersect(first, second, a, b)));
}

/** @param {Segment} segment @param {Rect} rect @returns {boolean} */
function intersectsInterior(segment, rect) {
  let start = 0;
  let end = 1;
  const inset = 0.01;
  for (const [axis, extent] of /** @type {Array<["x", "width"] | ["y", "height"]>} */ ([["x", "width"], ["y", "height"]])) {
    const low = rect[axis] + inset;
    const high = rect[axis] + rect[extent] - inset;
    if (low >= high) return false;
    const point = segment.start[axis];
    const distance = segment.vector[axis];
    if (Math.abs(distance) < inset) {
      if (point < low || point > high) return false;
    } else {
      const enter = (low - point) / distance;
      const exit = (high - point) / distance;
      start = Math.max(start, Math.min(enter, exit));
      end = Math.min(end, Math.max(enter, exit));
      if (start >= end) return false;
    }
  }
  return true;
}

/**
 * Boxes bucketed on a coarse grid, to find the ones that may meet a given box.
 * @template T
 */
class BoxIndex {
  /** @param {number} [size] */
  constructor(size = 400) {
    /** @type {number} */
    this.size = size;
    /** @type {Map<string, Set<T>>} */
    this.cells = new Map();
    /** @type {Map<T, Rect>} */
    this.boxes = new Map();
  }
  /** @param {Rect} box @returns {string[]} */
  keys(box) {
    /** @type {string[]} */
    const keys = [];
    const s = this.size;
    for (let i = Math.floor(box.x / s); i <= Math.floor((box.x + box.width) / s); i++)
      for (let j = Math.floor(box.y / s); j <= Math.floor((box.y + box.height) / s); j++) keys.push(i + "," + j);
    return keys;
  }
  /** @param {T} item @param {Rect} box @returns {void} */
  insert(item, box) {
    this.boxes.set(item, box);
    for (const key of this.keys(box)) {
      let cell = this.cells.get(key);
      if (!cell) this.cells.set(key, cell = /** @type {Set<T>} */ (new Set()));
      cell.add(item);
    }
  }
  /** @param {T} item @returns {void} */
  remove(item) {
    const box = this.boxes.get(item);
    if (!box) return;
    this.boxes.delete(item);
    for (const key of this.keys(box)) this.cells.get(key)?.delete(item);
  }
  /** Items whose boxes meet `box`, in insertion-independent but stable order. */
  /** @param {Rect} box @returns {T[]} */
  query(box) {
    /** @type {Set<T>} */
    const found = new Set();
    for (const key of this.keys(box)) for (const item of this.cells.get(key) || []) found.add(item);
    return [...found].filter(item => overlap(box, /** @type {Rect} */ (this.boxes.get(item))));
  }
}

/** @param {Route[]} routes @param {Map<string, ShapeGeometry>} output @param {number} zoom @param {CanvasNode[]} nodes @returns {void} */
function optimizeRoutes(routes, output, zoom, nodes) {
  // Only edges and cards whose bounds meet a candidate's bounds can cross or block it, so each
  // edge is checked against those near it instead of against the whole board.
  /** @param {Rect[]} boxes @returns {Rect} */
  const union = (boxes) => {
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (const box of boxes) {
      left = Math.min(left, box.x);
      top = Math.min(top, box.y);
      right = Math.max(right, box.x + box.width);
      bottom = Math.max(bottom, box.y + box.height);
    }
    return { x: left, y: top, width: right - left, height: bottom - top };
  };
  /** @param {Rect} box @returns {boolean} */
  const finite = (box) => [box.x, box.y, box.width, box.height].every(Number.isFinite);
  /** @type {BoxIndex<number>} */
  const cards = new BoxIndex();
  nodes.forEach((node, order) => { if (node.type !== "group" && finite(node)) cards.insert(order, node); });
  /** @type {BoxIndex<string>} */
  const paths = new BoxIndex();
  for (const [id, geometry] of output) if (finite(geometry.metrics.bounds)) paths.insert(id, geometry.metrics.bounds);
  /** @type {string[]} */
  const unindexed = [...output].filter(([, geometry]) => !finite(geometry.metrics.bounds)).map(([id]) => id);
  for (const route of routes) {
    if (route.edge.folio?.autoRoute === false) continue;
    const current = /** @type {ShapeGeometry} */ (output.get(route.edge.id));
    // Conflicts are counted, so the order the near edges come in does not matter.
    /** @param {Rect} box @returns {ShapeGeometry[]} */
    const near = box => (finite(box) ? [...paths.query(box), ...unindexed] : [...output.keys()])
      .map(id => /** @type {ShapeGeometry} */ (output.get(id)))
      .filter(geometry => geometry !== current && overlap(box, geometry.metrics.bounds));
    let others = near(current.metrics.bounds);
    /** @param {ShapeGeometry} candidate @returns {number} */
    const conflicts = candidate => others.filter(other => crosses(candidate, other)).length;
    let best = current;
    let bestConflicts = conflicts(best);
    if (!bestConflicts) continue;
    const length = current.metrics.distance;
    const broad = Math.max(48, length * 0.72);
    const lanes = route.edge.folio?.manualBend
      ? [route.lane]
      : [...new Set([route.lane, 0, -8, 8, -16, 16, -broad / 2, broad / 2, -broad, broad])];
    const clearBends = route.edge.folio?.bend != null && !route.edge.folio.manualBend ? [false, true] : [false];
    const eligibleSides = /** @type {SidePair[]} */ (route.pairs).filter(pair =>
      (!faces(route.from, route.fromSide, route.to) || pair.fromSide === route.fromSide)
      && (!faces(route.to, route.toSide, route.from) || pair.toSide === route.toSide)
    );
    /** @type {ShapeGeometry[]} */
    const candidates = [];
    for (const pair of eligibleSides) {
      for (const lane of lanes) {
        const alternate = { ...route, fromSide: pair.fromSide, toSide: pair.toSide, lane };
        if (pair.fromSide !== route.fromSide) alternate.fromT = portFraction(route.from);
        if (pair.toSide !== route.toSide) alternate.toT = portFraction(route.to);
        alignPorts(alternate, zoom);
        for (const clearBend of clearBends) candidates.push(shape(alternate, { lane, clearBend }));
      }
    }
    const region = union([current, ...candidates].map(candidate => candidate.metrics.bounds));
    others = near(region);
    const blockers = (finite(region) ? cards.query(region).map(order => nodes[order]) : nodes).filter(node =>
      node.id !== route.from.nodeId && node.id !== route.to.nodeId && node.type !== "group" && overlap(node, region));
    // Counts the cards a candidate passes through, stopping once it is past `limit`.
    /** @param {ShapeGeometry} candidate @param {number} [limit] @returns {number} */
    const obstructions = (candidate, limit = Infinity) => {
      let count = 0;
      for (const node of blockers) {
        if (!overlap(node, candidate.metrics.bounds)) continue;
        if (!candidate.metrics.segments.some(segment => intersectsInterior(segment, node))) continue;
        if (++count > limit) break;
      }
      return count;
    };
    const obstructionLimit = obstructions(current);
    for (const candidate of candidates) {
      if (obstructions(candidate, obstructionLimit) > obstructionLimit) continue;
      const count = conflicts(candidate);
      if (count < bestConflicts || (count === bestConflicts && candidate.metrics.distance < best.metrics.distance)) {
        best = candidate;
        bestConflicts = count;
      }
    }
    if (best !== current) {
      paths.remove(route.edge.id);
      output.set(route.edge.id, best);
      if (finite(best.metrics.bounds)) paths.insert(route.edge.id, best.metrics.bounds);
      else unindexed.push(route.edge.id);
    }
  }
}

/** @type {(nodes: CanvasNode[], edges: CanvasEdge[], previousRoutes?: Map<string, PreviousRoute>, options?: RouteOptions) => Map<string, ShapeGeometry>} */
function routeEdges(nodes, edges, previousRoutes, { zoom = 1, optimize = false, topicRect } = {}) {
  /** @type {Map<string, CanvasNode>} */
  const byId = new Map(nodes.map(node => [node.id, node]));
  /** @type {Route[]} */
  const routes = [];
  for (const edge of edges) {
    const from = endpoint(edge, "from", byId, topicRect);
    const to = endpoint(edge, "to", byId, topicRect);
    if (!from || !to) continue;
    /** @type {Route} */
    const route = { edge, from, to, fromT: portFraction(from), toT: portFraction(to), lane: 0 };
    route.pairs = sidePairs(route, previousRoutes?.get(edge.id));
    Object.assign(route, /** @type {SidePair} */ ((/** @type {Route & { pairs: SidePair[] }} */ (route)).pairs[0]));
    if (sameAnchor(from, to) && route.fromSide === route.toSide) {
      if (from.mode === "float") route.fromT = 0.35;
      if (to.mode === "float") route.toT = 0.65;
    }
    routes.push(route);
  }
  distributePorts(routes);
  assignLanes(routes);
  /** @type {Map<string, ShapeGeometry>} */
  const output = new Map();
  for (const route of routes) {
    alignPorts(route, zoom);
    output.set(route.edge.id, shape(route));
  }
  if (optimize) optimizeRoutes(routes, output, zoom, Array.from(byId.values()).filter(isRect));
  return output;
}

export {
  boundsOf, clamp, columnBodyHeight, columnContents, columnDropTarget, columnHeader, columnSlotAt, contains, fitGroups, groupMembers, isRect, layoutColumns, nodeAt, nearestPort,
  remapGroupExclusions, routeEdges
};
