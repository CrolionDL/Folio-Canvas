'use strict';

const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { newMindmapFields, readMindmap, layoutMindmap, mindmapPatch, topicChange } = require('../src/cards/mindmap/model.ts');
const { safeUrl } = require('../src/cards/appearance.ts');

const fixture = JSON.parse(readFileSync(join(__dirname, '../fixtures/legacy-mixed.canvas'), 'utf8'));

function makeLegacyNode() {
  const node = structuredClone(fixture.nodes.find((entry) => entry.id === 'map'));
  node.folio.future = { preserve: 'outer metadata' };
  node.folio.mm.revision = { preserve: 'map metadata' };
  node.folio.mm.root.style = { fill: '#6B8CF7', fillOpacity: 1, foreign: true };
  node.folio.mm.root.children[0].custom = { keep: ['topic metadata'] };
  return node;
}

function ids(map) {
  return layoutMindmap(map).rects.map((box) => box.topic.id);
}

function boundsOverlap(a, b) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

test('creates an editable nested topic tree using the legacy JSON Canvas field layout', () => {
  const fields = newMindmapFields();
  const data = readMindmap(fields.folio);
  const box = layoutMindmap(data).rects[0];
  assert.equal(fields.type, 'text');
  assert.equal(fields.folio.kind, 'mindmap');
  assert.equal(fields.text, data.root.text);
  assert.deepEqual(data.root.children, []);
  assert.ok(box.x + fields.folio.ox >= 0 && box.y + fields.folio.oy >= 0);
  assert.ok(fields.folio.ox + box.x + box.width < fields.width);
  assert.ok(fields.folio.oy + box.y + box.height < fields.height);
});

test('validates the complete legacy tree without writing to or translating its metadata', () => {
  const legacy = makeLegacyNode();
  const original = structuredClone(legacy);
  assert.equal(readMindmap(legacy.folio), legacy.folio.mm);
  assert.deepEqual(ids(readMindmap(legacy.folio)), ['topic-a', 'topic-b']);
  assert.deepEqual(legacy, original);
  legacy.folio.mm.root.children.push({ id: 'topic-b', text: '重复', children: [] });
  assert.equal(readMindmap(legacy.folio), null);
  assert.equal(readMindmap({ kind: 'mindmap', mm: { unknown: 'future version' } }), null);
});

test('edits a legacy topic and updates only the relevant branches and card geometry fields', () => {
  const node = makeLegacyNode();
  const tree = readMindmap(node.folio);
  const changed = topicChange(tree, 'topic-b', 'text', '新的内容');
  const patch = mindmapPatch(node, tree, changed);
  assert.equal(patch.folio.mm.root.children[0].text, '新的内容');
  assert.deepEqual(patch.folio.mm.root.children[0].custom, node.folio.mm.root.children[0].custom);
  assert.deepEqual(patch.folio.mm.root.style, node.folio.mm.root.style);
  assert.deepEqual(patch.folio.mm.revision, node.folio.mm.revision);
  assert.deepEqual(patch.folio.future, node.folio.future);
  assert.equal(node.folio.mm.root.children[0].text, '下一步');
  assert.equal('text' in patch, false);
  assert.equal(patch.x + patch.folio.ox, node.x + node.folio.ox);
  assert.equal(patch.y + patch.folio.oy, node.y + node.folio.oy);
  assert.equal(mindmapPatch(node, tree, topicChange(tree, 'topic-a', 'text', '新中心')).text, '新中心');
});

test('collapsing keeps hidden children intact and shrinks the frame around a fixed world anchor', () => {
  const node = makeLegacyNode();
  const tree = readMindmap(node.folio);
  const deeper = topicChange(tree, 'topic-b', 'add', '详细事项');
  const expandedCard = { ...node, ...mindmapPatch(node, tree, deeper) };
  const collapsed = topicChange(deeper, 'topic-a', 'collapse');
  assert.deepEqual(ids(collapsed), ['topic-a']);
  assert.deepEqual(collapsed.root.children, deeper.root.children);
  const patch = mindmapPatch(expandedCard, deeper, collapsed);
  assert.ok(patch.width < expandedCard.width);
  assert.equal(patch.x + patch.folio.ox, expandedCard.x + expandedCard.folio.ox);
  assert.equal(patch.y + patch.folio.oy, expandedCard.y + expandedCard.folio.oy);
  assert.deepEqual(ids(topicChange(collapsed, 'topic-a', 'collapse')), ids(deeper));
});

test('deleting a branch removes its related overlays while preserving unrelated annotations', () => {
  const node = makeLegacyNode();
  const tree = topicChange(readMindmap(node.folio), 'topic-a', 'add', '另一分支');
  const second = tree.root.children[1];
  tree.boundaries = [{ id: 'delete', from: 'topic-b', to: second.id }, { id: 'keep', from: second.id, style: 'custom' }];
  tree.summaries = [{ id: 'summary', to: 'topic-b' }];
  const smaller = topicChange(tree, 'topic-b', 'delete');
  assert.deepEqual(ids(smaller), ['topic-a', second.id]);
  assert.deepEqual(smaller.boundaries, [tree.boundaries[1]]);
  assert.deepEqual(smaller.summaries, []);
  assert.equal(topicChange(smaller, 'topic-a', 'delete'), smaller);
  assert.equal(topicChange(smaller, 'missing-topic', 'add', '忽略'), smaller);
});

test('lays out common legacy directions with a stable root and no overlapping topics', () => {
  let mm = newMindmapFields().folio.mm;
  mm = topicChange(mm, mm.root.id, 'add', '较长的第一个分支，布局必须留出足够的空间。');
  mm = topicChange(mm, mm.root.id, 'add', '第二主题');
  mm = topicChange(mm, mm.root.children[0].id, 'add', '第一主题的子级');
  mm = topicChange(mm, mm.root.children[0].id, 'add', '第一主题的第二个子级');
  for (const layout of ['both', 'right', 'down', 'list', 'timeline']) {
    const boxes = layoutMindmap({ ...mm, layout }).rects;
    assert.equal(boxes.length, 5);
    assert.equal(boxes[0].x + boxes[0].width / 2, 0);
    assert.equal(boxes[0].y + boxes[0].height / 2, 0);
    for (let a = 0; a < boxes.length; a++) {
      for (let b = a + 1; b < boxes.length; b++) assert.equal(boundsOverlap(boxes[a], boxes[b]), false, layout);
    }
  }
});

test('only enables browser navigation for HTTP or HTTPS preview links', () => {
  assert.equal(safeUrl('https://example.com/资料').hostname, 'example.com');
  for (const bad of ['', 'obsidian://open', 'javascript:alert(1)', 'file:///private/data', 'data:text/html,<script>']) {
    assert.equal(safeUrl(bad), null);
  }
});

test('applies Markdown emphasis and code to the selection without changing surrounding source', () => {
  const { markdownEdit } = require('../src/cards/authoring.ts');
  const decorated = markdownEdit('读甲后续', 1, 2, 'bold');
  assert.deepEqual(decorated, { value: '读**甲**后续', start: 3, end: 4 });
  assert.deepEqual(markdownEdit(decorated.value, decorated.start, decorated.end, 'bold'), { value: '读甲后续', start: 1, end: 2 });
  assert.deepEqual(markdownEdit('', 0, 0, 'italic'), { value: '**', start: 1, end: 1 });
  assert.equal(markdownEdit('`内容`', 0, 4, 'inline').value, '`` `内容` ``');
  assert.equal(markdownEdit('```x', 0, 4, 'code').value, '````\n```x\n````\n');
});

test('applies Markdown blocks across selected lines and keeps source outside the selection', () => {
  const { markdownEdit } = require('../src/cards/authoring.ts');
  assert.equal(markdownEdit('A\nB\nC', 0, 4, 'numbered').value, '1. A\n2. B\nC');
  assert.equal(markdownEdit('计划\n执行', 0, 5, 'task').value, '- [ ] 计划\n- [ ] 执行');
  assert.equal(markdownEdit('## 标题\n正文', 4, 4, 'h1').value, '# 标题\n正文');
  assert.equal(markdownEdit('\n内容', 0, 0, 'quote').value, '> \n内容');
  assert.equal(markdownEdit('  - A', 4, 4, 'bullet').value, '  A');
});

test('exposes separate cross-platform shortcuts for formatting and structured lists', () => {
  const { authoringShortcut } = require('../src/cards/authoring.ts');
  assert.equal(authoringShortcut({ metaKey: true, key: 'b', code: 'KeyB' }), 'bold');
  assert.equal(authoringShortcut({ ctrlKey: true, shiftKey: true, key: 'T', code: 'KeyT' }), 'task');
  assert.equal(authoringShortcut({ metaKey: true, altKey: true, key: '¡', code: 'Digit1' }), 'h1');
  assert.equal(authoringShortcut({ key: 'b', code: 'KeyB' }), '');
});

test('edits native reference fields and leaves extension data alone', () => {
  const { referenceFields, referencePatch } = require('../src/cards/appearance.ts');
  assert.deepEqual(referenceFields('file', ' 资料/提纲.md#^决定 '), { file: '资料/提纲.md', subpath: '#^决定' });
  assert.deepEqual(referenceFields('file', '概要.md'), { file: '概要.md', subpath: undefined });
  for (const invalid of ['/etc/hosts', '../报告.md', 'file:///资料/报告.md', 'a\\b']) {
    assert.equal(referenceFields('file', invalid), null);
  }
  assert.equal(referenceFields('link', 'javascript:alert(1)'), null);
  const previous = { type: 'link', url: 'https://example.com', folio: { kind: 'bookmark', custom: { token: 'keep' } } };
  assert.deepEqual(referencePatch(previous, 'bookmark', 'https://example.net/报告'), { url: 'https://example.net/报告' });
  assert.deepEqual(previous.folio, { kind: 'bookmark', custom: { token: 'keep' } });
});

test('adds a new sibling directly after the focused branch and retains the branch side', () => {
  const node = makeLegacyNode();
  const legacy = readMindmap(node.folio);
  legacy.layout = 'both';
  legacy.root.children[0].side = 'left';
  const tree = topicChange(legacy, 'topic-a', 'add', '已有分支');
  const rightNeighbor = tree.root.children[1];
  const changed = topicChange(tree, 'topic-b', 'sibling', '同级主题');
  assert.deepEqual(changed.root.children.map((topic) => topic.text), ['下一步', '同级主题', '已有分支']);
  assert.equal(changed.root.children[1].side, 'left');
  assert.equal(changed.root.children[2], rightNeighbor);
  assert.equal(tree.root.children.length, 2);
  assert.equal(topicChange(tree, 'topic-a', 'sibling', '根下主题').root.children.at(-1).text, '根下主题');
});

test('moves a branch by its existing topic ID and rejects cycles, missing targets and root moves', () => {
  const node = makeLegacyNode();
  let mm = topicChange(readMindmap(node.folio), 'topic-b', 'add', '保留子主题');
  const moving = mm.root.children[0];
  const descendant = moving.children[0];
  mm = topicChange(mm, 'topic-a', 'add', '新父主题');
  const destination = mm.root.children[1];
  mm = topicChange(mm, destination.id, 'collapse');
  assert.equal(topicChange(mm, moving.id, 'move', descendant.id), mm);
  assert.equal(topicChange(mm, moving.id, 'move', moving.id), mm);
  assert.equal(topicChange(mm, moving.id, 'move', 'missing-topic'), mm);
  assert.equal(topicChange(mm, mm.root.id, 'move', destination.id), mm);
  assert.equal(topicChange(mm, moving.id, 'move', mm.root.id), mm);
  const changed = topicChange(mm, moving.id, 'move', destination.id);
  assert.deepEqual(changed.root.children.map((topic) => topic.id), [destination.id]);
  assert.equal(changed.root.children[0].collapsed, false);
  assert.equal(changed.root.children[0].children[0], moving);
  assert.equal(changed.root.children[0].children[0].children[0], descendant);
  assert.deepEqual(changed.revision, mm.revision);
  const patch = mindmapPatch(node, mm, changed);
  assert.equal(node.x + node.folio.ox, patch.x + patch.folio.ox);
  assert.equal(node.y + node.folio.oy, patch.y + patch.folio.oy);
});

test('maps topic keyboard gestures while leaving modifier combinations and IME input alone', () => {
  const { mapKeyboardAction } = require('../src/cards/mindmap/model.ts');
  for (const [key, expected] of Object.entries({ Tab: 'add', Enter: 'sibling', Delete: 'delete', Backspace: 'delete',
    Escape: 'board', F2: 'edit', F10: 'actions', ArrowUp: 'ArrowUp' })) {
    assert.equal(mapKeyboardAction({ key }), expected);
    assert.equal(mapKeyboardAction({ key, ctrlKey: true }), '');
    assert.equal(mapKeyboardAction({ key, isComposing: true }), '');
  }
  assert.equal(mapKeyboardAction({ key: 'Tab', shiftKey: true }), '');
});

test('directional topic focus uses only visible geometry and chooses a near aligned topic', () => {
  const { nextVisibleTopic } = require('../src/cards/mindmap/model.ts');
  const rects = new Map([
    ['origin', { x: 10, y: 10, width: 10, height: 10 }],
    ['slightly-above-right', { x: 23, y: 1, width: 10, height: 10 }],
    ['in-line-right', { x: 30, y: 10, width: 10, height: 10 }],
    ['above', { x: 11, y: -16, width: 10, height: 10 }],
    ['below', { x: 12, y: 29, width: 10, height: 10 }],
  ]);
  assert.equal(nextVisibleTopic(rects, 'origin', 'ArrowRight'), 'in-line-right');
  assert.equal(nextVisibleTopic(rects, 'origin', 'ArrowDown'), 'below');
  assert.equal(nextVisibleTopic(rects, 'origin', 'ArrowLeft'), null);
  assert.equal(nextVisibleTopic(rects, 'hidden-topic', 'ArrowLeft'), null);
});

test('creates a native text projection for new color cards and keeps the selected metadata through edits', () => {
  const { newSwatchFields, swatchData, swatchPatch } = require('../src/cards/appearance.ts');
  const fresh = newSwatchFields();
  // A swatch with only its colour header, as older files have.
  const node = { ...fresh, text: '### 🎨 ' + fresh.folio.color };
  assert.equal(node.type, 'text');
  assert.equal(node.folio.kind, 'swatch');
  assert.equal(node.text, '### 🎨 ' + node.folio.color);
  const named = { ...node, ...swatchPatch(node, { name: '浅桔' }) };
  assert.equal(named.text, node.text + '\n浅桔');
  assert.equal(swatchData(named).name, '浅桔');
  assert.equal(swatchPatch(named, { color: 'not a color' }), null);
  assert.equal(swatchPatch(named, { name: '浅桔', color: node.folio.color.toLowerCase() }), null);
  assert.deepEqual(swatchPatch(named, { name: '' }), {
    folio: { ...named.folio, name: '' },
    text: node.text + '\n',
  });
});

test('changes only the requested swatch fields and the matching legacy Markdown lines', () => {
  const { swatchData, swatchPatch } = require('../src/cards/appearance.ts');
  const { nearestColorName } = require('../src/ui/colors.ts');
  const legacy = {
    type: 'text',
    text: '### 🎨 #815476  \r\n  醬紫 \r\n\r\n**原始注释**  \r\n',
    folio: { kind: 'swatch', color: '#815476', foreign: { kept: true } },
  };
  const original = structuredClone(legacy);
  assert.deepEqual(swatchData(legacy), {
    color: '#815476', name: '醬紫', description: '\r\n\r\n**原始注释**  \r\n',
  });
  // A generated name line (no stored name) follows the colour, keeping its spacing.
  const colorOnly = swatchPatch(legacy, { color: '#a1B2c3' });
  assert.deepEqual(colorOnly, {
    folio: { ...legacy.folio, color: '#A1B2C3' },
    text: legacy.text.replace('#815476', '#A1B2C3').replace('醬紫', nearestColorName('#A1B2C3')),
  });
  const chosen = { ...legacy, folio: { ...legacy.folio, name: '醬紫' } };
  assert.equal(swatchPatch(chosen, { color: '#a1B2c3' }).text, legacy.text.replace('#815476', '#A1B2C3'),
    'a name chosen in Folio changed with the colour');
  const nameOnly = swatchPatch(legacy, { name: '暮蓝' });
  assert.deepEqual(nameOnly, {
    folio: { ...legacy.folio, name: '暮蓝' },
    text: legacy.text.replace('醬紫', '暮蓝'),
  });
  assert.deepEqual(legacy, original);
});

test('does not overwrite independent or adjacent custom Markdown when changing a swatch', () => {
  const { swatchData, swatchPatch } = require('../src/cards/appearance.ts');
  const folio = { kind: 'swatch', color: '#815476', custom: [1] };
  const custom = { type: 'text', text: '### 色样使用说明\n\n[[详细资料]]\n', folio };
  assert.equal(swatchData(custom).description, custom.text);
  assert.deepEqual(swatchPatch(custom, { color: '#123456', name: '浅海' }), {
    folio: { ...folio, color: '#123456', name: '浅海' },
  });
  const mixed = { ...custom, text: '### 🎨 #815476\n第一行正文\n后续还在同一段。' };
  const changed = swatchPatch(mixed, { color: '#123', name: '浅海' });
  assert.equal(changed.text, '### 🎨 #123\n浅海\n第一行正文\n后续还在同一段。');
  assert.equal(swatchData({ ...mixed, ...changed }).description, '\n第一行正文\n后续还在同一段。');
});

test('converts supported text cards without changing Markdown or dropping unknown metadata', () => {
  const { textKindPatch } = require('../src/cards/appearance.ts');
  const node = { type: 'text', text: '# Markdown\n[[链接]]', folio: { tag: { keep: 'extension' }, fontSize: 24 } };
  assert.deepEqual(textKindPatch(node, 'sticky'), { folio: { ...node.folio, kind: 'sticky' } });
  assert.equal(textKindPatch(node, 'note'), null);
  assert.equal(textKindPatch(node, 'swatch'), null);
  assert.equal(textKindPatch({ ...node, folio: { kind: 'table' } }, 'text'), null);
});

const { addExtra, extraChange, extraRun, extractTopic, graftTopic, mindmapFromTopic, pruneExtras } = require('../src/cards/mindmap/model.ts');

function threeBranches() {
  const tree = { root: { id: 'r', text: '中心', children: [
    { id: 'a', text: 'A', children: [{ id: 'a1', text: 'A1', children: [] }] },
    { id: 'b', text: 'B', children: [] },
    { id: 'c', text: 'C', children: [] },
  ] }, layout: 'right', theme: 'classic', size: 'normal', align: false };
  return tree;
}

test('boundaries and summaries are added around a topic, re-spanned and removed', () => {
  const tree = threeBranches();
  const boxed = addExtra(tree, 'b', 'boundary');
  const [boundary] = boxed.mm.boundaries;
  assert.deepEqual([boundary.parent, boundary.from, boundary.to], ['r', 'b', 'b']);
  const grown = extraChange(boxed.mm, 'boundaries', boundary.id, 'grow-start');
  assert.deepEqual(extraRun(grown, grown.boundaries[0]).topics.map((t) => t.id), ['a', 'b']);
  assert.equal(extraChange(grown, 'boundaries', boundary.id, 'grow-start'), grown, 'cannot grow past the first sibling');
  const labelled = extraChange(grown, 'boundaries', boundary.id, { label: '阶段一', dash: 'solid' });
  assert.deepEqual([labelled.boundaries[0].label, labelled.boundaries[0].dash], ['阶段一', 'solid']);
  assert.equal(extraChange(labelled, 'boundaries', boundary.id, { label: undefined }).boundaries[0].label, undefined);
  assert.equal(extraChange(labelled, 'boundaries', boundary.id, 'delete').boundaries, undefined);

  const summed = addExtra(tree, 'c', 'summary');
  const summary = summed.mm.summaries[0];
  assert.equal(summed.id, summary.topic.id);
  assert.equal(topicChange(summed.mm, summary.topic.id, 'text', '小结').summaries[0].topic.text, '小结');
  assert.equal(topicChange(summed.mm, summary.topic.id, 'delete').summaries, undefined);
  const whole = addExtra(tree, 'r', 'boundary').mm.boundaries[0];
  assert.deepEqual([whole.parent, whole.from], ['', 'r']);
});

test('layout places boundaries around their branches and summaries beside them', () => {
  const tree = threeBranches();
  const withBoth = addExtra(addExtra(tree, 'a', 'boundary').mm, 'a', 'summary').mm;
  const { rects, extras, bounds } = layoutMindmap(withBoth);
  const a1 = rects.find((box) => box.topic.id === 'a1');
  const [frame] = extras.boundaries;
  assert.ok(frame.x + frame.width > a1.x + a1.width && frame.y < a1.y, 'boundary does not cover the subtree');
  const [summary] = extras.summaries;
  assert.ok(summary.box.x > a1.x + a1.width, 'summary is not beside the subtree');
  assert.ok(bounds.right >= summary.box.x + summary.box.width, 'bounds leave the summary out');
});

test('pruning re-anchors a run on its surviving ends and keeps unreadable entries', () => {
  const tree = threeBranches();
  tree.boundaries = [{ id: 'x', parent: 'r', from: 'a', to: 'c' }, { id: 'foreign', shape: 'cloud' }];
  const smaller = topicChange(tree, 'a', 'delete');
  assert.deepEqual([smaller.boundaries[0].from, smaller.boundaries[0].to], ['b', 'c']);
  assert.deepEqual(smaller.boundaries[1], { id: 'foreign', shape: 'cloud' });
  assert.equal(pruneExtras(threeBranches()).boundaries, undefined);
});

test('a branch moves between maps with its own annotations and fresh ids on clashes', () => {
  const tree = threeBranches();
  tree.boundaries = [{ id: 'inner', parent: 'a', from: 'a1', to: 'a1' }, { id: 'outer', parent: 'r', from: 'b', to: 'b' }];
  const taken = extractTopic(tree, 'a');
  assert.deepEqual(taken.mm.root.children.map((t) => t.id), ['b', 'c']);
  assert.deepEqual(taken.mm.boundaries.map((b) => b.id), ['outer']);
  assert.deepEqual(taken.extras.boundaries.map((b) => b.id), ['inner']);
  assert.equal(extractTopic(tree, 'r'), null);

  const other = { root: { id: 'a1', text: '另一张', children: [] }, layout: 'both', theme: 'classic', size: 'normal', align: false };
  const merged = graftTopic(other, 'a1', taken.topic, taken.extras);
  const branch = merged.root.children[0];
  assert.equal(branch.id, 'a');
  assert.notEqual(branch.children[0].id, 'a1', 'clashing id was kept');
  assert.equal(merged.boundaries[0].from, branch.children[0].id, 'annotation did not follow the new id');
  assert.equal(branch.side, 'right');

  const fields = mindmapFromTopic(taken.topic, tree, taken.extras);
  assert.equal(fields.text, 'A');
  assert.deepEqual([fields.folio.mm.layout, fields.folio.mm.root.id, fields.folio.mm.boundaries[0].id], ['right', 'a', 'inner']);
});

test('mind maps lay out to the left and upward, and themes size and shape each level', () => {
  const { layoutMindmap } = require('../src/cards/mindmap/model.ts');
  const root = { id: 'r', text: '中心', children: [{ id: 'a', text: '分支', children: [{ id: 'a1', text: '子', children: [] }] }] };
  const at = (layout, theme = 'classic') => {
    const { rects } = layoutMindmap({ root, layout, theme, size: 'normal' });
    return Object.fromEntries(rects.map(box => [box.topic.id, box]));
  };
  const left = at('left');
  assert.ok(left.a.x + left.a.width < left.r.x && left.a1.x + left.a1.width < left.a.x, 'left layout grows leftward');
  const up = at('up');
  assert.ok(up.a.y + up.a.height < up.r.y && up.a1.y + up.a1.height < up.a.y, 'up layout grows upward');
  const classic = at('right');
  assert.deepEqual([classic.r.fontSize, classic.a.fontSize, classic.a1.fontSize], [18, 14, 14], 'classic sizes changed');
  const vivid = at('right', 'vivid');
  assert.deepEqual([vivid.r.fontSize, vivid.a.fontSize, vivid.a1.fontSize], [18, 15, 13], 'theme level sizes not applied');
});

const { locateTopic, topicLines, topicOutline } = require('../src/cards/mindmap/model.ts');

test('a boundary over several picked topics spans the siblings that hold them', () => {
  const tree = threeBranches();
  // Two first-level topics: the run from the first to the last.
  const both = addExtra(tree, ['c', 'a'], 'boundary').mm.boundaries[0];
  assert.deepEqual([both.parent, both.from, both.to], ['r', 'a', 'c']);
  // A topic and a subtopic of another branch: the run is of their first-level topics.
  const mixed = addExtra(tree, ['a1', 'b'], 'summary').mm.summaries[0];
  assert.deepEqual([mixed.parent, mixed.from, mixed.to], ['r', 'a', 'b']);
  // A topic and one of its own subtopics: the run is that topic.
  const inside = addExtra(tree, ['a', 'a1'], 'boundary').mm.boundaries[0];
  assert.deepEqual([inside.parent, inside.from, inside.to], ['r', 'a', 'a']);
  // Beside the centre of a two-sided map the run keeps to one side.
  const sides = addExtra({ ...tree, layout: 'both' }, ['a', 'b'], 'boundary').mm.boundaries[0];
  assert.deepEqual([sides.from, sides.to], ['a', 'a']);
});

test('a summary takes subtopics that change, lay out past it and stay with it', () => {
  const summed = addExtra(threeBranches(), 'b', 'summary');
  const id = summed.id;
  let mm = topicChange(summed.mm, id, 'add', '要点一');
  mm = topicChange(mm, id, 'add', '要点二');
  const [first, second] = mm.summaries[0].topic.children;
  assert.deepEqual([first.text, second.text], ['要点一', '要点二']);
  assert.equal(locateTopic(mm, first.id).summary.id, summed.mm.summaries[0].id);
  mm = topicChange(mm, first.id, 'sibling', '要点一半');
  mm = topicChange(mm, first.id, 'add', '细节');
  mm = topicChange(mm, second.id, 'text', '要点二改');
  assert.deepEqual(mm.summaries[0].topic.children.map((t) => t.text), ['要点一', '要点一半', '要点二改']);
  assert.equal(mm.summaries[0].topic.children[0].children[0].text, '细节');
  // Enter on the summary's own topic makes nothing; its subtopics are laid out to its right.
  assert.equal(topicChange(mm, id, 'sibling', 'x'), mm);
  const { rects, extras } = layoutMindmap(mm);
  const box = extras.summaries[0].box;
  const kids = rects.filter((r) => r.parent === box);
  assert.equal(kids.length, 3);
  for (const kid of kids) assert.ok(kid.x > box.x + box.width, 'subtopics sit past the summary');
  // Folding the summary hides them; deleting a subtopic keeps the summary.
  assert.equal(layoutMindmap(topicChange(mm, id, 'collapse')).rects.filter((r) => r.parent?.summary).length, 0);
  const fewer = topicChange(mm, second.id, 'delete');
  assert.equal(fewer.summaries[0].topic.children.length, 2);
  // Deleting the summary's topic removes the summary with its subtopics.
  assert.equal(topicChange(mm, id, 'delete').summaries, undefined);
});

test('pasted lines become topics and copied topics read as an outline', () => {
  assert.deepEqual(topicLines('- 一\n\n  * [x] 二\r\n3. 三\n• 四 '), ['一', '二', '三', '四']);
  const tree = threeBranches();
  assert.deepEqual(topicOutline(tree.root.children[0]), ['- A', '  - A1']);
});

test('unknown map extra formats survive grafting and cannot be overwritten by a new extra', () => {
  const mm = { ...threeBranches(), summaries: { future: 1 }, boundaries: 'future' };
  assert.equal(readMindmap({ mm }), mm);
  const grafted = graftTopic(mm, 'a', { id: 'incoming', text: '新主题', children: [] });
  assert.equal(grafted.summaries, mm.summaries);
  assert.equal(grafted.boundaries, mm.boundaries);
  assert.equal(addExtra(mm, 'b', 'summary'), null);
  assert.equal(addExtra(mm, 'b', 'boundary'), null);
  assert.equal(graftTopic(mm, 'a', threeBranches().root, { boundaries: [{ id: 'extra' }] }), null);
});

test('adding, moving or pasting a topic cannot exceed the depth accepted by the reader', () => {
  const mm = threeBranches();
  let tip = mm.root.children[1];
  for (let depth = 2; depth <= 200; depth++) {
    const child = { id: 'd' + depth, text: 'branch', children: [] };
    tip.children.push(child);
    tip = child;
  }
  assert.equal(readMindmap({ mm }), mm);
  assert.equal(topicChange(mm, tip.id, 'add', 'too deep'), mm);
  assert.equal(topicChange(mm, 'a', 'move', tip.id), mm);
  assert.equal(graftTopic(mm, tip.id, threeBranches().root), null);
  assert.ok(readMindmap({ mm: topicChange(mm, tip.id, 'sibling', 'allowed') }));
  assert.deepEqual(tip.children, []);
});

test("bold and italic go around a list line's text, not its marker or line break (F-18)", () => {
  const { markdownEdit } = require('../src/cards/authoring.ts');
  const source = '1. 第一行\n2. 第二行文字\n3. 末行';
  const from = source.indexOf('2. ');
  const to = source.indexOf('\n', from) + 1;
  const italic = markdownEdit(source, from, to, 'italic');
  assert.equal(italic.value, '1. 第一行\n2. *第二行文字*\n3. 末行');
  assert.equal(italic.value.slice(italic.start, italic.end), '第二行文字');
  // Selecting the line again, stars included, takes the italic off.
  const back = markdownEdit(italic.value, from, italic.value.indexOf('\n', from), 'italic');
  assert.equal(back.value, source);
  assert.equal(markdownEdit('- [ ] 待办', 0, 8, 'bold').value, '- [ ] **待办**');
  assert.equal(markdownEdit('> 引用', 0, 4, 'bold').value, '> **引用**');
  // Several lines: each line's text is marked on its own.
  assert.equal(markdownEdit(source, 0, source.length, 'bold').value, '1. **第一行**\n2. **第二行文字**\n3. **末行**');
});

test('the live editor finds only the colour wrappers it can hide (F-17)', () => {
  const { inkSpans } = require('../src/cards/live-ink.ts');
  const text = 'a <span style="color:#112233;">红</span> b <span style="background-color:#445566;">底</span> <span class="x">c</span> <span style="color:#112233;"></span>';
  const spans = inkSpans(text);
  assert.equal(spans.length, 2);
  assert.equal(text.slice(...spans[0].open), '<span style="color:#112233;">');
  assert.equal(text.slice(spans[0].open[1], spans[0].close[0]), '红');
  assert.equal(text.slice(...spans[0].close), '</span>');
  assert.equal(spans[0].color, '#112233');
  assert.equal(spans[1].background, '#445566');
});

test("runs of blank lines keep their height when a card renders", async () => {
  const { keepBlankLines } = await import("../src/cards/content.ts");
  assert.equal(keepBlankLines("一\n\n二"), "一\n\n二", "a single blank line changed");
  assert.equal(keepBlankLines("一\n\n\n\n二"), "一\n\n<br class=\"folio-blank-line\">\n<br class=\"folio-blank-line\">\n\n二", "extra blank lines were folded");
  assert.equal(keepBlankLines("一\n\n\n"), "一", "trailing blank lines still draw");
  assert.equal(keepBlankLines("```\na\n\n\n\nb\n```\n\n\n后"), "```\na\n\n\n\nb\n```\n\n<br class=\"folio-blank-line\">\n\n后", "code was changed");
});

test('topics are put before or after another, keeping sides, frames and no-op drops', () => {
  const { topicNeighbour } = require('../src/cards/mindmap/model.ts');
  const leaf = (id, extra = {}) => ({ id, text: id, children: [], ...extra });
  const map = (extra = {}) => ({ layout: 'right', root: { id: 'r', text: 'R', children: [leaf('a', { children: [leaf('a1')] }), leaf('b'), leaf('c'), leaf('d')] }, ...extra });
  const order = (mm, side) => mm.root.children.filter((child) => !side || child.side === side).map((child) => child.id).join('');
  assert.equal(order(topicChange(map(), 'd', 'before', 'a')), 'dabc');
  assert.equal(order(topicChange(map(), 'a', 'after', 'c')), 'bcad');
  const nested = topicChange(map(), 'd', 'after', 'a1');
  assert.deepEqual(nested.root.children[0].children.map((child) => child.id), ['a1', 'd']);
  // Where it already is, inside itself, beside the root: nothing changes.
  const mm = map();
  for (const [id, action, anchor] of [['b', 'after', 'a'], ['b', 'before', 'c'], ['a', 'after', 'a1'], ['a', 'before', 'r'], ['r', 'before', 'a']])
    assert.equal(topicChange(mm, id, action, anchor), mm, id + ' ' + action + ' ' + anchor);
  // On a two-sided map only the moved branch may change side.
  const both = map({ layout: 'both' });
  const crossed = topicChange(both, 'c', 'before', 'b');
  assert.deepEqual([order(crossed, 'right'), order(crossed, 'left')], ['a', 'cbd']);
  assert.equal(topicNeighbour(both, 'c', false), 'a');
  assert.equal(topicNeighbour(both, 'c', true), null);
  // A frame keeps a topic moved within it and lets go of one moved away.
  const framed = map({ boundaries: [{ id: 'f', parent: 'r', from: 'a', to: 'b' }] });
  const ends = (next) => next.boundaries.map((entry) => entry.from + entry.to).join();
  assert.equal(ends(topicChange(framed, 'a', 'after', 'b')), 'ba');
  assert.equal(ends(topicChange(framed, 'a', 'after', 'd')), 'bb');
});

test('topic boxes take the size of measured text, down to a smallest one, and count their borders', () => {
  const { setTopicMeasure } = require('../src/cards/mindmap/model.ts');
  const size = (style) => layoutMindmap({ root: { id: 'r', text: 'R', children: [{ id: 'a', text: 'wide', style, children: [] }] } }).rects[1];
  const plain = size();
  assert.ok(size({ borderWidth: 10 }).height >= plain.height && size({ borderWidth: 10 }).width === plain.width + 16);
  let closed = 0;
  setTopicMeasure(() => ({ measure: (text) => text === 'wide' ? { width: 200, height: 90 } : null, close: () => { closed += 1; } }));
  try {
    const grown = size();
    assert.deepEqual([grown.width, grown.height], [222, 100]);
    assert.equal(closed, 1);
    setTopicMeasure(() => ({ measure: () => ({ width: 1, height: 1 }), close() {} }));
    assert.deepEqual([size().width, size().height], [40, 31]);
  } finally {
    setTopicMeasure(null);
  }
});

test('joined topics stand ahead of and midway between what leads into them, clear of other topics', () => {
  const leaf = (id, ...children) => ({ id, text: id, children });
  const root = leaf('r', leaf('a', leaf('a1', leaf('x1'), leaf('x2'), leaf('x3')), leaf('a2')), leaf('b', leaf('b1'), leaf('b2')), leaf('c', leaf('c1')), leaf('d'));
  const joins = (text) => text.split(' ').map((pair) => ({ from: pair.split('>')[0], to: pair.split('>')[1] }));
  const sets = { none: [], near: joins('b>a1'), far: joins('c>a1'), many: joins('b1>a1 c1>a1'), top: joins('a>d b>d'), chain: joins('b>a1 x1>c1'), circle: joins('b1>a1 a1>b1'), own: joins('x1>a1 a>x1 zz>a1 r>a1') };
  for (const layout of ['right', 'left', 'both', 'down', 'up', 'timeline', 'list']) for (const align of [false, true]) for (const [name, lines] of Object.entries(sets)) {
    const label = [layout, align, name].join(' ');
    const { rects, bounds, joined } = layoutMindmap({ root, layout, theme: 'classic', align }, undefined, lines);
    assert.equal(rects.length, 13, label);
    for (const [i, a] of rects.entries()) {
      assert.ok([a.x, a.y].every(Number.isFinite), label);
      assert.ok(a.x >= bounds.left && a.y >= bounds.top && a.x + a.width <= bounds.right && a.y + a.height <= bounds.bottom, label + ' bounds');
      for (const b of rects.slice(i + 1)) assert.ok(a.x + a.width <= b.x + 0.5 || b.x + b.width <= a.x + 0.5 || a.y + a.height <= b.y + 0.5 || b.y + b.height <= a.y + 0.5, `${label}: ${a.topic.id} on ${b.topic.id}`);
    }
    if (['none', 'circle', 'own'].includes(name) || layout === 'list') {
      assert.equal(joined.size, 0, label);
      assert.deepEqual(rects.map((r) => [r.x, r.y]), layoutMindmap({ root, layout, theme: 'classic', align }).rects.map((r) => [r.x, r.y]), label);
    }
    const at = Object.fromEntries(rects.map((r) => [r.topic.id, r]));
    const across = layout !== 'right' && layout !== 'left';
    const mid = (id, wide = across) => wide ? at[id].x + at[id].width / 2 : at[id].y + at[id].height / 2;
    if (['near', 'far', 'many'].includes(name) && ['right', 'left', 'down', 'up'].includes(layout)) {
      // Midway between the first and last that lead into it, and further out than all that lies between them.
      const ends = ['a', ...lines.map((line) => line.from)].map((id) => mid(id));
      assert.ok(Math.abs(mid('a1') - (Math.min(...ends) + Math.max(...ends)) / 2) < 0.5, label + ' is not midway');
      const out = (id) => layout === 'right' ? at[id].x : layout === 'left' ? -at[id].x - at[id].width : layout === 'down' ? at[id].y : -at[id].y - at[id].height;
      const end = (id) => out(id) + (across ? at[id].height : at[id].width);
      for (const id of ['a2', 'b', ...(name === 'near' ? [] : ['b1', 'b2'])]) assert.ok(out('a1') > end(id), `${label}: beside ${id}`);
    }
    if (name === 'top' && layout === 'timeline') {
      // Its own topics are joined at its end, on the axis; the rest keep taking turns above and below.
      assert.ok(Math.abs(mid('d', false)) < 0.5 && rects.every((r) => r.topic.id === 'd' || r.x + r.width < at.d.x), label + ' is not at the end');
      assert.deepEqual(['a', 'b', 'c'].map((id) => Math.sign(mid(id, false))), [-1, 1, -1], label);
    }
  }
});
