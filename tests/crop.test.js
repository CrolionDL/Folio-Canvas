const test = require("node:test");
const assert = require("node:assert/strict");
const crop = require("../src/media/crop.ts");

const near = (actual, expected, message) => {
  for (const key of Object.keys(expected)) assert.ok(Math.abs(actual[key] - expected[key]) < 1e-6, `${message}: ${key} ${actual[key]} ≠ ${expected[key]}`);
};

test("stored crop data is read and odd values are tolerated", () => {
  assert.deepEqual(crop.cropOf({ folio: {} }), crop.FULL);
  assert.deepEqual(crop.cropOf({ folio: { crop: { x: 0.25, y: 0.5, w: 0.5, h: 0.25 } } }), { x: 0.25, y: 0.5, w: 0.5, h: 0.25 });
  near(crop.cropOf({ folio: { crop: { x: 0.8, y: -1, w: 0.5, h: "x" } } }), { x: 0.8, y: 0, w: 0.2, h: 1 }, "clamped");
  assert.equal(crop.isCropped({ folio: { crop: { x: 0, y: 0, w: 1, h: 1 } } }), false);
  assert.deepEqual(crop.flipOf({ folio: { flipH: true, flipV: "yes" } }), { h: true, v: false });
  assert.equal(crop.viewBox({ x: 0.1, y: 0.2, w: 0.5, h: 0.6 }), "inset(20% 40% 20% 10%)");
  assert.equal(crop.viewBox(crop.FULL), "");
  assert.equal(crop.flipTransform({ h: true, v: false }), "scale(-1, 1)");
});

test("the whole picture and the frame round-trip, flipped or not", () => {
  const c = { x: 0.2, y: 0.1, w: 0.5, h: 0.4 };
  for (const flip of [{ h: false, v: false }, { h: true, v: false }, { h: true, v: true }]) {
    const shown = { x: 100, y: 50, w: 200, h: 80 };
    const whole = crop.wholeRect(shown, c, flip);
    near(whole, { w: 400, h: 200 }, "whole size");
    near(crop.frameOf(whole, c, flip), shown, "frame back");
    near(crop.cropFromFrame(whole, shown, flip), c, "crop back");
  }
  // Mirrored: the crop's left part shows on the right of the whole picture.
  near(crop.wholeRect({ x: 0, y: 0, w: 50, h: 100 }, { x: 0, y: 0, w: 0.5, h: 1 }, { h: true, v: false }), { x: -50 }, "flip moves the whole");
});

test("contain letterboxes and cover narrows the crop actually shown", () => {
  const box = { x: 0, y: 0, w: 200, h: 200 };
  near(crop.visiblePart(box, { w: 400, h: 200 }, crop.FULL, "contain").shown, { x: 0, y: 50, w: 200, h: 100 }, "contain");
  const cover = crop.visiblePart(box, { w: 400, h: 200 }, crop.FULL, "cover");
  near(cover.shown, box, "cover box");
  near(cover.crop, { x: 0.25, y: 0, w: 0.5, h: 1 }, "cover crop");
});

test("dragging the frame stays inside the picture and keeps a ratio when asked", () => {
  const whole = { x: 0, y: 0, w: 400, h: 200 };
  const start = { x: 100, y: 50, w: 200, h: 100 };
  near(crop.dragFrame(start, "move", 500, -500, whole), { x: 200, y: 0, w: 200, h: 100 }, "move clamps");
  near(crop.dragFrame(start, "se", 50, 10, whole), { x: 100, y: 50, w: 250, h: 110 }, "free corner");
  near(crop.dragFrame(start, "nw", -500, -500, whole), { x: 0, y: 0, w: 300, h: 150 }, "corner clamps");
  near(crop.dragFrame(start, "e", 400, 0, whole, { min: 8 }), { x: 100, w: 300 }, "edge clamps");
  near(crop.dragFrame(start, "w", 400, 0, whole, { min: 8 }), { x: 292, w: 8 }, "minimum size");
  const kept = crop.dragFrame(start, "se", 100, 0, whole, { ratio: 2 });
  near(kept, { x: 100, y: 50, w: 300, h: 150 }, "ratio corner");
  const capped = crop.dragFrame(start, "se", 1000, 0, whole, { ratio: 2 });
  assert.ok(capped.x + capped.w <= 400 + 1e-9 && capped.y + capped.h <= 200 + 1e-9, "ratio corner left the picture");
  assert.ok(Math.abs(capped.w / capped.h - 2) < 1e-9, "ratio lost at the edge");
  near(crop.ratioFrame(whole, 1, start), { x: 100, y: 0, w: 200, h: 200 }, "square preset");
});

test("the card follows the frame and keeps its chrome; ratios read nicely", () => {
  const node = { x: 10, y: 20, width: 226, height: 153 };
  const box = { x: 23, y: 51, w: 200, h: 100 };
  assert.deepEqual(crop.cardFor(node, box, { x: 43, y: 61, w: 100, h: 50 }), { x: 30, y: 30, width: 126, height: 103 });
  assert.equal(crop.aspectLabel(1920, 1080), "16:9");
  assert.equal(crop.aspectLabel(1000, 1000), "1:1");
  assert.equal(crop.aspectLabel(1998, 1080), "1.85:1");
  assert.equal(crop.aspectLabel(1366, 768), "16:9");
});
