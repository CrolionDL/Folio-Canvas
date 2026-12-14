'use strict';

require("../src/i18n/index.ts").setLanguage("zh");
const test = require('node:test');
const assert = require('node:assert/strict');
const { TRADITIONAL, PICKS, fullHex, inkOn, nearestColorName, randomNamedColor } = require('../src/ui/colors.ts');

test('names a colour by the nearest traditional colour and picks readable ink', () => {
  assert.equal(nearestColorName('#4C8DAE'), '群青');
  assert.equal(nearestColorName('#4C8DAF'), '群青');
  assert.equal(nearestColorName('#000'), '漆黑');
  assert.equal(fullHex('#abc'), '#AABBCC');
  assert.match(inkOn('#FFFFFF'), /0, 0, 0/);
  assert.match(inkOn('#161823'), /255, 255, 255/);
  assert.ok(PICKS.flat().every(Boolean), 'every quick pick names a listed colour');
  assert.equal(new Set(TRADITIONAL.map(color => color.name)).size, TRADITIONAL.length);
});

test('a random colour is never the current one', () => {
  const first = TRADITIONAL[0].hex;
  assert.notEqual(randomNamedColor(first, () => 0).hex, first);
  assert.ok(TRADITIONAL.includes(randomNamedColor('', () => 0.999999)));
});

test('a swatch name that echoes its colour follows colour changes; a chosen name stays', () => {
  const { newSwatchFields, swatchData, swatchPatch } = require('../src/cards/appearance.ts');
  const node = newSwatchFields(() => 0);
  assert.equal(node.text, `### 🎨 ${node.folio.color}\n${nearestColorName(node.folio.color)}`);
  assert.equal(node.folio.name, undefined);
  const shuffled = { ...node, ...swatchPatch(node, { color: '#4C8DAE' }) };
  assert.equal(shuffled.text, '### 🎨 #4C8DAE\n群青');
  assert.equal(shuffled.folio.name, undefined, 'an automatic name is not stored');
  const named = { ...shuffled, ...swatchPatch(shuffled, { name: '雨后' }) };
  const recoloured = { ...named, ...swatchPatch(named, { color: '#9D2933' }) };
  assert.equal(swatchData(recoloured).name, '雨后');
  assert.equal(recoloured.text, '### 🎨 #9D2933\n雨后');
});

test('switching language changes swatch labels while preserving all quick picks', (context) => {
  const { setLanguage } = require('../src/i18n/index.ts');
  context.after(() => setLanguage('zh'));
  const hex = PICKS.flat().map(color => color.hex);
  setLanguage('en');
  assert.equal(nearestColorName('#4C8DAE'), 'Ultramarine');
  assert.equal(new Set(TRADITIONAL.map(color => color.name)).size, TRADITIONAL.length);
  for (const color of TRADITIONAL) assert.match(color.name, /^[A-Za-z ]+$/);
  assert.deepEqual(PICKS.flat().map(color => color.hex), hex);
  setLanguage('zh');
  assert.equal(nearestColorName('#4C8DAE'), '群青');
});
