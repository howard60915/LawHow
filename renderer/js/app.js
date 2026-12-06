// Bootstrap, selection sync between panes, theme, shortcuts, menu actions.
(function () {
  'use strict';
  const LH = window.LH;
  const s = LH.state;

  async function selectArticle(id, opts = {}) {
    const a = LH.getArticle(id);
    if (!a) return;
    if (s.selectedArticleId === id && opts.from !== 'init') {
      LH.tree.reveal(id);
      return;
    }
    s.selectedArticleId = id;
    if (a.law !== s.currentLaw) {
      s.currentLaw = a.law;
      LH.tree.updateHead();
    }
    LH.tree.reveal(id);
    LH.article.render(id);
    LH.notes.loadArticle(id);
    LH.api.ui.set({ selectedArticleId: id, currentLaw: s.currentLaw });
  }

  function switchLaw(lawId) {
    if (!s.laws[lawId]) return;
    s.currentLaw = lawId;
    s.dirMode = 'tree';
    LH.tree.updateHead();
    if (s.selectedArticleId && LH.getArticle(s.selectedArticleId).law === lawId) LH.tree.reveal(s.selectedArticleId);
    LH.api.ui.set({ currentLaw: lawId });
  }

  function step(delta) {
    const id = s.selectedArticleId;
    if (!id) return;
    const order = s.orderByLaw[LH.getArticle(id).law];
    const i = order.indexOf(id) + delta;
    if (i >= 0 && i < order.length) selectArticle(order[i], { from: 'nav' });
  }

  async function toggleStar() {
    const id = s.selectedArticleId;
    if (!id) return;
    const rec = await LH.api.article.toggleStar(id);
    if (rec) s.notes.articles[id] = rec;
    else delete s.notes.articles[id];
    LH.article.refresh();
    LH.tree.refreshRow(id);
  }

  // ---------- theme ----------
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  function setTheme(theme, persist = true) {
    s.ui.theme = theme;
    document.documentElement.dataset.theme = theme;
    document.querySelectorAll('#theme-btns button').forEach((b) => b.classList.toggle('active', b.dataset.themeSet === theme));
    const hints = { light: '固定使用淺色外觀。', dark: '固定使用深色外觀。', system: '依 macOS 系統外觀自動切換，目前為' + (mq.matches ? '深色' : '淺色') + '。' };
    document.getElementById('theme-hint').textContent = hints[theme] || '';
    if (persist) LH.api.ui.set({ theme });
  }
  function toggleSettings(force) {
    const pop = document.getElementById('settings-pop');
    pop.hidden = force != null ? !force : !pop.hidden;
  }

  // ---------- menu / shortcuts ----------
  function onMenu(action) {
    if (LH.diagram.isOpen()) return; // menu shortcuts must not edit notes behind the modal
    switch (action) {
      case 'newClassNote': return LH.notes.newClassNote();
      case 'save': return LH.notes.saveNow();
      case 'exportHtml': return LH.notes.exportCurrent('html');
      case 'exportMd': return LH.notes.exportCurrent('md');
      case 'openDataFolder': return LH.api.ui.openDataFolder();
      case 'search': return LH.search.focus();
      case 'notesList': return LH.notelist.toggle();
      case 'noteSwitcher': return LH.notelist.openSwitcher();
      case 'settings': return toggleSettings();
      case 'law:civil': return switchLaw('civil');
      case 'law:criminal': return switchLaw('criminal');
      case 'prevArticle': return step(-1);
      case 'nextArticle': return step(1);
      case 'toggleStar': return toggleStar();
      case 'linkToClassNote': return LH.notes.linkCurrent();
      case 'cite': return LH.notes.cite(s.selectedArticleId);
      default: return null;
    }
  }

  async function boot() {
    const [laws, snap] = await Promise.all([LH.api.law.getAll(), LH.api.store.snapshot()]);
    LH.index(laws);
    s.notes = snap.notes;
    s.ui = snap.ui || {};
    s.currentLaw = s.ui.currentLaw === 'criminal' ? 'criminal' : 'civil';
    s.expanded = new Set(Array.isArray(s.ui.expanded) ? s.ui.expanded : []);
    setTheme(s.ui.theme || 'system', false);
    mq.addEventListener('change', () => setTheme(s.ui.theme || 'system', false));

    LH.panes.init();
    LH.tree.init();
    LH.tree.renderAll();
    LH.search.init();
    LH.article.init();
    LH.notes.init();
    LH.notelist.init();

    // class note: restore or create
    let cn = s.notes.classNotes.find((n) => n.id === s.ui.currentClassNoteId);
    if (!cn) cn = [...s.notes.classNotes].sort((x, y) => (y.updatedAt > x.updatedAt ? 1 : -1))[0];
    if (cn) await LH.notes.setClassNote(cn.id);
    else {
      const rec = await LH.api.classNote.create({ title: '', week: '' });
      s.notes.classNotes.push(rec);
      await LH.notes.setClassNote(rec.id);
    }

    const first = s.ui.selectedArticleId && LH.getArticle(s.ui.selectedArticleId) ? s.ui.selectedArticleId : s.orderByLaw[s.currentLaw][0];
    await selectArticle(first, { from: 'init' });

    // settings popover
    document.getElementById('btn-theme').addEventListener('click', (e) => { e.stopPropagation(); toggleSettings(); });
    document.getElementById('rail-settings').addEventListener('click', (e) => { e.stopPropagation(); toggleSettings(); });
    document.getElementById('settings-pop').addEventListener('click', (e) => e.stopPropagation());
    document.addEventListener('click', () => toggleSettings(false));
    document.querySelectorAll('#theme-btns button').forEach((b) => b.addEventListener('click', () => setTheme(b.dataset.themeSet)));
    document.getElementById('btn-open-data').addEventListener('click', () => LH.api.ui.openDataFolder());

    LH.api.onMenuAction(onMenu);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        toggleSettings(false);
        LH.notelist.closeSwitcher();
        document.getElementById('cnote-menu').hidden = true;
        document.getElementById('dir-law-menu').hidden = true;
      }
    });
  }

  LH.app = { selectArticle, switchLaw, step, toggleStar, setTheme, toggleSettings };
  window.addEventListener('DOMContentLoaded', () => boot().catch((err) => {
    console.error(err);
    document.getElementById('article-empty').textContent = '啟動失敗：' + err.message;
  }));
})();
