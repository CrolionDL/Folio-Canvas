"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { attachmentName, fitSize, layoutRow, mediaKind, safeFileName } = require("../src/media/attachments.ts");

test("attachment names are vault-safe and keep their extension", () => {
  assert.equal(safeFileName("Plan: v1/[draft]#2.md"), "Plan v1 draft 2.md");
  assert.equal(safeFileName("café.png"), "café.png");
  assert.equal(safeFileName(""), "file");
  const long = safeFileName("长".repeat(120) + ".pdf");
  assert.ok(new TextEncoder().encode(long).length <= 200);
  assert.ok(long.endsWith(".pdf"));
});

test("clipboard images get Obsidian's pasted-image name", () => {
  const date = new Date(2026, 11, 10, 9, 5, 7);
  assert.equal(attachmentName({ name: "image.png", type: "image/png" }, date), "Pasted image 20261210090507.png");
  assert.equal(attachmentName({ name: "", type: "image/jpeg" }, date), "Pasted image 20261210090507.jpg");
  assert.equal(attachmentName({ name: "Screen Shot.png", type: "image/png" }, date), "Screen Shot.png");
});

test("media cards fit their natural shape and fall back by kind", () => {
  assert.equal(mediaKind("a/b.JPG"), "image");
  assert.equal(mediaKind("clip.mov"), "video");
  assert.equal(mediaKind("song.m4a"), "audio");
  assert.equal(mediaKind("note.md"), "other");
  assert.deepEqual(fitSize("image", 1920, 1080), { width: 480, height: 270 });
  assert.deepEqual(fitSize("image", 200, 100), { width: 200, height: 100 });
  assert.deepEqual(fitSize("video", 0, 0), { width: 512, height: 288 });
  assert.deepEqual(fitSize("other"), { width: 320, height: 200 });
});

test("several files are laid out in one row centred on the drop point", () => {
  const rects = layoutRow([{ width: 100, height: 50 }, { width: 200, height: 100 }], { x: 0, y: 0 });
  assert.deepEqual(rects, [
    { x: -162, y: -25, width: 100, height: 50 },
    { x: -38, y: -50, width: 200, height: 100 },
  ]);
});

test("pictures keep their proportions unless unlocked", () => {
  const { locksRatio } = require("../src/media/attachments.ts");
  assert.equal(locksRatio({ type: "file", file: "a/b.PNG" }), true);
  assert.equal(locksRatio({ type: "file", file: "a/b.png", folio: { lockRatio: false } }), false);
  assert.equal(locksRatio({ type: "file", file: "a/b.md" }), false);
  assert.equal(locksRatio({ type: "text", folio: { lockRatio: true } }), true);
});
