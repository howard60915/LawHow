// Checks the TypeSafe API key in .env with one real request against a real article.
// Run: node --env-file=.env scripts/typesafe-check.js
'use strict';
const path = require('node:path');

const key = (process.env.TYPESAFE_API_KEY || '').trim();
if (!key) {
  console.error('找不到 TYPESAFE_API_KEY。請確認 .env 已存檔，內容為：TYPESAFE_API_KEY=你的key');
  process.exit(1);
}

const civil = require(path.join(__dirname, '..', 'data', 'civil.json'));
const pick = (k) => civil.articles.find((a) => a.key === k && !a.deleted);
const articles = {};
for (const k of ['184', '191-2', '193', '345']) articles['civil:' + k] = pick(k).searchText;

const body = {
  model: process.env.TYPESAFE_DEFAULT_MODEL || 'jev-latest',
  state: { query: '騎車撞到人要賠多少', articles },
  questions: {
    where: {
      type: 'choice',
      instructions: '`articles` 中哪一條最直接規範 `query` 描述的情形？',
      criteria: Object.fromEntries(Object.keys(articles).map((id) => [id, null])),
    },
    exists: {
      type: 'noul',
      instructions: '`articles` 中是否至少有一條直接規範 `query` 描述的情形？',
    },
  },
};

(async () => {
  const chars = JSON.stringify(body.state).length + JSON.stringify(body.questions).length;
  const t0 = Date.now();
  const res = await fetch('https://api.typesafe.ai/v1/systemone', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const ms = Date.now() - t0;
  const text = await res.text();
  if (!res.ok) {
    console.error(`HTTP ${res.status}（${ms}ms）`, text.slice(0, 500));
    process.exit(1);
  }
  const out = JSON.parse(text);
  console.log(`OK（${ms}ms） model=${out.model}`);
  console.log('where :', out.answers.where.choice, 'confidence', out.answers.where.confidence);
  console.log('        ', out.answers.where.probabilities);
  console.log('exists:', out.answers.exists.noul);
  console.log('usage :', out.usage, `｜送出 ${chars} 字元 → ${(out.usage.input_tokens / chars).toFixed(2)} token/字元`);
})().catch((e) => { console.error('連線失敗：', e.message); process.exit(1); });
