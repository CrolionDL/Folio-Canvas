"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { CanvasDocument } = require("../src/core/document.ts");
const { toggleItem, moveItem } = require("../src/cards/kanban/model.ts");
const { calendarPatch, calendarItems, toggleTaskLine, datedTasks } = require("../src/cards/calendar/model.ts");

const raw = fs.readFileSync(require.resolve("../fixtures/widgets.canvas"), "utf8");
const find = (doc, id) => doc.data.nodes.find((node) => node.id === id);

test("a kanban, calendar and checklist canvas opens and closes byte for byte", () => {
  const doc = new CanvasDocument(raw);
  assert.equal(doc.issue, "");
  assert.equal(doc.edit(() => {}), false);
  assert.equal(doc.source, raw);
});

test("kanban edits rewrite only the card's text literal", () => {
  const doc = new CanvasDocument(raw);
  const before = find(doc, "kb").text;
  const after = moveItem(toggleItem(before, 0, 0), 0, 1, 1, 0);
  assert.equal(after, "## 待办\n- [x] 写提纲\n\n## 进行中\n- [ ] 收集参考\n  附两张图\n* [ ] 第一稿\n\n## 已完成\n- [x] 立项");
  doc.edit((d) => { d.nodes.find((n) => n.id === "kb").text = after; });
  assert.equal(doc.source, raw.replace(JSON.stringify(before), JSON.stringify(after)));
  assert.match(doc.source, /"futureLayout": \{\n\t\t\t\t\t"lanes": 2\n\t\t\t\t\}/);
});

test("calendar edits keep unknown fields on the card, its notes and its days", () => {
  const doc = new CanvasDocument(raw);
  const node = find(doc, "cal");
  const fields = calendarPatch(node, (folio) => {
    folio.notes = folio.notes.map((note) => (note.id === "n1" ? { ...note, date: "2026-12-04" } : note));
  });
  assert.equal(fields.folio.futureView, "agenda");
  assert.equal(fields.folio.notes[0].futureTag, "x");
  assert.deepEqual(fields.folio.days, node.folio.days);
  assert.equal(fields.text, "### 📅 发布排期\n- 2026-12-04 选题会\n- 2026-12-14 ~~周报~~");
  doc.edit((d) => Object.assign(d.nodes.find((n) => n.id === "cal"), fields));
  const again = new CanvasDocument(doc.source);
  assert.equal(again.issue, "");
  assert.equal(find(again, "cal").folio.notes[0].date, "2026-12-04");
  assert.equal(find(again, "todo").text, find(doc, "todo").text);
});

test("the calendar lists its notes and the dated to-dos of other cards", () => {
  const doc = new CanvasDocument(raw);
  const items = calendarItems(find(doc, "cal"), doc.data.nodes);
  assert.deepEqual(items.map((item) => [item.date, item.label, Boolean(item.task), item.done]), [
    ["2026-12-03", "选题会", false, false],
    ["2026-12-14", "周报", false, true],
    ["2026-12-18", "交稿", true, false],
  ].sort((a, b) => a[0].localeCompare(b[0])));
  const [task] = datedTasks(find(doc, "todo"));
  assert.equal(toggleTaskLine(find(doc, "todo").text, task.task.line), "- [ ] 联系嘉宾\n- [x] 订场地\n- [x] 交稿 📅 2026-12-18");
});
