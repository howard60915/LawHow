'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

test('built-in titles cover every non-deleted article', () => {
  const titles = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'titles.json'), 'utf8'));
  for (const id of ['civil', 'criminal']) {
    const doc = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', `${id}.json`), 'utf8'));
    for (const a of doc.articles) {
      if (a.deleted) continue;
      const t = titles[a.id];
      assert.ok(t && t.length >= 2 && t.length <= 14, `${a.id}: bad title ${JSON.stringify(t)}`);
      assert.ok(!/[。，；：！？,.;:!?]/.test(t), `${a.id}: punctuation in title ${t}`);
    }
  }
  assert.equal(titles['civil:184'], '一般侵權行為');
});
