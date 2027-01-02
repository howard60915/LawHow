// Global app state + tiny pub/sub. Everything hangs off window.LH.
(function () {
  'use strict';
  const listeners = new Map();
  const LH = {
    api: window.lawhow,
    U: window.LawUtils,
    state: {
      laws: {},
      articleById: new Map(),
      sectionById: new Map(), // id → { node, parentId, lawId }
      orderByLaw: { civil: [], criminal: [] },
      currentLaw: 'civil',
      dirMode: 'tree', // 'tree' | 'starred' | 'notes'
      selectedArticleId: null,
      notes: { articles: {}, classNotes: [] },
      currentClassNoteId: null,
      expanded: new Set(),
      ui: {},
    },
    on(evt, fn) {
      if (!listeners.has(evt)) listeners.set(evt, []);
      listeners.get(evt).push(fn);
    },
    emit(evt, payload) {
      (listeners.get(evt) || []).forEach((fn) => fn(payload));
    },
    getArticle(id) {
      return this.state.articleById.get(id) || null;
    },
    articleNote(id) {
      return this.state.notes.articles[id] || null;
    },
    hasNote(id) {
      const n = this.articleNote(id);
      return !!(n && this.hasContent(n.delta));
    },
    isStarred(id) {
      const n = this.articleNote(id);
      return !!(n && n.starred);
    },
    builtinTitle(id) {
      return (this.state.builtinTitles && this.state.builtinTitles[id]) || '';
    },
    // Effective title: user override > explicit clear > built-in.
    articleTitle(id) {
      const n = this.articleNote(id);
      if (n && n.title) return n.title;
      if (n && n.titleCleared) return '';
      return this.builtinTitle(id);
    },
    titleIsCustom(id) {
      const n = this.articleNote(id);
      return !!(n && (n.title || n.titleCleared));
    },
    classNotesFor(id) {
      return this.state.notes.classNotes.filter((n) => n.articleIds.includes(id));
    },
    currentClassNote() {
      return this.state.notes.classNotes.find((n) => n.id === this.state.currentClassNoteId) || null;
    },
    hasContent(delta) {
      if (!delta || !Array.isArray(delta.ops)) return false;
      return delta.ops.some((op) => (typeof op.insert === 'string' ? op.insert.trim().length > 0 : !!op.insert));
    },
    // Build lookup indexes from law JSON.
    index(laws) {
      const s = this.state;
      s.builtinTitles = laws.titles || {};
      s.laws = { civil: laws.civil, criminal: laws.criminal };
      for (const lawId of Object.keys(s.laws)) {
        const doc = s.laws[lawId];
        for (const a of doc.articles) s.articleById.set(a.id, a);
        s.orderByLaw[lawId] = doc.articles.map((a) => a.id);
        const walk = (nodes, parentId) => {
          for (const n of nodes) {
            if (n.kind === 'section') {
              s.sectionById.set(n.id, { node: n, parentId, lawId });
              walk(n.children, n.id);
            }
          }
        };
        walk(doc.tree, null);
      }
    },
    // Ancestor section ids of an article (outermost first).
    ancestors(articleId) {
      const a = this.getArticle(articleId);
      const out = [];
      let sid = a && a.sectionId;
      while (sid) {
        const e = this.state.sectionById.get(sid);
        if (!e) break;
        out.unshift(sid);
        sid = e.parentId;
      }
      return out;
    },
    fmtTime(d) {
      const t = d ? new Date(d) : new Date();
      return t.toTimeString().slice(0, 5);
    },
    el(tag, attrs, ...children) {
      const e = document.createElement(tag);
      for (const [k, v] of Object.entries(attrs || {})) {
        if (k === 'class') e.className = v;
        else if (k === 'dataset') Object.assign(e.dataset, v);
        else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
        else if (k === 'html') e.innerHTML = v;
        else if (v != null && v !== false) e.setAttribute(k, v === true ? '' : v); // false = attribute absent (disabled, …)
      }
      for (const c of children) if (c != null) e.append(c);
      return e;
    },
  };
  window.LH = LH;
})();
