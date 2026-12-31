"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { columnBodyHeight, columnDropTarget, columnHeader, columnSlotAt, columnStackHeight, layoutColumns } = require("../src/layout/columns.ts");
const { fitGroups, groupFrame, groupMembers, groupTitleHeight, remapGroupExclusions, titleRoom } = require("../src/layout/groups.ts");
const { nodeAt } = require("../src/layout/geometry.ts");
const { routeEdges } = require("../src/layout/routing.ts");
const { clampCenter, minimapMapping, mountMinimap } = require("../src/board/minimap.ts");

function rect(id, x, y, width, height, extra = {}) {
  return { id, type: "text", x, y, width, height, ...extra };
}

function group(id, x, y, width, height, kind) {
  return rect(id, x, y, width, height, { type: "group", ...(kind && { folio: { kind } }) });
}

function edge(id, fromNode, toNode, extra = {}) {
  return { id, fromNode, toNode, ...extra };
}

function dimensions(node) {
  return [node.x, node.y, node.width, node.height];
}

test("group membership follows a mind-map root and includes nested groups and columns", () => {
  const outer = group("outer", 0, 0, 300, 300);
  const inner = group("inner", 15, 15, 100, 100);
  const column = group("column", 22, 22, 40, 40, "column");
  const text = rect("text", 24, 24, 10, 10);
  const map = rect("map", 225, 240, 900, 800, { folio: { kind: "mindmap", ox: 15, oy: 8 } });
  const unrelated = rect("unrelated", 310, 300, 20, 20);
  const nodes = [inner, column, text, map, outer, unrelated];
  assert.deepEqual(groupMembers(nodes, "outer"), ["inner", "column", "text", "map"]);
  assert.deepEqual(groupMembers(nodes, "column"), ["text"]);
  assert.deepEqual(groupMembers(nodes, "text"), []);
  assert.equal(nodeAt(nodes, 25, 25).id, "text");
  assert.equal(nodeAt(nodes, 50, 50).id, "column");
  assert.equal(nodeAt(nodes, 210, 210).id, "outer");
});

test("moving nested groups grows the crossed sides and excludes a neighbour covered by the new margin", () => {
  const outer = group("outer", 100, 30, 400, 250);
  const inner = group("inner", 105, 70, 220, 150);
  const member = rect("member", 76, 90, 150, 70);
  const neighbour = rect("neighbour", 25, 100, 60, 50);
  const before = [outer, inner, member, neighbour];
  const moved = ["outer", "inner", "member"];
  const after = before.map(node => moved.includes(node.id) ? { ...node, x: node.x + 20 } : node);
  fitGroups(before, after, moved, { movedIds: moved, growMovedGroups: true });
  assert.deepEqual(dimensions(after[0]), [48, 30, 472, 250]);
  assert.deepEqual(dimensions(after[1]), [72, 70, 273, 150]);
  assert.equal(after[3], neighbour);
  assert.deepEqual(groupMembers(structuredClone(after), "outer"), ["inner", "member"]);
  assert.deepEqual(after[0].folio.groupExclusions, ["neighbour"]);
});

test("moving a group admits a newly enclosed neighbour and retains exclusions for partial overlaps", () => {
  const frame = { ...group("group", 80, 0, 524, 269),
    folio: { groupExclusions: ["near", "other"], future: true } };
  const member = rect("member", 104, 24, 380, 185);
  const near = rect("near", 565, 115, 300, 145);
  const partial = rect("partial", 860, 35, 80, 70);
  const other = rect("other", 400, 100, 60, 40);
  const before = [frame, member, near, partial, other];
  const moved = ["group", "member"];
  const after = before.map(node => moved.includes(node.id) ? { ...node, x: node.x + 300 } : node);
  fitGroups(before, after, moved, { movedIds: moved, growMovedGroups: true });
  assert.deepEqual(dimensions(after[0]), [380, 0, 524, 269]);
  assert.deepEqual(after[0].folio, { groupExclusions: ["partial", "other"], future: true });
  assert.deepEqual(groupMembers(JSON.parse(JSON.stringify(after)), frame.id), ["member", "near"]);
  assert.equal(after[2], near);
});

test("fitting a changed mind-map keeps nearby unchanged cards outside the group calculation", () => {
  const originalGroup = group("g", 0, 0, 100, 100);
  const map = rect("m", 40, 40, 30, 20, { folio: { kind: "mindmap", ox: 5, oy: 5 } });
  const nearby = rect("nearby", 115, 0, 100, 100);
  const before = [originalGroup, map, nearby];
  const expanded = [originalGroup, { ...map, width: 240 }, nearby];
  fitGroups(before, expanded, new Set(["m"]));
  assert.deepEqual(dimensions(expanded[0]), [16, 16, 288, 68]);
  assert.deepEqual(dimensions(originalGroup), [0, 0, 100, 100]);
  assert.equal(expanded[2], nearby);
});

test("a frame that grows over a stationary neighbour keeps it separate on reopen, copy and drag-in", () => {
  const frame = { ...group("g", 0, 0, 180, 160), folio: { futureStyle: true } };
  const map = rect("map", 30, 40, 42, 60, { folio: { kind: "mindmap", ox: 35, oy: 35 } });
  const neighbour = rect("near", 185, 45, 70, 50);
  const before = [frame, map, neighbour];
  const expanded = fitGroups(before, [frame, { ...map, width: 420 }, neighbour], [map.id]);
  const reopened = JSON.parse(JSON.stringify(expanded));
  const [fittedFrame, fittedMap, outside] = reopened;
  assert.deepEqual(groupMembers(reopened, frame.id), [map.id]);
  assert.deepEqual(fittedFrame.folio.groupExclusions, [outside.id]);
  assert.deepEqual(fittedFrame.folio, { ...frame.folio, groupExclusions: [outside.id] });
  assert.deepEqual(outside, neighbour);
  assert.ok(!Object.hasOwn(frame.folio, "groupExclusions"));

  const copied = { ...fittedFrame, id: "copy", x: fittedFrame.x + 32, y: fittedFrame.y + 32 };
  const pastedIds = new Map([[outside.id, "near-copy"]]);
  assert.deepEqual(remapGroupExclusions(copied, pastedIds, new Map()).folio.groupExclusions, ["near-copy"]);
  assert.deepEqual(remapGroupExclusions(copied, new Map(), new Map([[outside.id, outside]])).folio.groupExclusions, [outside.id]);
  assert.ok(!Object.hasOwn(remapGroupExclusions(copied, new Map(), new Map()).folio, "groupExclusions"));

  const edited = fitGroups(reopened, [fittedFrame, fittedMap, { ...outside, text: "edited in place" }], [outside.id]);
  assert.deepEqual(groupMembers(edited, frame.id), [map.id]);
  const dropped = fitGroups(reopened, [fittedFrame, fittedMap, { ...outside, x: 195 }], [outside.id], { movedIds: [outside.id] });
  assert.deepEqual(groupMembers(dropped, frame.id), [map.id, outside.id]);
  assert.ok(!Object.hasOwn(dropped[0].folio, "groupExclusions"));
});

test("removing or dragging out a member refits the old group and caps empty size", () => {
  const frame = group("g", 0, 0, 500, 400);
  const stay = rect("stay", 30, 50, 80, 90);
  const leave = rect("leave", 320, 200, 120, 120);
  const before = [frame, stay, leave];
  const moved = [frame, stay, { ...leave, x: 800 }];
  fitGroups(before, moved, ["leave"]);
  assert.deepEqual(dimensions(moved[0]), [6, 26, 128, 138]);
  const deleted = [frame];
  fitGroups(before, deleted, ["stay", "leave"]);
  assert.deepEqual(dimensions(deleted[0]), [0, 0, 200, 100]);
});

test("nested groups fit inside out and direct or quiet changes preserve group size", () => {
  const outer = group("o", 0, 0, 400, 400);
  const inner = group("i", 100, 100, 100, 100);
  const card = rect("c", 120, 120, 50, 50);
  const before = [outer, inner, card];
  const changed = [outer, inner, { ...card, width: 30 }];
  fitGroups(before, changed, ["c"]);
  assert.deepEqual(dimensions(changed[1]), [96, 96, 78, 98]);
  assert.deepEqual(dimensions(changed[0]), [72, 72, 126, 146]);

  const manual = { ...outer, width: 900 };
  const quiet = [manual, inner, { ...card, width: 30 }];
  fitGroups(before, quiet, ["o", "c"], { quiet: true });
  assert.equal(quiet[0], manual);
  assert.equal(quiet[1], inner);
  fitGroups(before, quiet, ["o", "c"]);
  assert.equal(quiet[0], manual);
  const column = group("i", 100, 100, 100, 100, "column");
  const columns = [column, { ...card, width: 25 }];
  fitGroups([column, card], columns, ["c"]);
  assert.equal(columns[0], column);
});

test("auto-routing distributes floating ports and parallel lanes", () => {
  const nodes = [
    rect("a", 0, 40, 100, 100),
    rect("b", 330, 0, 100, 100),
    rect("c", 330, 120, 100, 100)
  ];
  const distributed = routeEdges(nodes, [edge("e1", "a", "b"), edge("e2", "a", "c")]);
  assert.deepEqual([distributed.get("e1").fromT, distributed.get("e2").fromT], [0.36, 0.64]);
  assert.deepEqual([distributed.get("e1").fromSide, distributed.get("e2").fromSide], ["right", "right"]);
  const parallel = routeEdges(nodes, [edge("e1", "a", "b"), edge("e2", "a", "b")]);
  assert.deepEqual([parallel.get("e1").lane, parallel.get("e2").lane], [-8, 8]);
  assert.notEqual(parallel.get("e1").d, parallel.get("e2").d);
});

test("manual and cached facing sides stick, and reversed native pins reroute", () => {
  const a = rect("a", 0, 0, 100, 100);
  const b = rect("b", 300, 105, 100, 100);
  const native = edge("e1", "a", "b", { fromSide: "bottom", toSide: "right" });
  const before = routeEdges([a, b], [native]).get("e1");
  assert.equal(before.fromSide, "bottom");
  assert.equal(before.toSide, "left");

  const free = edge("e1", "a", "b");
  const cached = routeEdges([a, b], [free], new Map([["e1", before]])).get("e1");
  assert.equal(cached.fromSide, "bottom");
  const manual = { ...native, folio: { autoRoute: false } };
  assert.equal(routeEdges([a, b], [manual]).get("e1").toSide, "right");
  assert.equal(native.toSide, "right");
});

test("ports align within 48 screen pixels and retain explicitly bent geometry", () => {
  const nodes = [rect("a", 0, 0, 100, 100), rect("b", 300, 40, 100, 100)];
  const pin = edge("e1", "a", "b", { fromSide: "right", toSide: "left" });
  const aligned = routeEdges(nodes, [pin]).get("e1");
  assert.equal(aligned.y1, aligned.y2);
  const closer = routeEdges(nodes, [pin], undefined, { zoom: 2 }).get("e1");
  assert.deepEqual([closer.y1, closer.y2], [50, 90]);
  const bent = { ...pin, folio: { manualBend: true, bend: -70, route: "straight" } };
  const fixed = routeEdges(nodes, [bent], undefined, { optimize: true }).get("e1");
  assert.deepEqual([fixed.y1, fixed.y2], [50, 90]);
  const corner = fixed.d.match(/^M 100 50 L (\S+) (\S+) L 300 90$/);
  assert.ok(corner, fixed.d);
  assert.ok(Math.abs(Math.hypot(Number(corner[1]) - 200, Number(corner[2]) - 70) - 70) < 0.01);
});

test("nearby top edges line up across unequal card heights without moving manual endpoints", () => {
  const nodes = [rect("a", 0, 0, 220, 100), rect("b", 250, 5, 220, 350)];
  for (const style of ["elbow", "curve", "straight"]) {
    const link = edge("e", "a", "b", { folio: { route: style } });
    const route = routeEdges(nodes, [link]).get("e");
    assert.deepEqual([route.fromSide, route.toSide], ["right", "left"]);
    assert.ok(route.samples.every(point => Math.abs(point.y - 100) < 1e-9), route.d);
  }
  const manual = edge("e", "a", "b", { fromSide: "right", toSide: "left", folio: {
    route: "elbow", autoRoute: false, fromT: 0.4, toT: 0.6,
  } });
  const route = routeEdges(nodes, [manual]).get("e");
  assert.deepEqual([route.y1, route.y2], [40, 215]);
});

test("free endpoints and dangling native references are handled without rewriting edges", () => {
  const nodes = [rect("a", 0, 0, 100, 100)];
  const edges = [
    edge("one-free", "a", undefined, { folio: { to: { x: 240, y: -30 } } }),
    edge("two-free", undefined, undefined, { folio: { from: { x: -4, y: 2 }, to: { x: 10, y: 20 } } }),
    edge("broken", "a", "missing")
  ];
  const data = JSON.stringify(edges);
  const routes = routeEdges(nodes, edges);
  assert.deepEqual([routes.get("one-free").x2, routes.get("one-free").y2], [240, -30]);
  assert.equal(routes.get("two-free").d, "M -4 2 L 10 20");
  assert.equal(routes.has("broken"), false);
  assert.equal(JSON.stringify(edges), data);
});

test("settled crossing cleanup preserves facing sides and avoids routing through an unrelated card", () => {
  const nodes = [
    rect("a", 0, 0, 100, 100), rect("b", 330, 330, 100, 100),
    rect("c", 0, 330, 100, 100), rect("d", 330, 0, 100, 100)
  ];
  const edges = [edge("e1", "a", "b"), edge("e2", "c", "d")];
  const initial = routeEdges(nodes, edges);
  const settled = routeEdges(nodes, edges, initial, { optimize: true });
  const detour = settled.get("e1");
  assert.notEqual(detour.lane, 0);
  assert.equal(detour.fromSide, initial.get("e1").fromSide);
  assert.equal(detour.toSide, initial.get("e1").toSide);
  assert.ok(detour.samples.every(point => !(point.x > 330 && point.x < 430 && point.y > 0 && point.y < 100)));
});

test("the minimap fits the content, and navigation clamps smaller and larger viewports", () => {
  const content = rect("a", 0, 0, 800, 500);
  const view = { x: 0, y: 0, width: 720, height: 387 };
  const mapping = minimapMapping([content], view);
  // The content fills the map along its longer side, with only a small margin.
  const card = mapping.toMini(content);
  assert.ok(card.height > (112 - 16) * 0.8 && card.x >= 0 && card.x + card.width <= 174);
  assert.deepEqual(clampCenter(800, 500, mapping.content, view), { x: 440, y: 306.5 });
  // Zoomed out, the content still fills the map rather than shrinking inside the view.
  const wide = { x: -800, y: -500, width: 2400, height: 1500 };
  assert.deepEqual(minimapMapping([content], wide).toMini(content), card);
  // Zoomed in: a small frame over the content.
  const near = minimapMapping([content], { x: 100, y: 100, width: 80, height: 50 });
  assert.ok(near.toMini({ x: 100, y: 100, width: 80, height: 50 }).width < 20);
  // Panning over the content keeps the scale and the marks where they are.
  const panned = minimapMapping([content], { ...view, x: 60, y: 40 });
  assert.deepEqual(panned.toMini(content), mapping.toMini(content));
  // A view clear of the content widens the map to show both.
  const away = { x: 3000, y: 0, width: 400, height: 300 };
  const far = minimapMapping([content], away).toMini(away);
  assert.ok(far.x + far.width <= 174 + 1e-6 && far.width > 0);

  const broad = { x: -1600, y: -435, width: 7200, height: 3870 };
  const world = { x: 0, y: 0, width: 4000, height: 3000 };
  assert.deepEqual(clampCenter(433, 100, world, broad), { x: 433, y: 1065 });
  assert.deepEqual(clampCenter(5000, 2000, world, broad), { x: 3600, y: 1935 });
});

class SvgStub extends EventTarget {
  constructor() {
    super();
    this.style = {};
    this.attributes = new Map();
    this.children = [];
  }

  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getBoundingClientRect() { return { left: 0, top: 0, width: 174, height: 112 }; }
  append(...nodes) { this.children.push(...nodes.filter(node => !this.children.includes(node))); }
  focus() {}
  setPointerCapture(id) { this.capture = id; }
  hasPointerCapture(id) { return this.capture === id; }
  releasePointerCapture() { this.capture = undefined; }
  remove() { this.removed = true; }
}

function dispatchPointer(svg, type, x, y) {
  const event = new Event(type, { cancelable: true });
  Object.assign(event, { pointerId: 1, button: 0, clientX: x, clientY: y });
  svg.dispatchEvent(event);
}

test("minimap pointer dragging preserves the grabbed offset and ends on cancellation", () => {
  const host = { ownerDocument: { createElementNS: () => new SvgStub() }, append(svg) { this.svg = svg; } };
  const node = rect("a", 0, 0, 4000, 3000);
  const view = { x: -1600, y: -435, width: 7200, height: 3870 };
  const calls = [];
  const map = mountMinimap(host, {
    getNodes: () => [node],
    getView: () => view,
    setCenter(x, y) {
      calls.push({ x, y });
      view.x = x - view.width / 2;
      view.y = y - view.height / 2;
    }
  });
  const { scale } = minimapMapping([node], view);
  dispatchPointer(host.svg, "pointerdown", 87, 56);
  assert.deepEqual(calls, []);
  dispatchPointer(host.svg, "pointermove", 87 - 1567 * scale, -50);
  assert.ok(Math.abs(calls[0].x - 433) < 1e-8);
  assert.equal(calls[0].y, 1065);
  dispatchPointer(host.svg, "pointercancel", 50, 40);
  dispatchPointer(host.svg, "pointermove", 50, 40);
  assert.equal(calls.length, 1);
  assert.equal(host.svg.capture, undefined);
  map.destroy();
  assert.equal(host.svg.removed, true);
});

test("a drop inserts a card at the highlighted slot and its column takes it at its own width", () => {
  const col = group("column", 0, 0, 220, 260, "column");
  const first = rect("first", 12, 56, 100, 40);
  const last = rect("last", 12, 135, 100, 70);
  const incoming = rect("incoming", 250, 40, 280, 110);
  const free = rect("overlap", 210, 120, 90, 45);
  const before = [col, first, last, incoming, free];
  const target = columnDropTarget(before, ["incoming"], 110, 118);
  assert.deepEqual(target, { id: "column", index: 1, y: 115.5 });

  const after = [col, first, last, { ...incoming, x: 12, y: 100 }, free];
  const changed = layoutColumns(before, after, ["incoming"], { drop: target });
  assert.deepEqual(dimensions(after[0]), [0, 0, 220, 312]);
  assert.deepEqual(dimensions(after[1]), [12, 56, 196, 40]);
  assert.deepEqual(dimensions(after[2]), [12, 230, 196, 70]);
  assert.deepEqual(dimensions(after[3]), [12, 108, 196, 110]);
  assert.equal(after[4], free);
  assert.deepEqual([...changed].sort(), ["column", "first", "incoming", "last"]);
  assert.deepEqual(dimensions(col), [0, 0, 220, 260]);
});

test("column reordering, transfer, explicit unsnapping and deletion close the previous gap", () => {
  const col = group("column", 0, 0, 220, 260, "column");
  const next = group("second", 400, 0, 220, 160, "column");
  const a = rect("a", 12, 56, 120, 40);
  const b = rect("b", 12, 108, 120, 60);
  const before = [col, next, a, b];
  const reorderTarget = columnDropTarget(before, ["b"], 80, 60);
  const reordered = [...before];
  layoutColumns(before, reordered, ["b"], { drop: reorderTarget });
  assert.deepEqual([reordered[2].y, reordered[3].y], [128, 56]);

  const transferTarget = columnDropTarget(before, ["a"], 480, 70);
  const transferred = [...before];
  layoutColumns(before, transferred, ["a"], { drop: transferTarget });
  assert.deepEqual([transferred[0].height, transferred[1].height], [128, 108]);
  assert.deepEqual([transferred[2].x, transferred[2].y, transferred[3].y], [412, 56, 56]);

  const free = { ...a, x: 670, y: 80 };
  const released = [col, next, free, b];
  assert.equal(columnDropTarget(before, ["a"], 670, 80), null);
  layoutColumns(before, released, ["a"], { drop: null });
  assert.equal(released[2], free);
  assert.equal(released[3].y, 56);

  const deleted = [col, next, a];
  layoutColumns(before, deleted, ["b"]);
  assert.equal(deleted[0].height, 108);
});

test("an edit reflows the affected column while a dragged whole column keeps its relative layout", () => {
  const col = group("column", 0, 0, 220, 260, "column");
  const a = rect("a", 12, 56, 120, 40);
  const b = rect("b", 12, 108, 120, 60);
  const before = [col, a, b];
  const edited = [col, { ...a, height: 200 }, b];
  layoutColumns(before, edited, ["a"]);
  assert.equal(edited[2].y, 268);
  assert.equal(edited[0].height, 340);
  assert.equal(columnDropTarget(before, ["column"], 120, 120), null);
  const moved = before.map(node => ({ ...node, x: node.x + 90 }));
  layoutColumns(before, moved, ["column", "a", "b"]);
  assert.deepEqual(moved.map(node => node.x), [90, 102, 102]);
  assert.equal(moved[0].height, col.height);
});

test("collective resize keeps container members below the fixed title area", () => {
  const column = group("column", 0, 0, 200, 190, "column");
  const first = rect("a", 12, 56, 100, 40);
  const second = rect("b", 12, 108, 100, 60);
  const before = [column, first, second];
  const after = before.map(node => ({
    ...node, x: Math.round(node.x * .6), y: Math.round(node.y * .6),
    width: Math.round(node.width * .6), height: Math.round(node.height * .6),
  }));
  layoutColumns(before, after, ["column", "a", "b"], { resizeColumns: true });
  assert.deepEqual(after.map(dimensions), [
    [0, 0, 120, 140], [12, 56, 96, 24], [12, 92, 96, 36],
  ]);
});

test("an old container body is as tall as measured, and the free space gives slots between the cards", () => {
  const plain = group("column", 0, 0, 220, 200, "column");
  assert.equal(columnBodyHeight(plain), 0);
  const legacy = { ...plain, folio: { kind: "column", description: "说明" } };
  assert.equal(columnHeader(legacy), 44 + 64);
  const measured = { ...plain, folio: { kind: "column", description: "说明", descriptionHeight: 131.4 } };
  assert.equal(columnHeader(measured), 44 + 131);
  assert.equal(columnBodyHeight({ ...plain, folio: { kind: "column", description: "  ", descriptionHeight: 90 } }), 0);

  // Writing a taller body pushes the cards down; a narrower container narrows them.
  const a = rect("a", 12, 56, 196, 40);
  const b = rect("b", 12, 108, 196, 60);
  const before = [plain, a, b];
  const after = [{ ...measured, width: 180 }, a, b];
  layoutColumns(before, after, ["column"]);
  assert.deepEqual(after.slice(1).map(dimensions), [[12, 187, 156, 40], [12, 239, 156, 60]]);
  assert.equal(after[0].height, 311);

  // A container holds only cards: above the first card, text goes first; elsewhere between cards.
  { const { preceding, ...slot } = columnSlotAt(before, plain, 50); assert.ok(Number.isFinite(preceding)); assert.deepEqual(slot, { index: 0, y: 50 }); }
  { const { preceding, ...slot } = columnSlotAt(before, plain, 100); assert.ok(Number.isFinite(preceding)); assert.deepEqual(slot, { index: 1, y: 102 }); }
  { const { preceding, ...slot } = columnSlotAt(before, plain, 190); assert.ok(Number.isFinite(preceding)); assert.deepEqual(slot, { index: 2, y: 180 }); }
  { const { preceding, ...slot } = columnSlotAt(after, after[0], 200); assert.ok(Number.isFinite(preceding)); assert.deepEqual(slot, { index: 0, y: 181 }); }
});

test("route, floating and topic keys affect drawing while serialized values remain intact", () => {
  const map = rect("map", 100, 200, 300, 190, { folio: { kind: "mindmap" } });
  const card = rect("card", 700, 290, 100, 100);
  const legacy = edge("e", "map", "card", {
    fromSide: "bottom", toSide: "left", folio: {
      route: "straight", fromFloat: true, fromTopic: "topic-a", toT: 0.25, dash: true
    }
  });
  const baseline = JSON.stringify(legacy);
  const topicRect = (node, id) => id === "topic-a"
    ? { x: node.x + 75, y: node.y + 45, width: 80, height: 35 }
    : null;
  const visible = routeEdges([map, card], [legacy], undefined, { zoom: 3, topicRect }).get("e");
  assert.deepEqual([visible.x1, visible.y1, visible.x2, visible.y2], [255, 262.5, 700, 315]);
  assert.deepEqual([visible.fromNodeId, visible.fromTopicId, visible.fromSide], ["map", "topic-a", "right"]);
  assert.match(visible.d, /^M 255 262\.5 L 700 315$/);

  const collapsed = routeEdges([map, card], [legacy], new Map([["e", visible]]), {
    topicRect: () => null
  }).get("e");
  assert.equal(collapsed.fromNodeId, "map");
  assert.equal(collapsed.fromTopicId, undefined);
  assert.equal(collapsed.x1, 400);
  assert.equal(JSON.stringify(legacy), baseline);
});

test("an elbow between two free ends is orthogonal", () => {
  const links = [edge("e", "", "", { folio: { from: { x: 0, y: 0 }, to: { x: 190, y: 140 }, route: "elbow" } })];
  const routes = routeEdges([], links);
  for (const route of routes.values()) {
    assert.deepEqual([route.x1, route.y1, route.x2, route.y2], [0, 0, 190, 140]);
    assert.ok(route.samples.every((point, i, points) =>
      !i || point.x === points[i - 1].x || point.y === points[i - 1].y
    ));
  }
});

test("an elbow from a side exit never runs back over its own stub", () => {
  // The reported case: a container's left side to the bottom of a card above and to its left.
  const top = rect("top", 100, -100, 240, 168);
  const box = rect("box", 288, 240, 352, 380);
  const link = edge("e", "box", "top", { fromSide: "left", toSide: "bottom", folio: { route: "elbow" } });
  const route = routeEdges([top, box], [link]).get("e");
  const points = route.samples;
  assert.ok(points.every((point, i) => !i || point.x === points[i - 1].x || point.y === points[i - 1].y), "path is not orthogonal");
  for (let i = 2; i < points.length; i++) {
    const a = { x: Math.sign(points[i - 1].x - points[i - 2].x), y: Math.sign(points[i - 1].y - points[i - 2].y) };
    const b = { x: Math.sign(points[i].x - points[i - 1].x), y: Math.sign(points[i].y - points[i - 1].y) };
    assert.ok(!(a.x === -b.x && a.y === -b.y && (a.x || a.y)), "path doubles back at point " + (i - 1) + ": " + JSON.stringify(points));
  }
});

function bends(points) {
  let count = 0;
  for (let i = 2; i < points.length; i++) {
    const a = { x: Math.sign(points[i - 1].x - points[i - 2].x), y: Math.sign(points[i - 1].y - points[i - 2].y) };
    const b = { x: Math.sign(points[i].x - points[i - 1].x), y: Math.sign(points[i].y - points[i - 1].y) };
    assert.ok(!(a.x === -b.x && a.y === -b.y && (a.x || a.y)), "path doubles back: " + JSON.stringify(points));
    if (a.x !== b.x || a.y !== b.y) count++;
  }
  return count;
}

test("elbows across a narrow gap between facing cards do not cross their stubs (F-09)", () => {
  const left = rect("left", 0, 0, 200, 120);
  const right = rect("right", 248, 207, 200, 120);
  const link = edge("e", "left", "right", { fromSide: "right", toSide: "left", folio: { route: "elbow", autoRoute: false } });
  const points = routeEdges([left, right], [link]).get("e").samples;
  assert.ok(bends(points) <= 2, JSON.stringify(points));
});

test("curves between facing cards close together never double back", () => {
  for (const gap of [41, 20, 8]) {
    const left = rect("left", 0, 0, 225, 115);
    const right = rect("right", 225 + gap, 0, 320, 110);
    const link = edge("e", "left", "right", { fromSide: "right", toSide: "left" });
    const xs = routeEdges([left, right], [link]).get("e").samples.map(p => p.x);
    for (let i = 1; i < xs.length; i++) assert.ok(xs[i] >= xs[i - 1] - 1e-6, "gap " + gap + " turns back: " + xs.join(","));
  }
});

test("a curve pinned to the top of a card above does not run through that card", () => {
  const deep = rect("deep", 1260, 450, 300, 69);
  const side = rect("side", 1644, 290, 168, 54);
  const link = edge("e", "deep", "side", { toSide: "top", folio: { fromFloat: true, toT: 0.829, autoRoute: false } });
  const route = routeEdges([deep, side], [link]).get("e");
  const inside = route.samples.filter(p => p.x > side.x + 4 && p.x < side.x + side.width - 4 && p.y > side.y + 4 && p.y < side.y + side.height - 4);
  assert.deepEqual(inside, [], "the curve crosses the card it enters, leaving " + route.fromSide);
});

test("one card above several below: elbows leave its bottom, symmetric and without stairs (F-14)", () => {
  const source = rect("s", 300, 0, 240, 100);
  // A table's columns under its heading card: each lies more below the source than beside it.
  const targets = [rect("a", 80, 320, 200, 120), rect("b", 320, 320, 200, 120), rect("c", 560, 320, 200, 120)];
  const links = targets.map(t => edge("e" + t.id, "s", t.id, { folio: { route: "elbow" } }));
  const routes = routeEdges([source, ...targets], links);
  const shapes = targets.map(t => routes.get("e" + t.id));
  for (const shape of shapes) assert.deepEqual([shape.fromSide, shape.toSide], ["bottom", "top"]);
  const counts = shapes.map(shape => bends(shape.samples));
  assert.equal(counts[0], counts[2], "left and right differ: " + counts);
  assert.ok(counts.every(n => n <= 2), "too many bends: " + counts);
  // Spread wider, the outer lines may leave a side, but none doubles back.
  const wide = [rect("a", -200, 260, 200, 120), rect("c", 840, 260, 200, 120)];
  const wideRoutes = routeEdges([source, ...wide], wide.map(t => edge("e" + t.id, "s", t.id, { folio: { route: "elbow" } })));
  for (const t of wide) assert.ok(bends(wideRoutes.get("e" + t.id).samples) <= 2);
});

test("a group round a titled group takes its title in; containers and untitled groups have none", () => {
  const titled = { ...group("inner", 100, 120, 200, 100), label: "Inner" };
  assert.equal(groupTitleHeight(titled), 29);
  assert.equal(groupTitleHeight({ ...titled, folio: { fontSize: 32 } }), Math.ceil(32 * 1.15 * 1.3 + 5));
  assert.equal(groupTitleHeight({ ...titled, label: "" }), 0);
  assert.equal(groupTitleHeight({ ...titled, folio: { kind: "column" } }), 0);
  assert.equal(groupTitleHeight(rect("n", 0, 0, 10, 10, { label: "x" })), 0);
  assert.deepEqual(groupFrame([titled, rect("n", 400, 300, 50, 50)]), { x: 76, y: 120 - 29 - 24, width: 398, height: 350 - 91 + 48 });
  assert.equal(groupFrame([]), null);

  // Fitting the outer group after its titled member moves keeps the title inside.
  const outer = { ...group("outer", 76, 67, 248, 177), label: "Outer" };
  const before = [outer, titled];
  const after = fitGroups(before, [outer, { ...titled, x: 110 }], ["inner"]);
  assert.deepEqual([after[0].x, after[0].y], [86, 120 - 29 - 24]);
});

test("a title grows only into the room over its text: under cards above it and inside the group round it", () => {
  const g = { ...group("g", 0, 100, 400, 100), label: "G" };
  assert.equal(titleRoom([g], g, 1), Infinity);
  // A card 40 above: the title's line and padding fit in what is left.
  const above = rect("a", -20, 0, 100, 60);
  assert.equal(titleRoom([above, g], g, 1), (40 - 5 - 4) / 1.3);
  // Far enough above, it does not count; nor does one beside the group or overlapping it.
  assert.equal(titleRoom([rect("far", 50, -200, 100, 100), rect("beside", 500, 0, 100, 90), rect("over", 300, 90, 50, 50), g], g, 1), Infinity);
  // Over the group's right part, it limits only a title long enough to reach it.
  const right = rect("r", 300, 0, 100, 60);
  assert.equal(titleRoom([right, g], g, 1), (300 - 4) / 1);
  assert.equal(titleRoom([right, g], g, 10), 296 / 10);
  assert.equal(titleRoom([right, g], g, 20), (40 - 5 - 4) / 1.3);
  let asked = 0;
  titleRoom([above, g], g, () => ++asked);
  assert.equal(asked, 0, "the label was measured for a card that starts left of it");
  assert.equal(titleRoom([right, g], g, () => ++asked), 296 / 1);
  assert.equal(asked, 1);
  // Inside a group, the title stays under that group's top edge.
  const outer = group("o", -24, 47, 448, 200);
  assert.equal(titleRoom([outer, g], g, 1), (53 - 5 - 4) / 1.3);
  assert.equal(titleRoom([g], { ...g, folio: { kind: "column" } }, 1), Infinity);
});

test("a container's fitted height is its header and its cards stacked", () => {
  const column = group("c", 0, 0, 200, 900, "column");
  const nodes = [column, rect("a", 12, 56, 176, 60), rect("b", 12, 128, 176, 40)];
  assert.equal(columnStackHeight(nodes, column), 44 + 12 + 60 + 12 + 40 + 12);
  assert.equal(columnStackHeight([column], column), 100);
});

test("hand-placed ends in the middle of facing sides straighten a small step; other places stay", () => {
  const { routeEdges } = require("../src/layout/routing.ts");
  const route = (folio, y) => routeEdges([
    { id: "a", type: "text", text: "", x: 0, y: 0, width: 200, height: 100 },
    { id: "b", type: "text", text: "", x: 400, y, width: 200, height: 100 },
  ], [{ id: "e", fromNode: "a", toNode: "b", fromSide: "right", toSide: "left", folio: { route: "elbow", autoRoute: false, ...folio } }], undefined, { zoom: 1 }).get("e");
  const step = (item) => { const ys = item.d.match(/-?[\d.]+/g).map(Number); return Math.round(Math.abs(ys.at(-1) - ys[1])); };
  assert.equal(step(route({ fromT: 0.5, toT: 0.5 }, 10)), 0);
  assert.equal(step(route({ fromT: 0.5, toT: 0.5 }, 14)), 14);
  assert.equal(step(route({ fromT: 0.4, toT: 0.5 }, 10)), 20);
  assert.equal(step(route({ fromT: 0.5, toT: 0.5, manualBend: true, bend: 20 }, 10)), 10);
});

test("with a grid, containers and groups end on it, whatever its step", () => {
  const { onGrid } = require("../src/layout/geometry.ts");
  const edges = (n) => [n.x, n.y, n.x + n.width, n.y + n.height];
  for (const grid of [16, 20, 24, 32]) {
    const before = [
      { id: "outer", type: "group", x: -40, y: -40, width: 500, height: 500 },
      { id: "col", type: "group", x: 0, y: 0, width: grid * 15, height: 113, folio: { kind: "column" } },
      { id: "a", type: "text", x: 12, y: 56, width: grid * 15 - 24, height: 45 },
    ];
    const after = before.map((n) => n.id === "a" ? { ...n, height: 71 } : n);
    fitGroups(before, after, layoutColumns(before, after, ["a"], { grid }), { grid });
    const [outer, col, a] = after;
    assert.ok([...edges(outer), ...edges(col)].every((v) => onGrid(v, grid)), `off a grid of ${grid}`);
    assert.deepEqual([a.x, a.y, a.height], [12, 56, 71]);
    assert.ok(col.height >= 139 && col.height < 139 + grid);
    // Without a grid the frames are as they were.
    const free = before.map((n) => n.id === "a" ? { ...n, height: 71 } : n);
    layoutColumns(before, free, ["a"]);
    assert.equal(free[1].height, 139);
  }
});

test("a group moved step by step off the grid keeps its size", () => {
  let nodes = [{ id: "g", type: "group", x: 0, y: 0, width: 100, height: 100 }, { id: "a", type: "text", x: 24, y: 24, width: 40, height: 40 }];
  for (let i = 0; i < 50; i++) {
    const after = nodes.map((n) => ({ ...n, x: n.x + 1, y: n.y + 1 }));
    fitGroups(nodes, after, ["g", "a"], { movedIds: ["g", "a"], growMovedGroups: true, grid: 20 });
    nodes = after;
  }
  assert.deepEqual([nodes[0].width, nodes[0].height], [100, 100]);
});
