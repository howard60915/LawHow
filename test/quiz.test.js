'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Q = require('../src/shared/quiz-utils');
const exp = require('../src/main/export');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { QuizStore } = require('../src/main/quiz-store');

test('parseQuizImport: extracts fenced JSON with commentary and normalizes all 4 types', () => {
  const raw = [
    '好的，這是根據您的來源設計的測驗：',
    '```json',
    JSON.stringify({
      title: '侵權行為綜合測驗',
      questions: [
        {
          type: 'single',
          difficulty: '基礎',
          question: '民法第184條第1項前段保護客體為何？',
          options: ['A. 權利', 'B. 純粹經濟上損失', 'C. 單純期待', 'D. 商業機會'],
          answer: 'A',
          explanation: '參見 民 §184 I 前段。',
        },
        {
          type: 'multiple',
          difficulty: 'hard',
          question: '關於共同侵權行為，下列何者正確？',
          options: ['(A) 數人共同不法侵害他人權利', 'B、負連帶損害賠償責任', 'C. 僅限故意', 'D. 造意人及幫助人視為共同行為人'],
          answer: ['A', 'B', 'D'],
          explanation: '依民法第185條，包含造意人與幫助人。',
        },
        {
          type: 'tf',
          question: '刑法第277條為普通傷害罪。',
          answer: '正確',
          explanation: '刑 §277 I 規定。',
        },
        {
          type: 'short',
          question: '簡述請求權基礎檢討順序。',
          answer: '契約 → 類似契約 → 無因管理 → 物權 → 不當得利 → 侵權行為',
          explanation: '避免遺漏特別規定。',
        },
      ],
    }),
    '```',
    '祝您考試順利！',
  ].join('\n');

  const res = Q.parseQuizImport(raw, { defaultLaw: 'civil' });
  assert.equal(res.ok, true);
  assert.equal(res.title, '侵權行為綜合測驗');
  assert.equal(res.questions.length, 4);
  assert.equal(res.warnings.length, 0);

  // single
  assert.equal(res.questions[0].type, 'single');
  assert.equal(res.questions[0].difficulty, 'easy');
  assert.equal(res.questions[0].options[0], '權利');
  assert.equal(res.questions[0].answer, 0);
  assert.deepEqual(res.questions[0].refs, ['civil:184']);

  // multiple
  assert.equal(res.questions[1].type, 'multiple');
  assert.equal(res.questions[1].difficulty, 'hard');
  assert.deepEqual(res.questions[1].answer, [0, 1, 3]);
  assert.equal(res.questions[1].options[1], '負連帶損害賠償責任');
  assert.deepEqual(res.questions[1].refs, ['civil:185']);

  // tf
  assert.equal(res.questions[2].type, 'tf');
  assert.equal(res.questions[2].answer, true);
  assert.deepEqual(res.questions[2].refs, ['criminal:277']);

  // short
  assert.equal(res.questions[3].type, 'short');
  assert.match(res.questions[3].answer, /侵權行為/);
});

test('parseQuizImport: accepts compact letter string for multiple-choice and bare array', () => {
  const res = Q.parseQuizImport(JSON.stringify([
    {
      type: '多選題',
      question: '測試多選',
      options: ['甲', '乙', '丙', '丁'],
      answer: 'CA',
    },
  ]));
  assert.equal(res.ok, true);
  assert.equal(res.questions[0].type, 'multiple');
  assert.deepEqual(res.questions[0].answer, [0, 2]);
});

test('parseQuizImport: rejects invalid or empty JSON', () => {
  assert.equal(Q.parseQuizImport('沒有 JSON').ok, false);
  assert.equal(Q.parseQuizImport('{broken').ok, false);
  assert.equal(Q.parseQuizImport('{"title":"x","questions":[]}').ok, false);
});

test('gradeQuestion: single, multiple with missed/extra, tf, short', () => {
  const multi = { type: 'multiple', answer: [0, 2] };
  assert.deepEqual(Q.gradeQuestion(multi, [2, 0]), { gradable: true, correct: true, missed: [], extra: [] });
  assert.deepEqual(Q.gradeQuestion(multi, [0, 1]), { gradable: true, correct: false, missed: [2], extra: [1] });
  assert.equal(Q.gradeQuestion({ type: 'single', answer: 1 }, 1).correct, true);
  assert.equal(Q.gradeQuestion({ type: 'single', answer: 1 }, 0).correct, false);
  assert.equal(Q.gradeQuestion({ type: 'tf', answer: false }, false).correct, true);
  assert.equal(Q.gradeQuestion({ type: 'short', answer: '參考' }, '我的答案').gradable, false);
});

test('buildNotebookLMPrompt includes counts, multiple-choice and JSON schema', () => {
  const p = Q.buildNotebookLMPrompt({
    title: '民總測驗',
    counts: { single: 2, multiple: 3, tf: 1, short: 1 },
    difficulty: 'hard',
    lawFocus: '民 §184',
  });
  assert.match(p, /共 7 題/);
  assert.match(p, /多選題 3 題/);
  assert.match(p, /民 §184/);
  assert.match(p, /"type": "multiple"/);
});

test('export: ensureMdName sanitizes illegal chars and appends .md once', () => {
  assert.equal(exp.ensureMdName('W06/侵權:總論*.md', 'fallback'), 'W06_侵權_總論_.md');
  assert.equal(exp.ensureMdName('期中複習', 'fallback'), '期中複習.md');
  assert.equal(exp.ensureMdName('', '預設檔名'), '預設檔名.md');
});

test('export: buildBundleMarkdown combines multiple class notes and deduplicates linked articles', () => {
  const laws = { civil: { name: '民法' }, criminal: { name: '中華民國刑法' } };
  const art184 = {
    id: 'civil:184',
    law: 'civil',
    key: '184',
    path: ['債編', '侵權行為'],
    paragraphs: [{ no: 1, text: '因故意或過失...', items: [] }],
  };
  const md = exp.buildBundleMarkdown({
    title: '期中筆記包',
    classNotes: [
      { week: '第1週', title: '導論', articleIds: ['civil:184'], delta: { ops: [{ insert: '筆記一\n' }] } },
      { week: '第2週', title: '要件', articleIds: ['civil:184'], delta: { ops: [{ insert: '筆記二\n' }] } },
    ],
    articleNotes: [],
    getArticle: (id) => (id === 'civil:184' ? art184 : null),
    laws,
    includeLinkedArticles: true,
    includeDate: false,
  });
  assert.match(md, /^# 期中筆記包/m);
  assert.match(md, /課堂筆記 2 則/);
  assert.match(md, /筆記一/);
  assert.match(md, /筆記二/);
  // Article 184 should appear only once even though both notes link to it
  const matches = md.match(/### 民法 第 184 條/g) || [];
  assert.equal(matches.length, 1);
});

const parseOne = (q) => Q.parseQuizImport(JSON.stringify([q]));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'lawhow-quiz-'));

test('Google Forms export: several sets, option text answers, multi flag', () => {
  const res = Q.parseQuizImport(JSON.stringify({ quizzes: [
    { title: '第一章', questions: [
      { question: '單', multi: false, options: ['A 公寓', '乙'], answer: ['A 公寓'] },
      { question: '複', multi: true, options: ['甲', '乙', '丙'], answer: ['丙', '甲'] },
      { question: '複選但只有一個答案', multi: true, options: ['甲', '乙', '丙'], answer: ['乙'] }] },
    { title: '第二章', questions: [{ question: '壞題', multi: false, options: ['甲', '乙'], answer: ['沒有這個'] }, { question: '好題', options: ['甲', '乙'], answer: ['乙'] }] },
  ] }));
  assert.deepEqual(res.sets.map((z) => [z.title, z.questions.map((q) => [q.type, q.answer])]), [
    ['第一章', [['single', 0], ['multiple', [0, 2]], ['multiple', [1]]]],
    ['第二章', [['single', 1]]],
  ]);
  assert.equal(res.sets[0].questions[0].options[0], 'A 公寓');
  assert.deepEqual(res.warnings, ['第二章：第 1 題的答案無法辨識，已略過']);
});

test('unreadable answers are skipped, never guessed', () => {
  for (const q of [
    { type: 'single', question: 'x', options: ['甲', '乙'], answer: '看不懂' },
    { type: 'multiple', question: 'x', options: ['甲', '乙', '丙'], answer: ['A', 'Z'] },
    { type: 'tf', question: 'x', answer: '也許' },
  ]) assert.equal(parseOne(q).ok, false);
});

test('refs need a named law, except when continuing a list', () => {
  assert.deepEqual(Q.extractInlineRefs('刑事訴訟法第88條與 §184、第271條'), []);
  assert.deepEqual(Q.extractInlineRefs('依《刑法》第 271 條'), ['criminal:271']);
  assert.deepEqual(Q.extractInlineRefs('民法第184條第1項、第185條，消保法第22條'), ['civil:184', 'civil:185']);
  assert.deepEqual(Q.extractInlineRefs('§184', 'civil'), ['civil:184']);
});

test('option order: shuffled unless position matters, and letters follow it', () => {
  const q = { type: 'single', options: ['一', '二', '三', '四'], answer: 0, explanation: 'A公寓與 B 銀行' };
  const order = Q.optionOrder(q, () => 0);
  assert.deepEqual(order, [1, 2, 3, 0]);
  assert.equal(Q.formatAnswerText(q, order), 'D. 一');
  assert.equal(Q.formatAnswerText({ ...q, type: 'multiple', answer: [0, 1] }, order), 'A、D');
  assert.deepEqual(Q.optionOrder({ ...q, explanation: '選項 A 正確' }, () => 0), [0, 1, 2, 3]);
  assert.deepEqual(Q.optionOrder({ ...q, options: ['一', '二', '以上皆是'] }, () => 0), [0, 1, 2]);
});

test('store: older { quizzes } files are converted with results, after a backup', () => {
  for (const wrap of [(x) => x, (x) => [x]]) { // v1 plain index, v2 arrays
    const dir = tmp();
    const key = wrap(0) === 0 ? 'answer' : 'answers';
    const old = { schemaVersion: key === 'answer' ? 1 : 2, quizzes: [
      { id: 'q1', title: '甲', createdAt: '2026-12-01', questions: [
        { question: '一', options: ['a', 'b', 'c'], [key]: wrap(1), refs: ['civil:184'] },
        { question: '二', options: ['正確', '錯誤'], [key]: wrap(1) }],
      attempts: [{ id: 'a1', at: '2026-12-02', answers: { 0: wrap(1), 1: wrap(0) } }, { id: 'a2', at: '2026-12-03', answers: { 1: wrap(1) } }] },
      { id: 'q2', title: '乙', questions: [], attempts: [] }] };
    fs.writeFileSync(path.join(dir, 'quizzes.json'), JSON.stringify(old));
    const s = new QuizStore(dir);
    assert.deepEqual(s.listSets().map((z) => z.title), ['甲', '乙']);
    const [one, two] = s.getSet('q1').questions;
    assert.deepEqual([one.type, one.answer, one.refs, one.stats.lastResult], ['single', 1, ['civil:184'], true]);
    assert.deepEqual([two.type, two.answer, two.stats.attempts, two.stats.correct, two.stats.lastResult], ['tf', false, 2, 1, true]);
    assert.deepEqual(s.doc.attempts.map((a) => [a.score, a.total]), [[1, 2], [1, 1]]);
    const backup = fs.readdirSync(dir).find((f) => f.includes('before-upgrade'));
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, backup))), old);
    assert.equal(new QuizStore(dir).listSets().length, 2);
    fs.rmSync(dir, { recursive: true });
  }
});

test('store: an unknown file is set aside, not overwritten', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'quizzes.json'), '{"future":[1,2,3]}');
  const s = new QuizStore(dir);
  assert.match(s.notice, /unrecognized/);
  s.createSet({ title: 'x' });
  s.createSet({ title: 'y' });
  const aside = fs.readdirSync(dir).find((f) => f.includes('unrecognized'));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, aside))), { future: [1, 2, 3] });
  fs.rmSync(dir, { recursive: true });
});

test('store: importing the same sets twice adds them once, in file order', () => {
  const dir = tmp();
  const s = new QuizStore(dir);
  const list = ['一', '二'].map((title) => ({ title, questions: [{ type: 'single', question: 'x', options: ['a', 'b'], answer: 0 }] }));
  assert.equal(s.importSets(list).added.length, 2);
  assert.equal(s.importSets(list).duplicates, 2);
  assert.deepEqual(s.listSets().map((z) => z.title), ['一', '二']);
  fs.rmSync(dir, { recursive: true });
});

test('an option that merely starts with a letter keeps its text', () => {
  const options = ['A、B 均為共同正犯', '僅 A 成立犯罪', '均不成立'];
  const q = parseOne({ question: 'x', multi: false, options, answer: [options[0]] }).questions[0];
  assert.deepEqual([q.options, q.answer], [options, 0]);
});
