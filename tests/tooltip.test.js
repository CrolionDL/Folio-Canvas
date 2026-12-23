"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { placeTip } = require("../src/ui/tooltip.ts");

const box = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
const room = { width: 800, height: 600 };
const size = { width: 60, height: 24 };

test("a hover tip sits centred beside its control and turns over when there is no room", () => {
  const middle = box(400, 300, 30, 30);
  assert.deepEqual(placeTip(middle, middle, size, "top", room), { side: "top", left: 385, top: 270 });
  const high = box(400, 10, 30, 30);
  assert.deepEqual(placeTip(high, high, size, "top", room), { side: "bottom", left: 385, top: 46 });
  // Beside a rail: level with the button, clear of the rail's edge.
  assert.deepEqual(placeTip(box(750, 200, 30, 30), box(745, 100, 40, 400), size, "left", room), { side: "left", left: 679, top: 203 });
});

test("a hover tip stays inside the window", () => {
  const corner = box(780, 300, 20, 20);
  assert.equal(placeTip(corner, corner, size, "top", room).left, 736);
  const edge = box(0, 300, 20, 20);
  assert.equal(placeTip(edge, edge, size, "top", room).left, 4);
});
