'use strict';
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
