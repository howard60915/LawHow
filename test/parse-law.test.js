'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseText, rocDateToIso, cnToInt } = require('../scripts/parse-law');

const FIXTURE = [
  '    法規名稱：測試法',
  '    修正日期：民國 115 年 08 月 17 日',
  '    生效狀態：※本法規部分或全部條文尚未生效',
  '    1.八十八年四月二十一日增訂之第 166-1    條條文施行日期，由行政院會',
  '     同司法院另定之。',
  '',
  '    第 一 編 總則',
  '      第 一 章 法例',
  '    第 1 條',
  '    民事，法律所未規定者，依習慣；無習慣者，依法理。',
  '',
  '    第 2 條',
  '1   行為後法律有變更者，適用行為時之法律。但行為後之法律有利於行為人者，適用最有利於行為',
  '    人之法律。',
  '2   稱公務員者，謂下列人員：',
  '    一、依法令服務於國家、地方自治團體所屬機關而具有法定職務權限，以及其他依法令從事於公',
  '       共事務，而具有法定職務權限者。',
  '    二、受國家委託者。',
  '3   第三項。',
  '    第 2-1 條',
  '    （刪除）',
  '        第 八 節之一 旅遊',
  '\f第 3 條',
  '單項零縮排頁。',
  '第 二 編 債',
  '             第 一 目   共同財產制',
  '第 4 條',
  '本法於凡在中華民國領域外犯下列各罪者，適用之：',
  '一、內亂罪。',
  '二、外患罪。',
].join('\n');

test('parseText builds tree, articles, paragraphs and items', () => {
  const doc = parseText(FIXTURE, { id: 't', name: '測試法', short: '測' });
  assert.equal(doc.revisionDate, '2026-08-17');
  assert.equal(doc.status, '※本法規部分或全部條文尚未生效');
  assert.equal(doc.articles.length, 5);
  assert.deepEqual(doc.articles.map((a) => a.id), ['t:1', 't:2', 't:2-1', 't:3', 't:4']);

  const a2 = doc.articles[1];
  assert.equal(a2.paragraphs.length, 3);
  assert.equal(a2.paragraphs[0].text, '行為後法律有變更者，適用行為時之法律。但行為後之法律有利於行為人者，適用最有利於行為人之法律。');
  assert.equal(a2.paragraphs[1].items.length, 2);
  assert.equal(a2.paragraphs[1].items[0].text, '依法令服務於國家、地方自治團體所屬機關而具有法定職務權限，以及其他依法令從事於公共事務，而具有法定職務權限者。');
  assert.deepEqual(a2.path, ['第一編 總則', '第一章 法例']);

  const a21 = doc.articles[2];
  assert.equal(a21.deleted, true);
  assert.equal(a21.sub, 1);
  assert.equal(a21.key, '2-1');

  const a3 = doc.articles[3];
  assert.equal(a3.paragraphs[0].text, '單項零縮排頁。');
  assert.deepEqual(a3.path, ['第一編 總則', '第一章 法例', '第八節之一 旅遊']);

  const a4 = doc.articles[4];
  assert.equal(a4.paragraphs[0].items.length, 2);
  assert.deepEqual(a4.path, ['第二編 債', '第一目 共同財產制']);

  // tree: two 編 at root; second 編 contains a 目 section directly
  assert.equal(doc.tree.length, 2);
  assert.equal(doc.tree[1].children[0].type, '目');
  assert.equal(doc.tree[1].children[0].children[0].id, 't:4');
  assert.equal(doc.sectionCount, 5);
});

test('項 out of sequence throws', () => {
  const bad = '第 一 編 總則\n第 1 條\n1   甲\n3   乙\n';
  assert.throws(() => parseText(bad, { id: 't' }), /項 out of sequence/);
});

test('helpers', () => {
  assert.equal(rocDateToIso('民國 115 年 07 月 22 日'), '2026-07-22');
  assert.equal(cnToInt('十'), 10);
  assert.equal(cnToInt('十一'), 11);
  assert.equal(cnToInt('二十四'), 24);
});

test('parseCite: 項 and 款', () => {
  const U = require('../src/shared/law-utils');
  const c = (s, law = 'civil') => U.parseCite(s, law);
  assert.deepEqual(c('184'), { id: 'civil:184' });
  assert.deepEqual(c('15-1'), { id: 'civil:15-1' });
  assert.deepEqual(c('第15條之1'), { id: 'civil:15-1' });
  for (const s of ['刑15-II', '刑15-ii', '刑法 §15-Ⅱ', '刑１５－Ⅱ', '刑15II']) assert.deepEqual(c(s), { id: 'criminal:15', para: 2 }, s);
  assert.deepEqual(c('15-II', 'criminal'), { id: 'criminal:15', para: 2 });
  assert.deepEqual(c('15-1-II'), { id: 'civil:15-1', para: 2 });
  assert.deepEqual(c('15-2-I-3'), { id: 'civil:15-2', para: 1, item: 3 });
  for (const s of ['', 'abc', 'II', '15-IIII', '15-2-3', '15-I-2-3']) assert.equal(c(s), null, s);
});

test('citeLabel round-trips and citeExists checks the article', () => {
  const U = require('../src/shared/law-utils');
  for (const s of ['民 §184', '民 §15-1', '刑 §15-II', '民 §15-2-I-3']) assert.equal(U.citeLabel(U.parseCite(s), null), s);
  const a = { paragraphs: [{ items: [{}, {}] }, { items: [] }] };
  assert.ok(U.citeExists(a, { id: 'x' }));
  assert.ok(U.citeExists(a, { id: 'x', para: 2 }));
  assert.ok(U.citeExists(a, { id: 'x', para: 1, item: 2 }));
  assert.ok(!U.citeExists(a, { id: 'x', para: 3 }));
  assert.ok(!U.citeExists(a, { id: 'x', para: 1, item: 3 }));
  assert.ok(!U.citeExists(a, { id: 'x', para: 1, item: 0 }));
  assert.ok(!U.citeExists({ ...a, deleted: true }, { id: 'x', para: 1 }));
  assert.ok(!U.citeExists(undefined, { id: 'x' }));
});

test('parseRefInput', () => {
  const U = require('../src/shared/law-utils');
  assert.equal(U.parseRefInput('184', 'civil'), 'civil:184');
  assert.equal(U.parseRefInput('15之1', 'civil'), 'civil:15-1');
  assert.equal(U.parseRefInput('刑277', 'civil'), 'criminal:277');
  assert.equal(U.parseRefInput('民法 第184條之1', 'criminal'), 'civil:184-1');
  assert.equal(U.parseRefInput('abc', 'civil'), null);
  assert.equal(U.parseRefInput('', 'civil'), null);
});
