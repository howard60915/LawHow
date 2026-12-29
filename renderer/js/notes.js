// Right pane: article note (top) and class note (bottom), both Quill editors with autosave.
(function () {
  'use strict';
  const LH = window.LH;
  const U = LH.U;
  const DEBOUNCE = 600;
  let aq, cq; // quill instances
  let aTimer = null, cTimer = null, metaTimer = null;
  let aDirty = false, cDirty = false;
  let loadedArticleId = null;
  let lastFocused = 'cnote';

  const status = (id, text) => (document.getElementById(id).textContent = text);

  // ---------- article note ----------
  function loadArticle(id) {
    saveArticleNow();
    loadedArticleId = id;
    const note = LH.articleNote(id);
    aq.setContents(note && note.delta ? note.delta : { ops: [] }, 'silent');
    aq.history.clear();
    document.getElementById('anote-num').textContent = id ? U.refLabel(id, null) : '';
    status('anote-status', note && note.delta ? '已儲存' : '');
    aq.enable(!!id);
    renderArticleChips();
  }

  // Chips for articles cited inside the article note (excluding the note's own article).
  function renderArticleChips() {
    const host = document.getElementById('anote-chips');
    host.innerHTML = '';
    if (!loadedArticleId) return;
    const ctxLaw = U.splitId(loadedArticleId).law;
    for (const id of LH.editor.refIds({ ops: aq.getContents().ops })) {
      if (id === loadedArticleId) continue;
      const a = LH.getArticle(id);
      if (!a) continue;
      const c = LH.el('span', { class: 'chip' + (a.law !== ctxLaw ? ' cross' : ''), title: a.path.join(' › '), onclick: () => LH.app.selectArticle(id, { from: 'anote-chip' }) },
        LH.el('b', {}, U.refLabel(id, ctxLaw)),
        LH.el('span', {}, LH.articleTitle(id) || (a.deleted ? '（刪除）' : '')));
      host.append(c);
    }
  }

  function scheduleArticleSave() {
    aDirty = true;
    status('anote-status', '儲存中…');
    renderArticleChips();
    clearTimeout(aTimer);
    aTimer = setTimeout(saveArticleNow, DEBOUNCE);
  }

  async function saveArticleNow() {
    clearTimeout(aTimer);
    if (!aDirty || !loadedArticleId) return;
    aDirty = false;
    const id = loadedArticleId;
    const delta = { ops: aq.getContents().ops };
    const html = aq.getSemanticHTML();
    const rec = await LH.api.article.update(id, { delta: LH.hasContent(delta) ? delta : null, html: LH.hasContent(delta) ? html : '' });
    if (rec) LH.state.notes.articles[id] = rec;
    else delete LH.state.notes.articles[id];
    if (id === loadedArticleId) status('anote-status', '已儲存 ' + LH.fmtTime());
    LH.tree.refreshRow(id);
    LH.emit('notes:changed');
  }

  // ---------- class note ----------
  function refreshClassList() {
    const sel = document.getElementById('cnote-select');
    sel.innerHTML = '';
    const list = [...LH.state.notes.classNotes].sort((x, y) => (y.updatedAt > x.updatedAt ? 1 : -1));
    for (const n of list) {
      sel.append(LH.el('option', { value: n.id }, [n.week, n.title || '未命名筆記'].filter(Boolean).join(' · ')));
    }
    sel.value = LH.state.currentClassNoteId || '';
  }

  function renderChips() {
    const host = document.getElementById('cnote-chips');
    host.innerHTML = '';
    const n = LH.currentClassNote();
    if (!n) return;
    for (const id of n.articleIds) {
      const a = LH.getArticle(id);
      if (!a) continue;
      const c = LH.el('span', { class: 'chip', title: a.path.join(' › '), onclick: () => LH.app.selectArticle(id, { from: 'chip' }) },
        LH.el('b', {}, U.refLabel(id, null)),
        LH.el('span', {}, LH.articleTitle(id)));
      c.append(LH.el('span', { class: 'x', title: '移除關聯', onclick: async (e) => {
        e.stopPropagation();
        const rec = await LH.api.classNote.unlink(n.id, id);
        if (rec) replaceClassNote(rec);
        renderChips();
        LH.article.refresh();
      } }, '×'));
      host.append(c);
    }
  }

  function replaceClassNote(rec) {
    const i = LH.state.notes.classNotes.findIndex((x) => x.id === rec.id);
    if (i >= 0) LH.state.notes.classNotes[i] = rec;
    else LH.state.notes.classNotes.push(rec);
  }

  async function setClassNote(id) {
    await saveClassNow();
    const n = LH.state.notes.classNotes.find((x) => x.id === id) || null;
    LH.state.currentClassNoteId = n ? n.id : null;
    document.getElementById('cnote-week').value = n ? n.week : '';
    document.getElementById('cnote-title').value = n ? n.title : '';
    cq.setContents(n && n.delta ? n.delta : { ops: [] }, 'silent');
    cq.history.clear();
    cq.enable(!!n);
    status('cnote-status', n ? '已儲存' : '');
    refreshClassList();
    renderChips();
    LH.article.refresh();
    LH.emit('notes:changed');
    LH.api.ui.set({ currentClassNoteId: LH.state.currentClassNoteId });
  }

  function scheduleClassSave() {
    cDirty = true;
    status('cnote-status', '儲存中…');
    clearTimeout(cTimer);
    cTimer = setTimeout(saveClassNow, DEBOUNCE);
  }

  async function saveClassNow() {
    clearTimeout(cTimer);
    clearTimeout(metaTimer);
    const id = LH.state.currentClassNoteId;
    if (!cDirty || !id) return;
    cDirty = false;
    const patch = {
      delta: { ops: cq.getContents().ops },
      html: cq.getSemanticHTML(),
      week: document.getElementById('cnote-week').value.trim(),
      title: document.getElementById('cnote-title').value.trim(),
    };
    const rec = await LH.api.classNote.update(id, patch);
    if (rec) {
      replaceClassNote(rec);
      if (id === LH.state.currentClassNoteId) status('cnote-status', '已儲存 ' + LH.fmtTime());
      refreshClassList();
      LH.article.refresh();
      LH.emit('notes:changed');
    }
  }

  async function newClassNote() {
    await saveClassNow();
    const sel = LH.state.selectedArticleId;
    const rec = await LH.api.classNote.create({ articleIds: sel ? [sel] : [] });
    LH.state.notes.classNotes.push(rec);
    await setClassNote(rec.id);
    document.getElementById('cnote-title').focus();
  }

  async function linkCurrent() {
    const n = LH.currentClassNote();
    const id = LH.state.selectedArticleId;
    if (!n || !id) return;
    const rec = await LH.api.classNote.link(n.id, id);
    if (rec) replaceClassNote(rec);
    renderChips();
    LH.article.refresh();
  }

  async function deleteCurrent() {
    const n = LH.currentClassNote();
    if (!n) return;
    await saveClassNow();
    const { deleted } = await LH.api.classNote.delete(n.id);
    if (!deleted) return;
    LH.state.notes.classNotes = LH.state.notes.classNotes.filter((x) => x.id !== n.id);
    cDirty = false;
    const next = [...LH.state.notes.classNotes].sort((x, y) => (y.updatedAt > x.updatedAt ? 1 : -1))[0];
    if (next) await setClassNote(next.id);
    else await newClassNote();
    LH.tree.refreshAll();
  }

  async function exportCurrent(fmt) {
    const n = LH.currentClassNote();
    if (!n) return;
    await saveClassNow();
    const r = await LH.api.classNote.export(n.id, fmt);
    if (r && r.saved) status('cnote-status', '已匯出');
  }

  function cite(id) {
    if (!id) return;
    const q = lastFocused === 'anote' ? aq : cq;
    if (!q.isEnabled()) return;
    LH.editor.insertRef(q, id, U.refLabel(id, null));
    q.focus();
  }

  async function saveNow() {
    await Promise.all([saveArticleNow(), saveClassNow()]);
  }

  function init() {
    aq = LH.editor.create(document.getElementById('anote-editor'), document.getElementById('anote-toolbar'), {
      placeholder: '這一條的重點、老師的說明…',
      onChange: scheduleArticleSave,
      onCite: () => cite(LH.state.selectedArticleId),
      onFocus: () => (lastFocused = 'anote'),
    });
    cq = LH.editor.create(document.getElementById('cnote-editor'), document.getElementById('cnote-toolbar'), {
      placeholder: '這堂課的脈絡、老師怎麼串起這幾條…',
      onChange: scheduleClassSave,
      onCite: () => cite(LH.state.selectedArticleId),
      onFocus: () => (lastFocused = 'cnote'),
    });
    document.getElementById('anote-toolbar').addEventListener('mousedown', () => (lastFocused = 'anote'));
    document.getElementById('cnote-toolbar').addEventListener('mousedown', () => (lastFocused = 'cnote'));

    const week = document.getElementById('cnote-week');
    const title = document.getElementById('cnote-title');
    for (const inp of [week, title]) {
      inp.addEventListener('input', () => {
        cDirty = true;
        status('cnote-status', '儲存中…');
        clearTimeout(metaTimer);
        metaTimer = setTimeout(saveClassNow, DEBOUNCE);
      });
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          if (inp === week) title.focus();
          else cq.focus();
        }
      });
      inp.addEventListener('focus', () => (lastFocused = 'cnote'));
    }
    document.getElementById('cnote-select').addEventListener('change', (e) => setClassNote(e.target.value));
    document.getElementById('cnote-new').addEventListener('click', newClassNote);
    document.getElementById('rail-new').addEventListener('click', newClassNote);

    const menuBtn = document.getElementById('cnote-menu-btn');
    const menu = document.getElementById('cnote-menu');
    menuBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      menu.hidden = !menu.hidden;
    });
    document.addEventListener('click', () => (menu.hidden = true));
    menu.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-act]');
      if (!b) return;
      menu.hidden = true;
      const act = b.dataset.act;
      if (act === 'link') linkCurrent();
      else if (act === 'sourceExport') LH.sourceExport.open({ preselectCurrentClass: true });
      else if (act === 'exportHtml') exportCurrent('html');
      else if (act === 'exportMd') exportCurrent('md');
      else if (act === 'delete') deleteCurrent();
    });
    document.getElementById('btn-export').addEventListener('click', () => exportCurrent('html'));

    window.addEventListener('blur', saveNow);
    window.addEventListener('beforeunload', saveNow);
    LH.api.onFlushRequest(async () => {
      await saveNow();
      LH.api.flushed();
    });
  }

  LH.notes = { init, loadArticle, setClassNote, refreshClassList, renderChips, newClassNote, linkCurrent, deleteCurrent, exportCurrent, cite, saveNow };
})();
