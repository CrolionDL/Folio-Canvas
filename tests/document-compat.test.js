"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { CanvasDocument } = require("../src/core/document.ts");

// Keep literal tokens here. JSON.stringify would normalize the cases under test.
const values = [
  "null", "false", "true", "1e-5", "-0", "9007199254740993123", '"你好"', "[]",
  '{"id":null}', '{"id":1}', '{"id":"abc","x":1234567890123456789012}', '{"id":"def"}', "[{},[0]]",
];

test("legacy mixed arrays survive edits, reorder, clipboard extraction and undo/redo", () => {
  for (const a of values) for (const b of values) {
    const opaque = '[' + a + ', ' + b + ']';
    const node = (id, x) => '{"type":"text", "id":"' + id + '", "x":' + x +
      ',"y":2,"width":4,"height":7,"thirdParty":' + opaque + '}';
    const line = '{"id":"f","fromNode":"a","toNode":"","folio":{"to":{"x":5,"y":6}}}';
    const source = (first, second) => '{"nodes":[' + first + ', ' + second +
      '],"foreign":' + opaque + ',"folio":{"lines":[' + line + ']}}';
    const raw = source(node("a", 1), node("b", 1));
    const doc = new CanvasDocument(raw);
    assert.equal(doc.issue, "");
    assert.equal(doc.edit(() => {}), false);
    assert.equal(doc.source, raw);
    doc.edit(data => {
      data.nodes[0].x++;
      data.nodes.reverse();
    });
    const edited = source(node("b", 1), node("a", 2));
    assert.equal(doc.source, edited);
    const fragment = doc.fragment(new Set(["a"]));
    assert.ok(fragment.includes(node("a", 2)) && fragment.includes(line), fragment);
    doc.history();
    assert.equal(doc.source, raw);
    doc.history(true);
    assert.equal(doc.source, edited);
  }
});
