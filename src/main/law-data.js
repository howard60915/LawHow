'use strict';
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

let cache = null;
const byId = new Map();

function load() {
  if (cache) return cache;
  const dir = path.join(app.getAppPath(), 'data');
  cache = {};
  for (const id of ['civil', 'criminal']) {
    const doc = JSON.parse(fs.readFileSync(path.join(dir, `${id}.json`), 'utf8'));
    cache[id] = doc;
    for (const a of doc.articles) byId.set(a.id, a);
  }
  // built-in short titles (data/titles.json), optional
  try {
    cache.titles = JSON.parse(fs.readFileSync(path.join(dir, 'titles.json'), 'utf8'));
  } catch (_) {
    cache.titles = {};
  }
  return cache;
}

function getAll() {
  return load();
}

function getArticle(id) {
  load();
  return byId.get(id) || null;
}

function hasArticle(id) {
  return !!getArticle(id);
}

module.exports = { getAll, getArticle, hasArticle };
