"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { appendStroke, drawingStrokes, nearDrawing, newDrawing, penOutline, strokesAt } = require("../src/cards/drawing.ts");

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
