'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { deltaToMarkdown } = require('../src/shared/delta-to-markdown');
const U = require('../src/shared/law-utils');

test('headers, inline formats, lists, quote, code, lawref', () => {
  const delta = {
    ops: [
      { insert: '三個請求權基礎' }, { attributes: { header: 2 }, insert: '\n' },
      { insert: 'Ⅰ前段：' }, { insert: '權利', attributes: { bold: true } }, { insert: '侵害' }, { attributes: { list: 'ordered' }, insert: '\n' },
      { insert: 'Ⅰ後段：' }, { insert: '故意', attributes: { underline: true } }, { attributes: { list: 'ordered' }, insert: '\n' },
      { insert: '子項' }, { attributes: { list: 'bullet', indent: 1 }, insert: '\n' },
      { insert: '競合時先看 ' }, { insert: { lawref: { id: 'civil:227', label: '§227' } } }, { insert: ' 不完全給付。\n' },
      { insert: '引言' }, { attributes: { blockquote: true }, insert: '\n' },
      { insert: 'code' }, { attributes: { 'code-block': true }, insert: '\n' },
      { insert: '連結', attributes: { link: 'https://example.com' } }, { insert: ' 與 ' }, { insert: '斜體', attributes: { italic: true } }, { insert: '\n' },
    ],
  };
  const md = deltaToMarkdown(delta);
  assert.equal(md, [
    '## 三個請求權基礎',
    '',
    '1. Ⅰ前段：**權利**侵害',
    '2. Ⅰ後段：<u>故意</u>',
    '    - 子項',
    '',
    '競合時先看 民 §227 不完全給付。',
    '',
    '> 引言',
    '',
    '```',
    'code',
    '```',
    '[連結](https://example.com) 與 *斜體*',
    '',
  ].join('\n'));
});

test('lawref keeps 項 and 款', () => {
  const md = deltaToMarkdown({ ops: [{ insert: { lawref: { id: 'criminal:15', para: 2 } } }, { insert: ' ' }, { insert: { lawref: { id: 'civil:15-2', para: 1, item: 3 } } }, { insert: '\n' }] });
  assert.equal(md, '刑 §15-II 民 §15-2-I-3\n');
});

test('lawref label is derived from id, healing missing or stale labels', () => {
  const delta = {
    ops: [
      { insert: { lawref: { id: 'criminal:277' } } }, { insert: ' ' },
      { insert: { lawref: { id: 'civil:184', label: 'undefined' } } }, { insert: '\n' },
    ],
  };
  assert.equal(deltaToMarkdown(delta), '刑 §277 民 §184\n');
});

test('empty delta', () => {
  assert.equal(deltaToMarkdown({ ops: [{ insert: '\n' }] }), '\n');
  assert.equal(deltaToMarkdown(null), '\n');
});

test('law-utils: labels, query normalization, reference detection', () => {
  assert.equal(U.fullLabel('15-1'), '第 15 條之 1');
  assert.equal(U.refLabel('criminal:277', 'civil'), '刑 §277');
  assert.equal(U.refLabel('civil:184', 'civil'), '§184');
  assert.equal(U.normalizeArticleQuery('第１８４條'), '184');
  assert.equal(U.normalizeArticleQuery('15之1'), '15-1');
  assert.equal(U.normalizeArticleQuery('侵權'), null);
  assert.equal(U.cnToInt('一千一百七十三'), 1173);
  assert.equal(U.cnToInt('二百十一'), 211);
  assert.equal(U.cnToInt('三百零五'), 305);
  assert.equal(U.cnToInt('十'), 10);
  const refs = U.detectRefs({
    id: 'civil:1224', law: 'civil', number: 1224,
    searchText: '特留分，由依第一千一百七十三條算定之應繼財產中算定之。前條及刑法第二百七十七條之規定亦同。第三百三十九條之四。',
  });
  assert.deepEqual(refs, ['civil:1173', 'criminal:277', 'civil:339-4', 'civil:1223']);
});

test('new editor formats: h1/h4 and strike export; font, size, align and indent fall back to plain text', () => {
  const md = deltaToMarkdown({ ops: [
    { insert: '總論' }, { insert: '\n', attributes: { header: 1 } },
    { insert: '小節' }, { insert: '\n', attributes: { header: 4 } },
    { insert: '明體', attributes: { font: 'ming' } }, { insert: '大字', attributes: { size: 'large' } }, { insert: '劃掉', attributes: { strike: true } }, { insert: '\n' },
    { insert: '置中' }, { insert: '\n', attributes: { align: 'center' } },
    { insert: '縮排' }, { insert: '\n', attributes: { indent: 1 } },
  ] });
  assert.equal(md, '# 總論\n\n#### 小節\n\n明體大字~~劃掉~~\n\n置中\n\n縮排\n');
});
