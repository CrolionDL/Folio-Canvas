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
