"use strict";

// Storage only. No Obsidian instance, file I/O or DOM work inside the timed operations.
const assert = require("node:assert/strict");
const { CanvasDocument } = require("../src/core/document.ts");
const generate = require("./perf-canvas.cjs");

function measure(count) {
  const data = generate(count);
  const raw = JSON.stringify(data, null, "\t");
  const samples = { open: [], edit: [], undo: [] };
  for (let i = -2; i < 9; i++) {
    const start = performance.now();
    const doc = new CanvasDocument(raw);
    const loaded = performance.now();
    doc.edit(draft => { draft.nodes.find(node => node.id === "n0").text = "保存测试"; });
    const edited = performance.now();
    const restored = doc.history();
    const end = performance.now();
    assert.ok(restored);
    assert.equal(doc.source, raw);
    if (i < 0) continue;
    samples.open.push(loaded - start);
    samples.edit.push(edited - loaded);
    samples.undo.push(end - edited);
  }
  const median = list => +list.sort((a, b) => a - b)[Math.floor(list.length / 2)].toFixed(2);
  return {
    nodes: data.nodes.length, edges: data.edges.length,
    open: median(samples.open), edit: median(samples.edit), undo: median(samples.undo),
  };
}

console.log(JSON.stringify({
  node: process.version, platform: process.platform, arch: process.arch,
  medianMs: [200, 1000, 3000].map(measure),
}, null, 2));
