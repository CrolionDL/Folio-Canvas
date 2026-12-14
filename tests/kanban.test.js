'use strict';

require("../src/i18n/index.ts").setLanguage("zh");
const test = require('node:test');
const assert = require('node:assert/strict');
const kb = require('../src/cards/kanban/model.ts');

const SAMPLE = [
  '## 待办', '- [ ] 写提纲', '  第二行', '* [x] 收集素材', '', '说明文字留在列里',
  '', '## 进行中', '- 无勾选条目', '',
  '### 已完成', '- [x] 上线',
].join('\n');

test('reads columns, boxed and plain cards, continuation lines and stray text', () => {
  const { columns } = kb.parseKanban(SAMPLE);
  assert.deepEqual(columns.map((c) => c.title), ['待办', '进行中', '已完成']);
  assert.deepEqual(columns[0].items.map((i) => [i.text, i.done]), [['写提纲\n第二行', false], ['收集素材', true]]);
  assert.deepEqual(columns[1].items.map((i) => [i.text, i.done]), [['无勾选条目', null]]);
  const loose = kb.parseKanban('- [ ] 无标题条目\n\n## 列');
  assert.deepEqual(loose.columns.map((c) => [c.title, c.items.length]), [['', 1], ['列', 0]]);
});

test('card edits rewrite only their own lines', () => {
  const lines = SAMPLE.split('\n');
  const toggled = kb.toggleItem(SAMPLE, 0, 0).split('\n');
  assert.equal(toggled[1], '- [x] 写提纲');
  assert.deepEqual(toggled.filter((_, i) => i !== 1), lines.filter((_, i) => i !== 1));
  assert.equal(kb.toggleItem(SAMPLE, 1, 0), SAMPLE, 'a card without a box gained one');

  const edited = kb.setItemText(SAMPLE, 0, 1, '收集\n更多素材').split('\n');
  assert.deepEqual(edited.slice(3, 5), ['* [x] 收集', '  更多素材'], 'bullet style or box was not kept');
  assert.equal(edited.length, lines.length + 1);

  assert.equal(kb.removeItem(SAMPLE, 0, 0), SAMPLE.replace('- [ ] 写提纲\n  第二行\n', ''));
  const added = kb.addItem(SAMPLE, 1, '新卡片');
  assert.equal(added, SAMPLE.replace('- 无勾选条目\n', '- 无勾选条目\n- [ ] 新卡片\n'));
  assert.equal(kb.addItem('## 空列\n\n## 下一列', 0, '第一张'), '## 空列\n- [ ] 第一张\n\n## 下一列');
  assert.equal(kb.addItem(SAMPLE, 0, '插到最前', 0).split('\n')[1], '* [ ] 插到最前', 'new card did not follow the column bullet style');
});

test('moves cards within and across columns', () => {
  const within = kb.parseKanban(kb.moveItem(SAMPLE, 0, 0, 0, 2)).columns[0].items.map((i) => i.text);
  assert.deepEqual(within, ['收集素材', '写提纲\n第二行']);
  assert.equal(kb.moveItem(SAMPLE, 0, 0, 0, 1), SAMPLE, 'dropping a card in place changed the text');
  const across = kb.parseKanban(kb.moveItem(SAMPLE, 0, 1, 2, 0)).columns;
  assert.deepEqual(across.map((c) => c.items.map((i) => i.text)), [['写提纲\n第二行'], ['无勾选条目'], ['收集素材', '上线']]);
  const loose = kb.moveItem('- [ ] 唯一\n\n## 甲\n\n## 乙', 0, 0, 2, 0);
  assert.deepEqual(kb.parseKanban(loose).columns.map((c) => [c.title, c.items.map((i) => i.text)]), [['甲', []], ['乙', ['唯一']]]);
});

test('column edits: rename, reorder, remove, add, clear done', () => {
  assert.equal(kb.renameColumn(SAMPLE, 2, '完成').split('\n')[10], '### 完成', 'heading level was not kept');
  assert.equal(kb.renameColumn('- [ ] 条目', 0, '收件箱'), '## 收件箱\n\n- [ ] 条目');
  const swapped = kb.moveColumn(SAMPLE, 1, 1);
  assert.deepEqual(kb.parseKanban(swapped).columns.map((c) => c.title), ['待办', '已完成', '进行中']);
  assert.equal(kb.moveColumn(swapped, 2, -1), SAMPLE.replace(/\n$/, ''), 'swapping back did not restore the text');
  assert.deepEqual(kb.parseKanban(kb.removeColumn(SAMPLE, 1)).columns.map((c) => c.title), ['待办', '已完成']);
  assert.equal(kb.addColumn('## 甲\n', '乙'), '## 甲\n\n## 乙\n');
  assert.deepEqual(kb.parseKanban(kb.clearDone(SAMPLE, 0)).columns[0].items.map((i) => i.text), ['写提纲\n第二行']);
  assert.equal(kb.newKanbanText(), '## 待办\n\n## 进行中\n\n## 已完成');
});
