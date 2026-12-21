'use strict';

require("../src/i18n/index.ts").setLanguage("zh");
const test = require('node:test');
const assert = require('node:assert/strict');
const cal = require('../src/cards/calendar/model.ts');

test('dates: Monday weeks, six-week months and paging', () => {
  assert.equal(cal.weekday('2026-12-07'), 0);
  assert.equal(cal.weekStart('2026-12-13'), '2026-12-07');
  const days = cal.visibleDays('2026-12-15', 'month');
  assert.equal(days.length, 42);
  assert.equal(days[0], '2026-11-30');
  assert.deepEqual(cal.visibleDays('2026-12-15', 'week').slice(0, 2), ['2026-12-14', '2026-12-15']);
  assert.equal(cal.stepAnchor('2026-12-31', 'month', 1), '2027-01-01');
  assert.equal(cal.stepAnchor('2026-03-31', 'month', -1), '2026-02-01');
  assert.equal(cal.stepAnchor('2026-12-14', 'week', -1), '2026-12-07');
  assert.equal(cal.monthLabel('2026-12-01'), '2026年12月');
  assert.equal(cal.weekLabel('2026-12-15'), '12月14日 – 20日');
  assert.equal(cal.weekLabel('2026-12-30'), '12月28日 – 1月3日');
});

test('notes rewrite the mirror text; view state does not', () => {
  const node = { type: 'text', text: '### 📅 日历', folio: { kind: 'calendar' } };
  const added = cal.calendarPatch(node, (folio) => {
    folio.notes = [{ id: 'b', date: '2026-12-09', text: '评审', done: true }, { id: 'a', date: '2026-12-02', text: '开会' }];
  });
  assert.equal(added.text, '### 📅 日历\n- 2026-12-02 开会\n- 2026-12-09 ~~评审~~');
  const paged = cal.calendarPatch({ ...node, folio: added.folio }, (folio) => { folio.anchor = '2027-01-01'; folio.mode = 'week'; });
  assert.deepEqual(Object.keys(paged), ['folio'], 'paging rewrote the card text');
  assert.deepEqual(cal.readCalendar({ notes: [{ date: 'bad' }, null], mode: 'year' }),
    { notes: [], days: {}, title: '日历', anchor: null, mode: 'month', locked: false });
  assert.deepEqual(cal.cleanDay({ color: '', importance: 'urgent' }), null);
  assert.deepEqual(cal.cleanDay({ color: '3', importance: 'high' }), { color: '3', importance: 'high' });
});

test('dated to-dos in other cards show on their day and can be moved or ticked', () => {
  const task = { id: 't', type: 'text', text: '计划\n- [ ] 交 **稿** 📅 2026-12-10 ⏫\n- [x] 已交 📅 2026-12-03', color: '4' };
  const items = cal.calendarItems({ id: 'c', folio: { notes: [{ id: 'n', date: '2026-12-10', text: 'A' }] } }, [task]);
  assert.deepEqual(items.map((i) => [i.date, i.label, i.done]), [['2026-12-03', '已交', true], ['2026-12-10', 'A', false], ['2026-12-10', '交 稿 ⏫', false]]);
  assert.deepEqual(items[2].task, { nodeId: 't', line: 1 });
  assert.equal(cal.moveTaskDate(task.text, 1, '2026-12-12').split('\n')[1], '- [ ] 交 **稿** 📅 2026-12-12 ⏫');
  assert.equal(cal.toggleTaskLine(task.text, 2).split('\n')[2], '- [ ] 已交 📅 2026-12-03');
  assert.equal(cal.toggleTaskLine('普通行', 0), '普通行');
});

test('finds rendered to-do boxes in source order, skipping code fences', () => {
  assert.deepEqual(cal.taskLines('- [ ] a\n```\n- [ ] code\n```\n1. [x] b\n> - [ ] quoted\n- plain'), [0, 4, 5]);
});

test('switching language preserves both legacy and explicit calendar titles when editing notes', (context) => {
  const { setLanguage } = require('../src/i18n/index.ts');
  context.after(() => setLanguage('zh'));
  for (const [language, title] of [['zh', '日历'], ['en', 'Calendar']]) {
    setLanguage(language);
    const created = cal.newCalendarFields();
    assert.equal(created.folio.title, title);
    assert.equal(created.text, '### 📅 ' + title);
    setLanguage(language === 'zh' ? 'en' : 'zh');
    for (const node of [created, { ...created, folio: { kind: 'calendar', unknown: 42 } }]) {
      const before = JSON.stringify(node);
      assert.equal(cal.readCalendar(node.folio, node.text).title, title);
      const result = cal.calendarPatch(node, data => { data.notes = [{ id: 'a', date: '2026-12-14', text: 'Review' }]; });
      assert.equal(result.text, created.text + '\n- 2026-12-14 Review');
      assert.equal(result.folio.unknown, node.folio.unknown);
      assert.equal(Object.hasOwn(result.folio, 'title'), Object.hasOwn(node.folio, 'title'));
      assert.equal(JSON.stringify(node), before);
    }
  }
});

test('localized calendar headings start with Monday in both languages', context => {
  const { setLanguage } = require('../src/i18n/index.ts');
  context.after(() => setLanguage('zh'));
  assert.deepEqual(cal.weekdayLabels(), [...'一二三四五六日']);
  setLanguage('en');
  assert.deepEqual(cal.weekdayLabels(), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
  assert.equal(cal.monthLabel('2026-12-01'), 'December 2026');
  assert.match(cal.weekLabel('2026-12-30'), /Dec 28.*Jan 3/);
});

test('a card connected to calendars by lines shows its dated to-dos only on those calendars', () => {
  const a = { id: 'a', type: 'text', folio: { kind: 'calendar' } };
  const b = { id: 'b', type: 'text', folio: { kind: 'calendar', collectTasks: false } };
  const bound = { id: 't1', type: 'text', text: '- [ ] 绑定 📅 2026-12-20' };
  const free = { id: 't2', type: 'text', text: '- [ ] 未绑定 📅 2026-12-21' };
  const nodes = [a, b, bound, free];
  const labels = (calendar, links) => cal.calendarItems(calendar, nodes, links).map((i) => i.label);
  // No lines: every collecting calendar shows every dated to-do; one that collects none shows none.
  assert.deepEqual(labels(a, []), ['绑定', '未绑定']);
  assert.deepEqual(labels(b, []), []);
  // Bound to b (by a native edge or a Folio line, either way round): only b shows it, even though b
  // collects no unbound to-dos; a keeps the unbound one.
  for (const link of [{ fromNode: 't1', toNode: 'b' }, { fromNode: 'b', toNode: 't1' }]) {
    assert.deepEqual(labels(a, [link]), ['未绑定']);
    assert.deepEqual(labels(b, [link]), ['绑定']);
  }
  // Bound to both, and lines between calendars or with a free end bind nothing.
  const both = [{ fromNode: 't1', toNode: 'a' }, { fromNode: 't1', toNode: 'b' }, { fromNode: 'a', toNode: 'b' }, { fromNode: 't2', toNode: '' }];
  assert.deepEqual(labels(a, both), ['绑定', '未绑定']);
  assert.deepEqual(labels(b, both), ['绑定']);
  // A line to an ordinary card does not bind.
  assert.deepEqual(labels(b, [{ fromNode: 't1', toNode: 't2' }]), []);
});

test('Folio task model parses @ dates, ranges, legacy emoji and skips code', () => {
  const node = {
    id: 'n1',
    type: 'text',
    text: [
      '- [ ] 单日 @2026-12-20',
      '- [x] 跨天 @2026-12-18~2026-12-15 重点',
      '- [ ] 旧格式 📅 2026-12-22',
      '- [ ] 行内代码 `@2026-12-25` 无日期',
      '- [ ] 邮箱 foo@2026-12-26 无日期',
      '```',
      '- [ ] 代码块 @2026-12-27',
      '```',
    ].join('\n'),
  };
  const tasks = cal.tasksOf(node);
  assert.equal(tasks.length, 5);
  assert.deepEqual(tasks.map(t => [t.line, t.text, t.start, t.end, t.format]), [
    [0, '单日', '2026-12-20', '2026-12-20', 'folio'],
    [1, '跨天 重点', '2026-12-15', '2026-12-18', 'folio'],
    [2, '旧格式', '2026-12-22', '2026-12-22', 'tasks'],
    [3, '行内代码 @2026-12-25 无日期', undefined, undefined, undefined],
    [4, '邮箱 foo@2026-12-26 无日期', undefined, undefined, undefined],
  ]);

  // Writing: new dates use @, single-day edits keep legacy format, ranges use @start~end, clear removes token.
  assert.equal(cal.setTaskDate('- [ ] 新任务', 0, '2026-12-19'), '- [ ] 新任务 @2026-12-19');
  assert.equal(cal.setTaskDate('- [ ] 旧任务 📅 2026-12-19 ⏫', 0, '2026-12-21'), '- [ ] 旧任务 📅 2026-12-21 ⏫');
  assert.equal(cal.setTaskDate('- [ ] 旧任务 📅 2026-12-19', 0, '2026-12-19', '2026-12-23'), '- [ ] 旧任务 @2026-12-19~2026-12-23');
  assert.equal(cal.setTaskDate('- [ ] 跨天 @2026-12-15~2026-12-18 重点', 0, null), '- [ ] 跨天 重点');

  // Moving a multi-day range from an interior day shifts the whole span while preserving duration.
  assert.equal(
    cal.moveTaskDate('- [ ] 冲刺 @2026-12-15~2026-12-18', 0, '2026-12-19', '2026-12-16'),
    '- [ ] 冲刺 @2026-12-18~2026-12-21',
  );
});

test('task styling survives date moves, line insertion and clearing a style override', () => {
  const legacy = '- [x] Review 📅  2026-12-19 ⏫';
  const styled = cal.setTaskDate(legacy, 0, '2026-12-19', '2026-12-19', { color: '3', importance: 'high' });
  assert.equal(styled, '- [x] Review 📅  2026-12-19{color=3,priority=high} ⏫');
  const source = { id: 'source', type: 'text', text: '- [ ] Other @2026-12-15\n' + styled, color: '2' };
  const items = cal.datedTasks(source);
  assert.deepEqual(items.map(({ color, importance, label, done }) => [color, importance, label, done]), [
    ['2', undefined, 'Other', false], ['3', 'high', 'Review ⏫', true],
  ]);
  const shifted = cal.moveTaskDate(source.text, 1, '2026-12-20');
  assert.equal(shifted.split('\n')[1], '- [x] Review 📅 2026-12-20{color=3,priority=high} ⏫');
  const reset = cal.setTaskDate(shifted, 1, '2026-12-20', null, { importance: 'medium' });
  assert.deepEqual(cal.datedTasks({ ...source, text: reset }).map(item => [item.color, item.importance]), [
    ['2', undefined], ['2', 'medium'],
  ]);
});

test('projectCalendarDays projects multi-day spans with labels on start and Mondays', () => {
  const days = cal.visibleDays('2026-12-15', 'month');
  // 2026-12-18 is Friday, 2026-12-21 is Monday, 2026-12-22 is Tuesday.
  const items = [{ key: 't:0', date: '2026-12-18', endDate: '2026-12-22', label: 'Sprint', done: false, task: { nodeId: 't', line: 0 } }];
  const projected = cal.projectCalendarDays(items, days);
  const summary = ['2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22'].map(d => {
    const [e] = projected.get(d) || [];
    return [d, e?.span, e?.showLabel];
  });
  assert.deepEqual(summary, [
    ['2026-12-18', 'start', true],
    ['2026-12-19', 'mid', false],
    ['2026-12-20', 'mid', false],
    ['2026-12-21', 'mid', true],
    ['2026-12-22', 'end', false],
  ]);

  const weeks = cal.projectCalendarWeeks(items, days);
  const spanning = weeks.flatMap((w, i) => w.spans.map(s => [i, s.startCol, s.endCol, s.lane, s.continuesLeft, s.continuesRight]));
  assert.deepEqual(spanning, [
    [2, 5, 7, 1, false, true],
    [3, 1, 2, 1, true, false],
  ]);
});
