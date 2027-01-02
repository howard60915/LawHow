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
    const willOpen = force != null ? !!force : pop.hidden;
    pop.hidden = !willOpen;
    if (willOpen) refreshNotebookAuthUi();
  }

  function applyNlmBadge(el, textEl, st) {
    if (!el) return;
    el.classList.remove('is-connected', 'is-pending', 'is-unconfigured');
    if (st && st.connected) {
      el.classList.add('is-connected');
      if (textEl) textEl.textContent = '已綁定';
      el.title = st.locked ? '已存有 Google 登入資料，使用 NotebookLM 時才會讀取' : `NotebookLM 已綁定 Google 帳號（${st.clientIdHint}）${st.encryptionAvailable ? ' · Keychain 加密' : ''}`;
    } else if (st && st.configured) {
      el.classList.add('is-pending');
      if (textEl) textEl.textContent = '待授權';
      el.title = '已設定 OAuth 憑證，但尚未完成 Google 授權（點擊前往設定）';
    } else {
      el.classList.add('is-unconfigured');
      if (textEl) textEl.textContent = '未綁定';
      el.title = '尚未設定 NotebookLM OAuth 憑證（點擊前往設定）';
    }
  }

  function setNlmMsg(text, kind = '') {
    const msgEl = document.getElementById('nlm-auth-msg');
    if (!msgEl) return;
    msgEl.classList.remove('is-ok', 'is-err', 'is-info');
    if (kind) msgEl.classList.add(`is-${kind}`);
    msgEl.textContent = text || '';
  }

  async function refreshNotebookAuthUi(msg = '', msgKind = '') {
    const st = await LH.api.notebook.status();
    const statusBar = document.getElementById('nlm-auth-status');
    const statusText = document.getElementById('nlm-auth-status-text');
    const pidEl = document.getElementById('nlm-project-id');
    const btnConn = document.getElementById('btn-nlm-connect');
    const btnDisc = document.getElementById('btn-nlm-disconnect');
    const btnClear = document.getElementById('btn-nlm-clear');

    // sync topbar pill and source modal badge
    applyNlmBadge(document.getElementById('nlm-status-pill'), document.getElementById('nlm-pill-text'), st);
    const srcBadge = document.getElementById('src-nb-badge');
    if (srcBadge) applyNlmBadge(srcBadge, srcBadge.querySelector('span'), st);

    if (st.projectId && !pidEl.value) pidEl.value = st.projectId;
    statusBar.classList.remove('is-connected', 'is-pending', 'is-unconfigured');
    if (st.connected) {
      statusBar.classList.add('is-connected');
      statusText.textContent = st.locked ? '已存有 Google 登入資料（Keychain 加密），使用 NotebookLM 時才會讀取' : `已綁定 Google 帳號（${st.clientIdHint}）` + (st.encryptionAvailable ? ' · Keychain 加密儲存' : ' · 本機未啟用加密');
      btnConn.textContent = '重新授權';
      btnDisc.hidden = false;
      btnClear.hidden = false;
    } else if (st.configured) {
      statusBar.classList.add('is-pending');
      statusText.textContent = `已設定 OAuth（${st.clientIdHint}），尚未登入授權`;
      btnConn.textContent = '連接 Google';
      btnDisc.hidden = true;
      btnClear.hidden = false;
    } else {
      statusBar.classList.add('is-unconfigured');
      statusText.textContent = '尚未設定 OAuth 憑證。可匯入從 Google Cloud 下載的 JSON，或手動貼上 Client ID / Secret。';
      btnConn.textContent = '連接 Google';
      btnDisc.hidden = true;
      btnClear.hidden = true;
    }
    btnConn.disabled = !st.configured;
    if (msg) setNlmMsg(msg, msgKind);
    return st;
  }

  function initNotebookAuthSettings() {
    document.getElementById('nlm-status-pill').addEventListener('click', (e) => {
      e.stopPropagation();
      toggleSettings(true);
    });
    document.getElementById('btn-nlm-import-json').addEventListener('click', async () => {
      const r = await LH.api.notebook.importSecretJson();
      if (!r || r.canceled) return;
      if (r.ok) {
        document.getElementById('nlm-client-id').value = '';
        document.getElementById('nlm-client-secret').value = '';
        document.getElementById('nlm-project-id').value = r.status.projectId || '';
        await refreshNotebookAuthUi('✓ 已匯入 OAuth JSON！接著點「連接 Google」完成瀏覽器授權。', 'info');
      } else {
        setNlmMsg(r.error || '匯入失敗', 'err');
      }
    });
    document.getElementById('btn-nlm-save').addEventListener('click', async () => {
      const cid = document.getElementById('nlm-client-id').value.trim();
      const csec = document.getElementById('nlm-client-secret').value.trim();
      const pid = document.getElementById('nlm-project-id').value.trim();
      const r = await LH.api.notebook.saveConfig({ clientId: cid, clientSecret: csec, projectId: pid });
      if (r.ok) {
        document.getElementById('nlm-client-secret').value = '';
        await refreshNotebookAuthUi('✓ 設定已加密儲存！接著點「連接 Google」。', 'info');
      } else {
        setNlmMsg(r.error || '儲存失敗', 'err');
      }
    });
    document.getElementById('btn-nlm-connect').addEventListener('click', async () => {
      setNlmMsg('已開啟瀏覽器，請選擇你的個人 Google 帳號並完成授權…', 'info');
      const r = await LH.api.notebook.connect();
      if (r.ok) {
        await refreshNotebookAuthUi('✓ 綁定成功！現在可以到「送來源」直接上傳到 NotebookLM。', 'ok');
      } else {
        setNlmMsg(r.error || '授權失敗', 'err');
      }
    });
    document.getElementById('btn-nlm-disconnect').addEventListener('click', async () => {
      const r = await LH.api.notebook.disconnect();
      if (!r.ok) return setNlmMsg(r.error, 'err');
      await refreshNotebookAuthUi('已中斷 Google 帳號連線（保留 OAuth 憑證設定）。', 'info');
    });
    document.getElementById('btn-nlm-clear').addEventListener('click', async () => {
      await LH.api.notebook.clearConfig();
      document.getElementById('nlm-client-id').value = '';
      document.getElementById('nlm-client-secret').value = '';
      document.getElementById('nlm-project-id').value = '';
      await refreshNotebookAuthUi('已清除本機儲存的 OAuth 憑證。', 'info');
    });
  }

  // ---------- menu / shortcuts ----------
  function onMenu(action) {
    if (LH.diagram.isOpen()) return; // menu shortcuts must not edit notes behind the modal
    switch (action) {
      case 'newClassNote': setView('notes'); return LH.notes.newClassNote();
      case 'save': return LH.notes.saveNow();
      case 'exportHtml': return LH.notes.exportCurrent('html');
      case 'exportMd': return LH.notes.exportCurrent('md');
      case 'sourceExport': return LH.sourceExport.open();
      case 'toggleQuizTab': return setView(s.activeView === 'quiz' ? 'notes' : 'quiz');
      case 'openDataFolder': return LH.api.ui.openDataFolder();
      case 'search': setView('notes'); return LH.search.focus();
      case 'notesList': setView('notes'); return LH.notelist.toggle();
      case 'noteSwitcher': setView('notes'); return LH.notelist.openSwitcher();
      case 'settings': return toggleSettings();
      case 'law:civil': setView('notes'); return switchLaw('civil');
      case 'law:criminal': setView('notes'); return switchLaw('criminal');
      case 'prevArticle': setView('notes'); return step(-1);
      case 'nextArticle': setView('notes'); return step(1);
      case 'toggleStar': return toggleStar();
      case 'linkToClassNote': return LH.notes.linkCurrent();
      case 'cite': return LH.notes.cite();
      default: return null;
    }
  }

  function setView(view) {
    const target = view === 'quiz' ? 'quiz' : 'notes';
    s.activeView = target;
    document.getElementById('main').hidden = target !== 'notes';
    document.getElementById('quiz-view').hidden = target !== 'quiz';
    document.querySelectorAll('#view-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.view === target));
    document.getElementById('search-box').hidden = target !== 'notes';
    document.getElementById('btn-export').hidden = target !== 'notes';
    if (target === 'quiz' && LH.quiz) LH.quiz.onShow();
  }

  async function jumpToArticle(id) {
    setView('notes');
    await selectArticle(id, { from: 'quiz' });
  }

  async function jumpToClassNote(noteId) {
    setView('notes');
    await LH.notes.setClassNote(noteId);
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
    await LH.quiz.init();
    LH.sourceExport.init();

    s.activeView = 'notes';
    document.querySelectorAll('#view-tabs button').forEach((b) => {
      b.addEventListener('click', () => setView(b.dataset.view));
    });
    document.getElementById('btn-source-export').addEventListener('click', () => LH.sourceExport.open());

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
    initNotebookAuthSettings();
    refreshNotebookAuthUi();

    LH.api.onMenuAction(onMenu);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        toggleSettings(false);
        LH.notelist.closeSwitcher();
        LH.quiz.closeModals();
        LH.sourceExport.close();
        document.getElementById('cnote-menu').hidden = true;
        document.getElementById('dir-law-menu').hidden = true;
      }
    });
  }

  LH.app = { selectArticle, switchLaw, step, toggleStar, setTheme, toggleSettings, setView, jumpToArticle, jumpToClassNote, refreshNotebookAuthUi };
  window.addEventListener('DOMContentLoaded', () => boot().catch((err) => {
    console.error(err);
    document.getElementById('article-empty').textContent = '啟動失敗：' + err.message;
  }));
})();
