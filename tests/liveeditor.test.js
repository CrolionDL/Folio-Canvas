'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createLiveEditor, hasMarkdownSyntax } = require('../src/cards/live-editor.ts');

test('recognises Markdown a plain-text card would otherwise show literally', () => {
  for (const source of ['# 标题', '正文\n- 列表', '1. 第一', '> 引用', '**粗体**', '一个 *强调* 词', '`代码`',
    '[[笔记]]', '[链接](https://example.com)', '~~删除~~', '==高亮==', '```\ncode\n```', '---',
    '前文\n\n| 名称 | 数量 |\n| --- | --: |\n| 苹果 | 1 |', 'a | b\n:-: | ---', '| 一列 |\n| --- |']) {
    assert.ok(hasMarkdownSyntax(source), source);
  }
  for (const source of ['普通文字', '3*4=12', 'a - b', '#话题', '价格 5*3 和 2*6', '', 'a | b\nc | d', '名称 | 数量\n--', '| 只有一行 |']) {
    assert.ok(!hasMarkdownSyntax(source), source);
  }
});

test('falls back when the host offers no embeddable Markdown editor', () => {
  assert.equal(createLiveEditor(null, {}), null);
  assert.equal(createLiveEditor({ embedRegistry: {} }, {}), null);
});
