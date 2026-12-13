"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { markdownBlocks, moveBlock, takeBlock } = require("../src/cards/paragraphs.ts");

const sample = [
  "# 标题",
  "第一段第一行",
  "第一段第二行",
  "",
  "- 列表一",
  "  续行",
  "",
  "- 列表二",
  "",
  "",
  "```js",
  "const a = 1;",
  "",
  "```",
  "> 引用",
  "> 第二行",
  "",
  "| a | b |",
  "| - | - |",
  "",
  "小标题",
  "---",
  "---",
].join("\n");

test("markdownBlocks splits top-level blocks as Markdown renders them", () => {
  const lines = sample.split("\n");
  const blocks = markdownBlocks(sample).map(({ start, end }) => lines.slice(start, end).join("|"));
  assert.deepEqual(blocks, [
    "# 标题",
    "第一段第一行|第一段第二行",
    "- 列表一|  续行||- 列表二",
    "```js|const a = 1;||```",
    "> 引用|> 第二行",
    "| a | b ||| - | - |",
    "小标题|---",
    "---",
  ]);
  assert.deepEqual(markdownBlocks(""), []);
  assert.deepEqual(markdownBlocks("\n\n  \n"), []);
});

test("moveBlock moves lines byte for byte; neighbours that stay together keep their gap", () => {
  const text = "A1\r\nA2\n\n\nB\n\nC\n";
  assert.equal(moveBlock(text, 0, 3), "B\n\nC\n\nA1\r\nA2\n");
  assert.equal(moveBlock(text, 2, 0), "C\n\nA1\r\nA2\n\n\nB\n");
  assert.equal(moveBlock("段一\n\n## 标题\n- [ ] 甲\n\n> 引用", 0, 4), "## 标题\n- [ ] 甲\n\n> 引用\n\n段一");
  assert.equal(moveBlock(text, 1, 1), text);
  assert.equal(moveBlock(text, 1, 2), text);
  assert.equal(moveBlock("- [ ] a\n- [ ] b\n\n段落", 1, 0), "段落\n\n- [ ] a\n- [ ] b");
});

test("takeBlock removes a block with one gap and returns its text", () => {
  assert.deepEqual(takeBlock("A\n\nB\n\n\nC", 1), { block: "B", rest: "A\n\nC" });
  assert.deepEqual(takeBlock("A\n\nB", 1), { block: "B", rest: "A" });
  assert.deepEqual(takeBlock("A\n\nB", 0), { block: "A", rest: "B" });
  assert.deepEqual(takeBlock("只有一段", 0), { block: "只有一段", rest: "" });
  assert.equal(takeBlock("A", 3), null);
  assert.deepEqual(takeBlock("# 标题\n段落\n- 项", 1), { block: "段落", rest: "# 标题\n\n- 项" });
});
