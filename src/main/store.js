// Persistence for notes.json and ui-state.json in app.getPath('userData').
// Atomic writes: copy to .bak, write .tmp with fsync, rename over the final file.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { app } = require('electron');

const SCHEMA = 2;
const ARTICLE_FIELDS = ['title', 'titleCleared', 'starred', 'related', 'delta', 'html'];
const CLASS_FIELDS = ['title', 'week', 'articleIds', 'delta', 'html'];

function now() {
  return new Date().toISOString();
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return fallback();
    // corrupt file: keep it aside, try backup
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

function emptyNotes() {
  return { schemaVersion: SCHEMA, updatedAt: now(), articles: {}, classNotes: [] };
}

function emptyUi() {
  return {
    theme: 'system',
    currentLaw: 'civil',
    selectedArticleId: null,
    currentClassNoteId: null,
    paneWidths: { dir: 270, notes: 420 },
    notesSplit: 0.535,
    expanded: [],
  };
}

function migrate(doc) {
  if (!doc.schemaVersion || doc.schemaVersion < 2) {
    return { ...emptyNotes(), ...doc, schemaVersion: SCHEMA, articles: doc.articles || {}, classNotes: doc.classNotes || [] };
  }
  return doc;
}

class Store {
  constructor(dir) {
    this.dir = dir || app.getPath('userData');
    fs.mkdirSync(this.dir, { recursive: true });
    this.notesFile = path.join(this.dir, 'notes.json');
    this.uiFile = path.join(this.dir, 'ui-state.json');
    this.notes = migrate(readJson(this.notesFile, emptyNotes));
    this.ui = { ...emptyUi(), ...readJson(this.uiFile, emptyUi) };
  }

  saveNotes() {
    this.notes.updatedAt = now();
    writeJson(this.notesFile, this.notes);
  }
  saveUi() {
    writeJson(this.uiFile, this.ui);
  }

  // ---- snapshot for renderer bootstrap ----
  snapshot() {
    return { notes: this.notes, ui: this.ui };
  }

  // ---- article notes ----
  getArticle(id) {
    return this.notes.articles[id] || null;
  }
  ensureArticle(id) {
    if (!this.notes.articles[id]) {
      this.notes.articles[id] = { title: '', starred: false, related: [], delta: null, html: '', updatedAt: now() };
    }
    return this.notes.articles[id];
  }
  updateArticle(id, patch) {
    const a = this.ensureArticle(id);
    for (const k of ARTICLE_FIELDS) if (k in patch) a[k] = patch[k];
    a.updatedAt = now();
    // drop empty records so the "has note" markers stay accurate
    if (!a.title && !a.titleCleared && !a.starred && (!a.related || !a.related.length) && !hasContent(a.delta)) delete this.notes.articles[id];
    this.saveNotes();
    return this.notes.articles[id] || null;
  }
  toggleStar(id) {
    const a = this.ensureArticle(id);
    return this.updateArticle(id, { starred: !a.starred });
  }
  addRelated(id, relId) {
    const a = this.ensureArticle(id);
    if (!a.related.includes(relId)) a.related.push(relId);
    return this.updateArticle(id, { related: a.related });
  }
  removeRelated(id, relId) {
    const a = this.ensureArticle(id);
    return this.updateArticle(id, { related: a.related.filter((x) => x !== relId) });
  }

  // ---- class notes ----
  listClassNotes() {
    return [...this.notes.classNotes].sort((x, y) => (y.updatedAt > x.updatedAt ? 1 : -1));
  }
  getClassNote(id) {
    return this.notes.classNotes.find((n) => n.id === id) || null;
  }
  createClassNote(init = {}) {
    const n = {
      id: 'n_' + crypto.randomUUID(),
      title: init.title || '',
      week: init.week || '',
      articleIds: Array.isArray(init.articleIds) ? [...init.articleIds] : [],
      delta: init.delta || null,
      html: init.html || '',
      createdAt: now(),
      updatedAt: now(),
    };
    this.notes.classNotes.push(n);
    this.saveNotes();
    return n;
  }
  updateClassNote(id, patch) {
    const n = this.getClassNote(id);
    if (!n) return null;
    for (const k of CLASS_FIELDS) if (k in patch) n[k] = patch[k];
    n.updatedAt = now();
    this.saveNotes();
    return n;
  }
  deleteClassNote(id) {
    const before = this.notes.classNotes.length;
    this.notes.classNotes = this.notes.classNotes.filter((n) => n.id !== id);
    const deleted = this.notes.classNotes.length !== before;
    if (deleted) this.saveNotes();
    return deleted;
  }
  linkClassNote(id, articleId) {
    const n = this.getClassNote(id);
    if (!n) return null;
    if (!n.articleIds.includes(articleId)) n.articleIds.push(articleId);
    return this.updateClassNote(id, { articleIds: n.articleIds });
  }
  unlinkClassNote(id, articleId) {
    const n = this.getClassNote(id);
    if (!n) return null;
    return this.updateClassNote(id, { articleIds: n.articleIds.filter((x) => x !== articleId) });
  }

  // ---- ui ----
  setUi(patch) {
    Object.assign(this.ui, patch || {});
    this.saveUi();
    return this.ui;
  }
}

function hasContent(delta) {
  if (!delta || !Array.isArray(delta.ops)) return false;
  return delta.ops.some((op) => (typeof op.insert === 'string' ? op.insert.trim().length > 0 : !!op.insert));
}

module.exports = { Store, hasContent };
