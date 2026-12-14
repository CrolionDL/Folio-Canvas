'use strict';
require("../src/i18n/index.ts").setLanguage("zh");
const test = require('node:test');
const assert = require('node:assert/strict');
const { VERSION, families, tones, cardTone, swatch, contrast, inlineEdit, inlineRange } = require('../src/ui/palette.ts');
const { cardColorPatch } = require('../src/cards/appearance.ts');
const { CanvasDocument } = require("../src/core/document.ts");

test('bookmarks have distinct stable hex keys, readable day and night inks and fixed white', () => {
  assert.deepEqual(families.map(g => g.tones.length), [9, 8, 8, 8, 8, 8, 8]);
  assert.equal(tones.size, 57);
  for (const tone of tones.values()) {
    for (const { fill, ink, body } of [tone.day, tone.night]) {
      assert.ok(contrast(fill, ink) >= 4.5 && contrast(fill, body) >= 4.5, tone.label);
      assert.ok(contrast(fill, swatch(tone, 'font', fill)) >= 4.5, tone.label);
    }
  }
  assert.equal(tones.get('#FFFFFF').night.fill, '#FFFFFF');
  assert.equal(tones.get('#E9F0F7').night.fill, '#293646');
});

test('legacy numbered, graphite and arbitrary RGB colours never opt in by value', () => {
  for (const color of ['1','2','3','4','5','6','#595959','#FFFFFF','#E9F0F7','#9D2933']) {
    for (const palette of [undefined, 'light', 'classic', 'foreign']) {
      assert.equal(cardTone({ color, folio: { palette } }), undefined);
    }
  }
  assert.equal(cardTone({color:'#abcdef',folio:{palette:VERSION}}), undefined);
});

test('changing one fill preserves large integers, free endpoints, extensions and old sibling tokens', () => {
  const source = '{"nodes":[{"id":"n","type":"text","text":"a","x":0,"y":0,"width":100,"height":90,"color":"4","folio":{"kind":"note","palette":"classic","fontColor":"#BEEFED","borderColor":"#ABCDEF","foreign":9007199254740993}}, { "id":"old","type":"text","text":"b","x":200,"y":0,"width":100,"height":90, "color":"3" }],"edges":[],"folio":{"lines":[{"id":"x","fromNode":"old","toX":0,"toY":10}]}}';
  const doc = new CanvasDocument(source);
  const change = (value, variant) => doc.edit(d => { const n=d.nodes[0]; Object.assign(n,cardColorPatch(n,value,variant)); });
  change('#9D2933', VERSION);
  assert.equal(doc.source, source.replace('"4"', '"#9D2933"').replace('"classic"', '"folio-v1"'));
  assert.equal(cardTone(new CanvasDocument(doc.source).data.nodes[0]).label,'胭脂');
  change('4', 'classic');
  assert.equal(doc.source, source);
  change('#9D2933', VERSION);
  change(undefined, undefined);
  assert.equal(doc.data.nodes[0].folio.palette, undefined);
  assert.equal(doc.data.nodes[0].color, undefined);
  assert.equal(doc.data.nodes[0].folio.fontColor, '#BEEFED');
  assert.ok(doc.source.includes('9007199254740993'));
  doc.history(); doc.history();
  assert.equal(doc.source, source);
});

test('local ink and highlight share one reversible wrapper without touching adjacent Markdown', () => {
  let source='**before** text [[after]]',start=11,end=15;
  const edit = (role, color) => {
    const n = inlineEdit(inlineRange(source,start,end),role,color);
    source=source.slice(0,n.from)+n.insert+source.slice(n.to);
    start=n.start; end=n.end;
    assert.equal(source.slice(start,end),'text');
  };
  edit('inline','#884455');edit('highlight','#FFEEDD');edit('inline','#999999');
  assert.equal(source,'**before** <span style="color:#999999;background-color:#FFEEDD;">text</span> [[after]]');
  edit('inline');edit('highlight');
  assert.equal(source,'**before** text [[after]]');
  assert.equal(inlineRange('a\nb',0,3),null);
  assert.equal(inlineRange('<b>x</b>',0,4),null);
});

test('acceptance canvas contains one editable fill, white-paper ink and border per tone', () => {
  const { source, expected } = require('../tools/create-palette-sample.cjs').buildSample();
  const doc = new CanvasDocument(source);
  assert.equal(doc.issue, '');
  const nodes = new Map(doc.data.nodes.map(n => [n.id, n]));
  assert.deepEqual(new Set(expected.map(t => t.day)), new Set(tones.keys()));
  assert.equal(new Set(expected.flatMap(t => [t.fill, t.font, t.border])).size, 171);
  for (const t of expected) {
    const tone = tones.get(t.day);
    assert.equal(cardTone(nodes.get(t.fill)), tone);
    assert.equal(nodes.get(t.fill).text, tone.label);
    const font = nodes.get(t.font), frame = nodes.get(t.border);
    assert.equal(font.folio.fontColor, swatch(tone, 'font', '#FFFFFF'));
    assert.equal(frame.folio.borderColor, swatch(tone, 'border', '#FFFFFF'));
    assert.equal(frame.text, tone.hex);
    assert.equal(font.color, '#FFFFFF');
    assert.equal(frame.color, '#FFFFFF');
  }
});

test('inline colour inside a list keeps the list marker, the line break and emphasis outside (F-18)', () => {
  const apply = (source, from, to, color) => {
    const range = inlineRange(source, from, to);
    assert.ok(range, 'no range for ' + JSON.stringify(source.slice(from, to)));
    const n = inlineEdit(range, 'inline', color);
    return source.slice(0, n.from) + n.insert + source.slice(n.to);
  };
  const list = '1. 第一行\n2. *第二行文字*\n3. 末行';
  const line = list.indexOf('2. ');
  const lineEnd = list.indexOf('\n', line) + 1;
  // Whole line, with its number and line break.
  const once = apply(list, line, lineEnd, '#884455');
  assert.equal(once, '1. 第一行\n2. *<span style="color:#884455;">第二行文字</span>*\n3. 末行');
  // A second colour: whole line, text only, or text with the stars.
  const second = '1. 第一行\n2. *<span style="color:#999999;">第二行文字</span>*\n3. 末行';
  const at = once.indexOf('2. ');
  const end = once.indexOf('\n', at);
  assert.equal(apply(once, at, end + 1, '#999999'), second);
  const text = once.indexOf('第二行文字');
  assert.equal(apply(once, text, text + 5, '#999999'), second);
  assert.equal(apply(once, at + 3, end, '#999999'), second);
  // Emphasis an older edit left inside the wrapper moves outside.
  const legacy = '<span style="color:#884455;">*文字*</span>';
  assert.equal(apply(legacy, 0, legacy.length, '#999999'), '*<span style="color:#999999;">文字</span>*');
  assert.equal(apply(legacy, legacy.indexOf('文字'), legacy.indexOf('文字') + 2, '#999999'), '*<span style="color:#999999;">文字</span>*');
  // Clearing the colour leaves the emphasis.
  const cleared = inlineEdit(inlineRange(second, at, end), 'inline', '');
  assert.equal(second.slice(0, cleared.from) + cleared.insert + second.slice(cleared.to), '1. 第一行\n2. *第二行文字*\n3. 末行');
  // Unpaired markers are not taken for a wrapper.
  assert.equal(inlineRange('*a* b *c*', 0, 9).text, '*a* b *c*');
});
