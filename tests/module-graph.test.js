"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const esbuild = require("esbuild");
const { plugin } = require("../tools/bundle-options.cjs");

test("the shipped modules have no static runtime import cycles", () => {
  // esbuild eliminates type-only imports before reporting the dependency graph.
  const { inputs } = esbuild.buildSync({
    ...plugin, absWorkingDir: path.resolve(__dirname, ".."), metafile: true, write: false,
  }).metafile;
  const checked = new Set();
  const stack = [];
  function visit(file) {
    if (checked.has(file)) return;
    const start = stack.indexOf(file);
    if (start >= 0) assert.fail("Import cycle: " + [...stack.slice(start), file].join(" -> "));
    stack.push(file);
    for (const dep of inputs[file].imports) {
      if (!dep.external && dep.kind !== "dynamic-import") visit(dep.path);
    }
    stack.pop();
    checked.add(file);
  }
  for (const file of Object.keys(inputs)) visit(file);
});

test("production code is TypeScript and storage and layout stay independent of the UI", () => {
  const fs = require("node:fs");
  const root = path.resolve(__dirname, "..");
  const { inputs } = esbuild.buildSync({
    ...plugin, absWorkingDir: root, metafile: true, write: false,
  }).metafile;
  const sources = fs.readdirSync(path.join(root, "src"), { recursive: true });
  assert.deepEqual(sources.filter(file => /\.[cm]?jsx?$/.test(file)), []);
  for (const [file, { imports }] of Object.entries(inputs)) {
    assert.match(file, /^src\/.*\.ts$/);
    assert.ok(!file.startsWith("src/types/"), "shared types emitted runtime code in " + file);
    const layer = file.match(/^src\/(core|layout)\//)?.[1];
    if (!layer) continue;
    for (const dep of imports) {
      assert.ok(dep.path.startsWith("src/" + layer + "/"), file + " imports " + dep.path);
    }
  }
});
