// Persistence for quizzes.json in app.getPath('userData').
// Kept completely separate from notes.json so quiz edits never risk note data.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { app } = require('electron');

const SCHEMA = 3; // 1 and 2 were { quizzes: [...] }, converted by fromQuizzes
const SET_FIELDS = ['title', 'sourceLabel', 'sourceNoteIds', 'articleIds'];
const QUESTION_FIELDS = ['type', 'question', 'options', 'answer', 'explanation', 'difficulty', 'refs', 'starred'];

function now() {
  return new Date().toISOString();
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return fallback();
    try {
      fs.renameSync(file, `${file}.corrupt-${Date.now()}`);
    } catch (_) {}
    try {
      return JSON.parse(fs.readFileSync(file + '.bak', 'utf8'));
    } catch (_) {
      return fallback();
    }
  }
}

function writeJson(file, doc) {
  const tmp = file + '.tmp';
  if (fs.existsSync(file)) fs.copyFileSync(file, file + '.bak');
  const fd = fs.openSync(tmp, 'w');
  try {
    fs.writeSync(fd, JSON.stringify(doc, null, 2));
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, file);
}

function emptyDoc() {
  return { schemaVersion: SCHEMA, updatedAt: now(), sets: [], attempts: [] };
}

function makeQuestion(raw) {
  return {
    id: raw.id || 'qi_' + crypto.randomUUID(),
    type: raw.type || 'single',
    question: String(raw.question || '').trim(),
    options: Array.isArray(raw.options) ? [...raw.options] : [],
    answer: Array.isArray(raw.answer) ? [...raw.answer] : raw.answer,
    explanation: String(raw.explanation || '').trim(),
    difficulty: raw.difficulty || 'medium',
    refs: Array.isArray(raw.refs) ? [...raw.refs] : [],
    starred: !!raw.starred,
    stats: raw.stats && typeof raw.stats === 'object'
      ? {
          attempts: Number(raw.stats.attempts) || 0,
          correct: Number(raw.stats.correct) || 0,
          lastResult: raw.stats.lastResult == null ? null : raw.stats.lastResult,
          lastAt: raw.stats.lastAt || null,
        }
      : { attempts: 0, correct: 0, lastResult: null, lastAt: null },
  };
}

const isObj = (x) => !!x && typeof x === 'object';

// One question of the older { quizzes } format, with stats rebuilt from its attempts.
// v1 kept one option index per answer, v2 arrays of indexes.
function fromOldQuestion(q, i, attempts) {
  const right = [q.answers != null ? q.answers : q.answer].flat();
  const multiple = !!q.multi || right.length > 1;
  const tf = !multiple && q.options.length === 2 && q.options[0] === '正確' && q.options[1] === '錯誤';
  const tries = attempts.filter((a) => i in a.answers).map((a) => ({ ok: String([a.answers[i]].flat()) === String(right), at: a.at || null }));
  const last = tries[tries.length - 1];
  return makeQuestion({
    ...q,
    type: multiple ? 'multiple' : tf ? 'tf' : 'single',
    options: tf ? [] : q.options,
    answer: multiple ? right : tf ? right[0] === 0 : right[0],
    stats: { attempts: tries.length, correct: tries.filter((t) => t.ok).length, lastResult: last ? last.ok : null, lastAt: last ? last.at : null },
  });
}

function fromQuizzes(old) {
  const base = Date.now();
  const sets = [];
  const attempts = [];
  old.quizzes.forEach((z, n) => {
    const tries = z.attempts || [];
    const questions = z.questions.map((q, i) => fromOldQuestion(q, i, tries));
    // sets are listed by updatedAt, newest first: keep the old list order
    const at = new Date(base - n).toISOString();
    sets.push({ id: z.id, title: z.title, sourceLabel: 'NotebookLM', sourceNoteIds: [], articleIds: [], questions, createdAt: z.createdAt || at, updatedAt: at });
    for (const a of tries) {
      const done = Object.keys(a.answers);
      const score = done.filter((i) => String([a.answers[i]].flat()) === String([questions[i].type === 'tf' ? Number(!questions[i].answer) : questions[i].answer].flat())).length;
      attempts.push({ id: a.id, setId: z.id, mode: 'all', score, total: done.length, gradableTotal: done.length, completedAt: a.at || at });
    }
  });
  return { schemaVersion: SCHEMA, updatedAt: now(), sets, attempts };
}

class QuizStore {
  constructor(dir) {
    this.dir = dir || app.getPath('userData');
    fs.mkdirSync(this.dir, { recursive: true });
    this.file = path.join(this.dir, 'quizzes.json');
    this.notice = '';
    this.doc = this.load(readJson(this.file, emptyDoc));
  }

  // Nothing readable is ever dropped: older files are converted after a backup, unknown ones are set aside.
  load(raw) {
    if (isObj(raw) && Array.isArray(raw.sets)) {
      return { schemaVersion: SCHEMA, updatedAt: raw.updatedAt || now(), sets: raw.sets, attempts: Array.isArray(raw.attempts) ? raw.attempts : [] };
    }
    if (isObj(raw) && Array.isArray(raw.quizzes)) {
      const doc = fromQuizzes(raw);
      this.setAside(raw, 'before-upgrade');
      writeJson(this.file, doc);
      return doc;
    }
    this.notice = `看不懂現有的題庫檔，已另存為 ${path.basename(this.setAside(raw, 'unrecognized'))}，目前從空的題庫開始。`;
    return emptyDoc();
  }

  setAside(raw, tag) {
    const file = path.join(this.dir, `quizzes.${tag}-${Date.now()}.json`);
    writeJson(file, raw);
    return file;
  }

  save() {
    this.doc.updatedAt = now();
    writeJson(this.file, this.doc);
  }

  snapshot() {
    return this.doc;
  }

  listSets() {
    return [...this.doc.sets].sort((a, b) => (b.updatedAt > a.updatedAt ? 1 : -1));
  }

  getSet(id) {
    return this.doc.sets.find((s) => s.id === id) || null;
  }

  // Same title and same questions: this set was imported before.
  hasSet(title, questions) {
    const key = (qs) => JSON.stringify(qs.map((q) => [q.question, q.options]));
    return this.doc.sets.some((s) => s.title === title && key(s.questions) === key(questions));
  }

  // Import several sets at once, skipping ones already present. The first set ends up on top of the list.
  importSets(list = [], common = {}) {
    const fresh = list.filter((z) => !this.hasSet(z.title, z.questions));
    const base = Date.now();
    const added = fresh.map((z, i) => ({ ...this.makeSet({ ...common, ...z }), updatedAt: new Date(base - i).toISOString() }));
    this.doc.sets.push(...added);
    if (added.length) this.save();
    return { added, duplicates: list.length - added.length };
  }

  createSet(init = {}) {
    const set = this.makeSet(init);
    this.doc.sets.push(set);
    this.save();
    return set;
  }

  makeSet(init = {}) {
    return {
      id: 'q_' + crypto.randomUUID(),
      title: String(init.title || '未命名題組').trim() || '未命名題組',
      sourceLabel: String(init.sourceLabel || 'NotebookLM').trim(),
      sourceNoteIds: Array.isArray(init.sourceNoteIds) ? [...new Set(init.sourceNoteIds)] : [],
      articleIds: Array.isArray(init.articleIds) ? [...new Set(init.articleIds)] : [],
      questions: Array.isArray(init.questions) ? init.questions.map(makeQuestion) : [],
      createdAt: now(),
      updatedAt: now(),
    };
  }

  updateSet(id, patch = {}) {
    const s = this.getSet(id);
    if (!s) return null;
    for (const k of SET_FIELDS) {
      if (k in patch) {
        if (k === 'sourceNoteIds' || k === 'articleIds') {
          s[k] = Array.isArray(patch[k]) ? [...new Set(patch[k])] : [];
        } else {
          s[k] = String(patch[k] || '').trim();
        }
      }
    }
    if (!s.title) s.title = '未命名題組';
    s.updatedAt = now();
    this.save();
    return s;
  }

  deleteSet(id) {
    const before = this.doc.sets.length;
    this.doc.sets = this.doc.sets.filter((s) => s.id !== id);
    const deleted = this.doc.sets.length !== before;
    if (deleted) {
      this.doc.attempts = this.doc.attempts.filter((a) => a.setId !== id);
      this.save();
    }
    return deleted;
  }

  addQuestions(setId, items = []) {
    const s = this.getSet(setId);
    if (!s) return null;
    const added = items.map(makeQuestion);
    s.questions.push(...added);
    s.updatedAt = now();
    this.save();
    return s;
  }

  updateQuestion(setId, qId, patch = {}) {
    const s = this.getSet(setId);
    if (!s) return null;
    const q = s.questions.find((x) => x.id === qId);
    if (!q) return null;
    for (const k of QUESTION_FIELDS) {
      if (k in patch) {
        q[k] = Array.isArray(patch[k]) ? [...patch[k]] : patch[k];
      }
    }
    s.updatedAt = now();
    this.save();
    return s;
  }

  deleteQuestion(setId, qId) {
    const s = this.getSet(setId);
    if (!s) return null;
    const before = s.questions.length;
    s.questions = s.questions.filter((x) => x.id !== qId);
    if (s.questions.length !== before) {
      s.updatedAt = now();
      this.save();
    }
    return s;
  }

  toggleQuestionStar(setId, qId) {
    const s = this.getSet(setId);
    if (!s) return null;
    const q = s.questions.find((x) => x.id === qId);
    if (!q) return null;
    q.starred = !q.starred;
    s.updatedAt = now();
    this.save();
    return s;
  }

  recordAnswer(setId, qId, isCorrect) {
    const s = this.getSet(setId);
    if (!s) return null;
    const q = s.questions.find((x) => x.id === qId);
    if (!q) return null;
    if (!q.stats) q.stats = { attempts: 0, correct: 0, lastResult: null, lastAt: null };
    q.stats.attempts += 1;
    if (isCorrect) q.stats.correct += 1;
    q.stats.lastResult = !!isCorrect;
    q.stats.lastAt = now();
    s.updatedAt = now();
    this.save();
    return s;
  }

  recordAttempt(init = {}) {
    const rec = {
      id: 'qa_' + crypto.randomUUID(),
      setId: init.setId || 'all',
      mode: init.mode || 'all',
      score: Number(init.score) || 0,
      total: Number(init.total) || 0,
      gradableTotal: Number(init.gradableTotal) || 0,
      completedAt: now(),
    };
    this.doc.attempts.push(rec);
    if (this.doc.attempts.length > 200) this.doc.attempts = this.doc.attempts.slice(-200);
    this.save();
    return rec;
  }
}

module.exports = { QuizStore };
