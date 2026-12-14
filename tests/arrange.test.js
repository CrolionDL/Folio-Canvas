const test = require("node:test");
const assert = require("node:assert/strict");
const { comparators, nameOf, packToAspect, pushTogether, shuffle, stack } = require("../src/layout/arrange.ts");
const { compareNames, comparePaths } = comparators("zh-CN");

const box = (id, x, y, w, h) => ({ id, x, y, w, h });
const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test("names come from files, then the first text line without Markdown marks", () => {
  assert.equal(nameOf({ file: "图片/b 2.png" }), "b 2.png");
  assert.equal(nameOf({ text: "\n## 选题\n正文" }), "选题");
  assert.equal(nameOf({ text: "- [ ] 待办" }), "待办");
  const sorted = [{ text: "b10" }, { text: "B2" }, { text: "a" }].sort(compareNames).map(n => n.text);
  assert.deepEqual(sorted, ["a", "B2", "b10"], "names sort naturally and ignore case");
  const byPath = [{ file: "z/a.png" }, { text: "笔记" }, { file: "a/z.png" }].sort(comparePaths);
  assert.deepEqual(byPath.map(n => n.file || n.text), ["a/z.png", "z/a.png", "笔记"], "folders sort first, other cards last");
});

test("packing keeps the order, never overlaps and follows the view's shape", () => {
  const boxes = Array.from({ length: 12 }, (_, i) => box("n" + i, 900 - i * 50, i * 30, 100 + (i % 3) * 20, 80));
  for (const aspect of [0.5, 1.6, 4]) {
    const placement = packToAspect(boxes, aspect, 10, { x: 5, y: 7 });
    const placed = boxes.map(b => ({ ...b, ...placement.get(b.id) }));
    for (let i = 0; i < placed.length; i++)
      for (let j = i + 1; j < placed.length; j++) assert.ok(!overlaps(placed[i], placed[j]), "packed cards overlap");
    assert.equal(Math.min(...placed.map(b => b.x)), 5);
    assert.equal(Math.min(...placed.map(b => b.y)), 7);
    // Reading order (row by row) is the given order.
    const reading = [...placed].sort((a, b) => a.y - b.y || a.x - b.x).map(b => b.id);
    assert.deepEqual(reading, boxes.map(b => b.id));
  }
  const wide = packToAspect(boxes, 4, 10, { x: 0, y: 0 }), tall = packToAspect(boxes, 0.5, 10, { x: 0, y: 0 });
  const rows = (p) => new Set([...p.values()].map(v => v.y)).size;
  assert.ok(rows(wide) < rows(tall), "a wide view did not give fewer rows than a tall one");
});

test("a seeded shuffle repeats and keeps every item", () => {
  const items = Array.from({ length: 20 }, (_, i) => i);
  assert.deepEqual(shuffle(items, 42), shuffle(items, 42));
  assert.notDeepEqual(shuffle(items, 42), items);
  assert.deepEqual([...shuffle(items, 7)].sort((a, b) => a - b), items);
});

test("a stack fans out from the top left of the selection", () => {
  const placement = stack([box("a", 50, 80, 10, 10), box("b", 10, 200, 10, 10), box("c", 300, 20, 10, 10)], 24);
  assert.deepEqual([...placement.values()], [{ x: 10, y: 20 }, { x: 34, y: 44 }, { x: 58, y: 68 }]);
});

test("pushing moves cards against each other or the selection's edge, leaving the gap", () => {
  const boxes = [box("a", 0, 0, 100, 50), box("b", 300, 10, 80, 50), box("c", 600, 200, 60, 40)];
  const left = pushTogether(boxes, "left", 10);
  assert.deepEqual(left.get("a"), { x: 0, y: 0 });
  assert.deepEqual(left.get("b"), { x: 110, y: 10 }, "b did not stop against a");
  assert.deepEqual(left.get("c"), { x: 0, y: 200 }, "c, alone in its band, did not reach the edge");
  const right = pushTogether(boxes, "right", 10);
  assert.deepEqual(right.get("c"), { x: 600, y: 200 });
  assert.deepEqual(right.get("b"), { x: 580, y: 10 }, "b did not reach the right edge");
  assert.deepEqual(right.get("a"), { x: 470, y: 0 }, "a did not stop against b");
  const down = pushTogether([box("a", 0, 0, 50, 50), box("b", 20, 100, 50, 50)], "down", 0);
  assert.deepEqual([down.get("a"), down.get("b")], [{ x: 0, y: 50 }, { x: 20, y: 100 }]);
});
