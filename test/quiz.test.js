'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Q = require('../src/shared/quiz-utils');
const exp = require('../src/main/export');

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
