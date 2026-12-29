// Persistence for quizzes.json in app.getPath('userData').
// Kept completely separate from notes.json so quiz edits never risk note data.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { app } = require('electron');

const SCHEMA = 1;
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

class QuizStore {
  constructor(dir) {
    this.dir = dir || app.getPath('userData');
    fs.mkdirSync(this.dir, { recursive: true });
    this.file = path.join(this.dir, 'quizzes.json');
    const raw = readJson(this.file, emptyDoc);
    this.doc = {
      schemaVersion: SCHEMA,
      updatedAt: raw.updatedAt || now(),
      sets: Array.isArray(raw.sets) ? raw.sets : [],
      attempts: Array.isArray(raw.attempts) ? raw.attempts : [],
    };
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

  createSet(init = {}) {
    const set = {
      id: 'q_' + crypto.randomUUID(),
      title: String(init.title || '未命名題組').trim() || '未命名題組',
      sourceLabel: String(init.sourceLabel || 'NotebookLM').trim(),
      sourceNoteIds: Array.isArray(init.sourceNoteIds) ? [...new Set(init.sourceNoteIds)] : [],
      articleIds: Array.isArray(init.articleIds) ? [...new Set(init.articleIds)] : [],
      questions: Array.isArray(init.questions) ? init.questions.map(makeQuestion) : [],
      createdAt: now(),
      updatedAt: now(),
    };
    this.doc.sets.push(set);
    this.save();
    return set;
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
