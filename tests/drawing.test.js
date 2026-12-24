"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { appendStroke, drawingStrokes, nearDrawing, mergeStrokes, newDrawing, penOutline, restyleStrokes, splitStrokes, strokeLook, strokesAt } = require("../src/cards/drawing.ts");

const stroke = (points, extra = {}) => ({ points: points.map(([x, y]) => ({ x, y, pressure: 0 })), width: 4, color: "currentColor", ...extra });

test("a joined stroke grows the card and keeps earlier strokes where they were", () => {
  const first = { id: "d", ...newDrawing(stroke([[100, 100], [140, 120]])) };
  const grown = appendStroke(first, stroke([[80, 150], [120, 170]]));
  assert.ok(grown);
  assert.equal(grown.folio.strokes.length, 2);
  assert.equal(grown.x, 76);
  assert.equal(grown.width, grown.folio.vw);
  assert.equal(grown.height, grown.folio.vh);
  assert.ok(grown.text.startsWith("<svg") && (grown.text.match(/<path/g) || []).length === 2);
  const card = { ...first, ...grown };
  // Both strokes are still hit at their original board positions.
  assert.deepEqual(strokesAt(card, { x: 100, y: 100 }, 2), [0]);
  assert.deepEqual(strokesAt(card, { x: 120, y: 170 }, 2), [1]);
});

test("a resized drawing does not take more strokes", () => {
  const first = { id: "d", ...newDrawing(stroke([[0, 0], [40, 20]])) };
  assert.equal(appendStroke({ ...first, width: first.width * 2 }, stroke([[10, 10], [20, 20]])), null);
});

test("strokes join only near the sketch", () => {
  const card = { x: 0, y: 0, width: 100, height: 50 };
  assert.ok(nearDrawing(card, { x: 140, y: 20 }, 48));
  assert.ok(!nearDrawing(card, { x: 160, y: 20 }, 48));
});

test("strokes without a pen width are not drawn and are kept unchanged", () => {
  const unknown = { w: 2, c: "#000", p: [1, 2, 3, 4] };
  const node = { id: "d", type: "text", x: 10, y: 10, width: 20, height: 20,
    folio: { kind: "drawing", vw: 20, vh: 20, strokes: [unknown] } };
  assert.deepEqual(drawingStrokes(node), []);
  const grown = appendStroke(node, stroke([[0, 0], [5, 5]]));
  assert.deepEqual(grown.folio.strokes[0], unknown);
});

test("pen strokes are filled outlines that follow pressure", () => {
  const line = Array.from({ length: 24 }, (_, i) => ({ x: i * 4, y: 0 }));
  const flat = penOutline(line.map((p) => ({ ...p, pressure: 0 })), 4);
  assert.match(flat, /^M .* Z$/);
  assert.ok(!flat.includes("NaN"));
  const half = (path) => Math.max(...path.match(/-?\d+(\.\d+)?/g).map(Number).filter((_, i) => i % 2 === 1).map(Math.abs));
  // Light then heavy pressure: the heavy stretch is wider than the light one.
  const pressed = penOutline(line.map((p, i) => ({ ...p, pressure: i < 12 ? 0.1 : 1 })), 4);
  const light = penOutline(line.map((p) => ({ ...p, pressure: 0.1 })), 4);
  assert.ok(half(pressed) > half(light));
  // A dot is a round blob as wide as the pen.
  assert.match(penOutline([{ x: 5, y: 5, pressure: 0 }], 4), /a 2 2 0 1 0 4 0/);
  // The highlighter keeps an even stroke.
  const card = newDrawing({ points: line.map((p) => ({ ...p, pressure: 0 })), width: 12, color: "#ff0", highlight: true });
  assert.match(card.text, /stroke-width="12"/);
});

test("keep drawing adds to a resized drawing at its own scale", () => {
  const first = { id: "d", ...newDrawing(stroke([[0, 0], [40, 20]])) };
  const big = { ...first, width: first.width * 2, height: first.height * 2 };
  const grown = appendStroke(big, stroke([[big.x + big.width + 10, big.y + 10], [big.x + big.width + 30, big.y + 30]]), { scaled: true });
  assert.ok(grown);
  // The earlier ink keeps its place and scale on the board.
  assert.equal(grown.x, big.x);
  assert.equal(grown.y, big.y);
  assert.ok(Math.abs(grown.width / grown.folio.vw - 2) < 0.01 && Math.abs(grown.height / grown.folio.vh - 2) < 0.01);
  assert.equal(grown.folio.strokes.length, 2);
  assert.equal(grown.folio.strokes[1].s, 2);
  const card = { ...big, ...grown };
  const end = { x: big.x + big.width + 30, y: big.y + 30 };
  assert.deepEqual(strokesAt(card, end, 3), [1]);
});

test("missing or invalid stroke colours fall back at render time without changing stored strokes", () => {
  const strokes = [{ p: [2, 3, 0], s: 2, future: true }, { p: [1, 2, 0], s: 1, c: null, h: true },
    { p: [0, 1, 0], s: 3, c: "#123456" }];
  const before = structuredClone(strokes);
  const rendered = drawingStrokes({ folio: { strokes } });
  assert.deepEqual(rendered.map(item => item.color), ["currentColor", "currentColor", "#123456"]);
  assert.deepEqual(strokes, before);
});

test("a drawing comes apart into its strokes, each in its place", () => {
  const one = newDrawing({ points: [{ x: 100, y: 100, pressure: 0 }, { x: 180, y: 110, pressure: 0 }], width: 4, color: "currentColor" });
  const two = { ...one, ...appendStroke(one, { points: [{ x: 100, y: 150, pressure: 0 }, { x: 160, y: 190, pressure: 0 }], width: 8, color: "#c00000" }) };
  assert.equal(splitStrokes(one, null), null);
  assert.equal(splitStrokes(two, 7), null);
  two.folio.strokes[1].future = 1;
  two.folio.strokes.push({ kind: "unknown" });
  for (const node of [two, { ...two, width: two.width * 2, height: two.height * 3 }]) {
    const before = structuredClone(node);
    const parts = splitStrokes(node, null);
    assert.deepEqual(node, before);
    assert.deepEqual(parts.map((part) => part.folio.strokes.length), [2, 1]);
    assert.deepEqual(parts[0].folio.strokes[1], { kind: "unknown" });
    assert.equal(parts[1].folio.strokes[0].future, 1);
    const place = (n, index) => { const p = n.folio.strokes[index].p; return [n.x + p[0] * n.width / n.folio.vw, n.y + p[1] * n.height / n.folio.vh].map(Math.round); };
    assert.deepEqual(place(parts[0], 0), place(node, 0));
    assert.deepEqual(place(parts[1], 0), place(node, 1));
    const [rest, taken] = splitStrokes(node, 0);
    assert.deepEqual([rest.folio.strokes.length, taken.folio.strokes.length], [2, 1]);
    assert.deepEqual(place(taken, 0), place(node, 0));
  }
});

test("drawings merge into one, each stroke in its place and size", () => {
  const draw = (x, y, width) => newDrawing({ points: [{ x, y, pressure: 0 }, { x: x + 80, y: y + 10, pressure: 0.5 }], width, color: "currentColor" });
  const seen = (n) => n.folio.strokes.filter((s) => s.p).map(({ s, p }) => {
    const sx = n.width / n.folio.vw, sy = n.height / n.folio.vh;
    return [n.x + p[0] * sx, n.y + p[1] * sy, n.x + p[3] * sx, n.y + p[4] * sy, s * (sx + sy) / 2].map(Math.round);
  });
  const a = draw(100, 100, 4), b = draw(300, 200, 8);
  a.folio.strokes.push({ kind: "unknown" });
  b.folio.strokes[0].future = 1;
  const twice = (n) => ({ ...n, width: n.width * 2, height: n.height * 2 });
  for (const [one, two, units] of [[a, b, 1], [twice(a), twice(b), 2], [a, twice(b), 1]]) {
    const before = structuredClone([one, two]);
    const merged = mergeStrokes([one, two]);
    assert.deepEqual([one, two], before);
    assert.deepEqual(seen(merged), [...seen(one), ...seen(two)]);
    assert.equal(Math.round(merged.width / merged.folio.vw * 100) / 100, units);
    assert.equal(merged.folio.strokes[2].future, 1);
    assert.equal(merged.folio.strokes[2].p[5], 0.5);
    assert.deepEqual(merged.folio.strokes[1], { kind: "unknown" });
  }
});

test("strokes take another pen, width or colour and keep their place on the board", () => {
  const card = { id: "d", ...newDrawing(stroke([[100, 100], [140, 120]])) };
  const two = { ...card, ...appendStroke(card, stroke([[80, 150], [120, 170]], { color: "#c00000" })) };
  two.folio.strokes[1].future = 1;
  assert.deepEqual(strokeLook(two, null), { highlight: false, width: 4, color: null });
  assert.deepEqual(strokeLook(two, new Set([1])), { highlight: false, width: 4, color: "#c00000" });
  // Only the picked stroke changes; the plain ink follows the pen, a chosen colour stays.
  const lit = restyleStrokes(two, new Set([0]), { highlight: true });
  assert.deepEqual(lit.folio.strokes.map((s) => [s.s, Boolean(s.h), s.c]), [[12, true, "#e6aa25"], [4, false, "#c00000"]]);
  assert.equal(lit.folio.strokes[1].future, 1);
  assert.match(lit.text, /stroke-width="12"/);
  const after = { ...two, ...lit };
  assert.deepEqual(strokesAt(after, { x: 100, y: 100 }, 1), [0]);
  assert.deepEqual(strokesAt(after, { x: 120, y: 170 }, 1), [1]);
  const back = restyleStrokes(after, null, { highlight: false });
  assert.deepEqual(back.folio.strokes.map((s) => [s.s, "h" in s, s.c]), [[4, false, "currentColor"], [4, false, "#c00000"]]);
  assert.equal(restyleStrokes(two, null, { width: 4 }), null);
  // Wider strokes make the card larger, on a resized card at its scale.
  const big = { ...two, width: two.width * 2, height: two.height * 2 };
  const wide = restyleStrokes(big, null, { width: 16 });
  assert.deepEqual(wide.folio.strokes.map((s) => s.s), [8, 8]);
  assert.ok(wide.x < big.x && wide.width > big.width);
  assert.ok(Math.abs(wide.width / wide.folio.vw - 2) < 0.01 && Math.abs(wide.height / wide.folio.vh - 2) < 0.01);
  assert.deepEqual(strokesAt({ ...big, ...wide }, { x: big.x + 48, y: big.y + 8 }, 1), [0]);
});
