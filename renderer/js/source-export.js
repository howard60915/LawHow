// Multi-note NotebookLM source export dialog: select multiple class notes and/or article notes,
// customize upload filename(s) before saving, merge into one .md or export separately, or copy to clipboard.
(function () {
  'use strict';
  const LH = window.LH;
  const U = LH.U;
  const NLM_URL = 'https://notebooklm.google.com/';
  const ONE_MB = 1000000;

  let activeTab = 'class'; // 'class' | 'article'
  let outMode = 'single'; // 'single' | 'separate'
  let selectedClass = new Set();
  let selectedArticle = new Set();
  let customNames = {}; // key: "class:<id>" | "article:<id>" -> filename
  let filenameTouched = false;
  let search = '';
  let previewTimer = null;

  function classNotesSorted() {
    return [...LH.state.notes.classNotes].sort((a, b) => (b.updatedAt > a.updatedAt ? 1 : -1));
  }

  function articleNotesSorted() {
    return Object.entries(LH.state.notes.articles || {})
      .filter(([, n]) => n && LH.hasContent(n.delta))
      .map(([id, n]) => ({ id, n, article: LH.getArticle(id) }))
      .filter((x) => x.article)
      .sort((a, b) => (b.n.updatedAt > a.n.updatedAt ? 1 : -1));
  }

  function defaultNoteName(key) {
    if (key.startsWith('class:')) {
      const id = key.slice(6);
      const n = LH.state.notes.classNotes.find((x) => x.id === id);
      return n ? [n.week, n.title || '未命名筆記'].filter(Boolean).join(' ') : '課堂筆記';
    }
    const id = key.slice(8);
    const a = LH.getArticle(id);
    return a ? `${U.LAW_SHORT[a.law]} ${U.fullLabel(a.key)}` : '條文筆記';
  }

  function suggestMergedFilename() {
    const cCount = selectedClass.size;
    const aCount = selectedArticle.size;
    if (cCount === 1 && aCount === 0) {
      return defaultNoteName(`class:${[...selectedClass][0]}`);
    }
    if (cCount === 0 && aCount === 1) {
      return defaultNoteName(`article:${[...selectedArticle][0]}`);
    }
    const today = new Date().toISOString().slice(0, 10);
    if (cCount > 0 && aCount === 0) return `LawHow 課堂筆記彙整 (${cCount}則) ${today}`;
    if (cCount === 0 && aCount > 0) return `LawHow 條文筆記彙整 (${aCount}條) ${today}`;
    return `LawHow 筆記彙整 (${cCount + aCount}則) ${today}`;
  }

  function visibleKeys() {
    const q = search.trim().toLowerCase();
    if (activeTab === 'class') {
      return classNotesSorted().filter((n) => {
        if (!q) return true;
        return `${n.week} ${n.title}`.toLowerCase().includes(q);
      });
    }
    return articleNotesSorted().filter(({ id, article }) => {
      if (!q) return true;
      return `${U.refLabel(id, null)} ${LH.articleTitle(id)} ${article.path.join(' ')}`.toLowerCase().includes(q);
    });
  }

  function renderNoteList() {
    const host = document.getElementById('src-note-list');
    host.innerHTML = '';
    const rows = visibleKeys();

    if (!rows.length) {
      host.append(LH.el('div', { class: 'hint', style: 'padding:12px' }, activeTab === 'class' ? '沒有符合的課堂筆記' : '沒有符合的條文筆記（需有筆記內容）'));
      return;
    }

    if (activeTab === 'class') {
      for (const n of rows) {
        const cb = LH.el('input', { type: 'checkbox' });
        cb.checked = selectedClass.has(n.id);
        cb.addEventListener('change', () => {
          if (cb.checked) selectedClass.add(n.id);
          else selectedClass.delete(n.id);
          onSelectionChanged();
        });
        const label = [n.week, n.title || '未命名筆記'].filter(Boolean).join(' · ');
        host.append(LH.el('label', { class: 'qz-check-item' },
          cb,
          LH.el('span', { class: 'qz-check-label' }, label),
          n.articleIds && n.articleIds.length ? LH.el('span', { class: 'status' }, `${n.articleIds.length}條`) : null,
        ));
      }
    } else {
      for (const { id } of rows) {
        const cb = LH.el('input', { type: 'checkbox' });
        cb.checked = selectedArticle.has(id);
        cb.addEventListener('change', () => {
          if (cb.checked) selectedArticle.add(id);
          else selectedArticle.delete(id);
          onSelectionChanged();
        });
        host.append(LH.el('label', { class: 'qz-check-item' },
          cb,
          LH.el('span', { class: 'qz-check-label' }, `${U.refLabel(id, null)} ${LH.articleTitle(id)}`),
        ));
      }
    }
  }

  function renderSeparateNames() {
    const host = document.getElementById('src-separate-names');
    host.innerHTML = '';
    const keys = [
      ...[...selectedClass].map((id) => `class:${id}`),
      ...[...selectedArticle].map((id) => `article:${id}`),
    ];
    if (!keys.length) {
      host.append(LH.el('div', { class: 'hint' }, '尚未勾選任何筆記'));
      return;
    }
    for (const key of keys) {
      if (!(key in customNames)) customNames[key] = defaultNoteName(key);
      const inp = LH.el('input', { type: 'text', value: customNames[key] });
      inp.addEventListener('input', (e) => { customNames[key] = e.target.value; });
      host.append(LH.el('div', { class: 'src-name-row' },
        inp,
        LH.el('span', { class: 'src-ext' }, '.md'),
      ));
    }
  }

  function currentPayload(mode) {
    const fileName = document.getElementById('src-filename').value.trim();
    const title = document.getElementById('src-title').value.trim() || fileName.replace(/\.md$/i, '');
    return {
      mode,
      title,
      fileName: fileName || suggestMergedFilename(),
      fileNames: { ...customNames },
      classNoteIds: [...selectedClass],
      articleNoteIds: [...selectedArticle],
      includeLinkedArticles: document.getElementById('src-inc-law').checked,
      includeLinkedArticleNotes: document.getElementById('src-inc-anote').checked,
      includeDate: document.getElementById('src-inc-date').checked,
    };
  }

  function refreshPreview() {
    clearTimeout(previewTimer);
    const total = selectedClass.size + selectedArticle.size;
    document.getElementById('src-sel-count').textContent = `已選 ${total} 則`;
    document.getElementById('src-save-btn').disabled = total === 0;
    document.getElementById('src-copy-btn').disabled = total === 0;
    document.getElementById('src-upload-btn').disabled = total === 0;

    if (!total) {
      document.getElementById('src-size-info').textContent = '請先勾選要匯出的筆記';
      return;
    }
    previewTimer = setTimeout(async () => {
      const r = await LH.api.source.preview(currentPayload('preview'));
      const kb = (r.bytes / 1024).toFixed(1);
      const over = r.bytes > ONE_MB;
      document.getElementById('src-size-info').textContent = `預估大小：${kb} KB（約 ${r.chars.toLocaleString()} 字）` + (over ? ' · ⚠ 超過 1 MB 純文字上限，建議改用「儲存 .md 檔案」上傳！' : ' · 符合 NotebookLM 上傳限制');
    }, 150);
  }

  function onSelectionChanged() {
    if (!filenameTouched) {
      document.getElementById('src-filename').value = suggestMergedFilename();
    }
    if (outMode === 'separate') renderSeparateNames();
    refreshPreview();
  }

  function setOutMode(m) {
    outMode = m;
    document.querySelectorAll('#src-mode-seg button').forEach((b) => b.classList.toggle('active', b.dataset.mode === m));
    document.getElementById('src-merged-name-wrap').hidden = m !== 'single';
    document.getElementById('src-merged-title-wrap').hidden = m !== 'single';
    document.getElementById('src-separate-names-wrap').hidden = m !== 'separate';
    document.getElementById('src-save-btn').textContent = m === 'separate' ? '選擇資料夾並儲存多個 .md…' : '儲存 .md 檔案…';
    if (m === 'separate') renderSeparateNames();
    refreshPreview();
  }

  async function loadNotebooks(keepSelected = true) {
    const sel = document.getElementById('src-nb-select');
    const fb = document.getElementById('src-feedback');
    const prev = keepSelected ? sel.value : '';
    const st = LH.app && LH.app.refreshNotebookAuthUi ? await LH.app.refreshNotebookAuthUi() : await LH.api.notebook.status();
    if (!st.connected) {
      sel.innerHTML = `<option value="">${st.configured ? '請先點右上「OAuth 設定 → 連接 Google」' : '請先點右上「OAuth 設定」匯入憑證'}</option>`;
      sel.disabled = true;
      document.getElementById('src-nb-new').disabled = true;
      return;
    }
    sel.disabled = false;
    document.getElementById('src-nb-new').disabled = false;
    sel.innerHTML = '<option value="">載入筆記本清單中…</option>';
    const r = await LH.api.notebook.list();
    if (st.locked && LH.app.refreshNotebookAuthUi) await LH.app.refreshNotebookAuthUi(); // credentials were just read: show the real state
    if (!r.ok) {
      sel.innerHTML = '<option value="">無法讀取筆記本清單</option>';
      fb.textContent = r.error || '讀取筆記本失敗';
      return;
    }
    sel.innerHTML = '';
    if (!r.notebooks.length) {
      sel.append(LH.el('option', { value: '' }, '（目前沒有筆記本，請點「＋ 新建」）'));
      return;
    }
    for (const nb of r.notebooks) {
      sel.append(LH.el('option', { value: nb.name }, nb.displayName || nb.name));
    }
    if (prev && r.notebooks.some((n) => n.name === prev)) sel.value = prev;
  }

  async function open(opts = {}) {
    await LH.notes.saveNow();
    filenameTouched = false;
    customNames = {};
    selectedArticle = new Set();
    if (opts.preselectCurrentClass && LH.state.currentClassNoteId) {
      selectedClass = new Set([LH.state.currentClassNoteId]);
    } else if (!selectedClass.size && LH.state.currentClassNoteId) {
      selectedClass = new Set([LH.state.currentClassNoteId]);
    } else {
      // drop deleted notes
      const alive = new Set(LH.state.notes.classNotes.map((n) => n.id));
      selectedClass = new Set([...selectedClass].filter((id) => alive.has(id)));
    }
    document.getElementById('src-feedback').textContent = '';
    document.getElementById('src-filename').value = suggestMergedFilename();
    document.getElementById('src-title').value = '';
    document.getElementById('src-nb-new-row').hidden = true;
    setOutMode('single');
    renderNoteList();
    refreshPreview();
    document.getElementById('source-export-modal').hidden = false;
    loadNotebooks(true);
  }

  function close() {
    document.getElementById('source-export-modal').hidden = true;
  }

  function init() {
    document.getElementById('src-close').addEventListener('click', close);
    document.getElementById('source-export-modal').addEventListener('click', (e) => {
      if (e.target.id === 'source-export-modal') close();
    });
    document.getElementById('src-open-app').addEventListener('click', () => LH.api.notebook.openWindow());
    document.getElementById('src-open-nlm').addEventListener('click', () => LH.api.shell.openExternal(NLM_URL));

    document.querySelectorAll('#src-tabs button').forEach((b) => {
      b.addEventListener('click', () => {
        activeTab = b.dataset.tab;
        document.querySelectorAll('#src-tabs button').forEach((x) => x.classList.toggle('active', x === b));
        renderNoteList();
      });
    });

    document.getElementById('src-search').addEventListener('input', (e) => {
      search = e.target.value;
      renderNoteList();
    });

    document.getElementById('src-sel-all').addEventListener('click', () => {
      const rows = visibleKeys();
      if (activeTab === 'class') rows.forEach((n) => selectedClass.add(n.id));
      else rows.forEach(({ id }) => selectedArticle.add(id));
      renderNoteList();
      onSelectionChanged();
    });

    document.getElementById('src-sel-clear').addEventListener('click', () => {
      selectedClass.clear();
      selectedArticle.clear();
      renderNoteList();
      onSelectionChanged();
    });

    document.querySelectorAll('#src-mode-seg button').forEach((b) => {
      b.addEventListener('click', () => setOutMode(b.dataset.mode));
    });

    document.getElementById('src-filename').addEventListener('input', () => { filenameTouched = true; });
    ['src-inc-law', 'src-inc-anote', 'src-inc-date', 'src-title'].forEach((id) => {
      document.getElementById(id).addEventListener('change', refreshPreview);
    });

    document.getElementById('src-copy-btn').addEventListener('click', async () => {
      await LH.notes.saveNow();
      const r = await LH.api.source.export(currentPayload('copy'));
      const fb = document.getElementById('src-feedback');
      if (r && r.ok) fb.textContent = `✓ 已複製 Markdown（${(r.bytes / 1024).toFixed(1)} KB）！到 NotebookLM 點「新增來源 → 貼上的文字」即可。`;
      else fb.textContent = (r && r.error) || '複製失敗';
    });

    document.getElementById('src-save-btn').addEventListener('click', async () => {
      await LH.notes.saveNow();
      const mode = outMode === 'separate' ? 'saveSeparate' : 'save';
      const r = await LH.api.source.export(currentPayload(mode));
      const fb = document.getElementById('src-feedback');
      if (!r || r.canceled) return;
      if (r.ok && mode === 'saveSeparate') fb.textContent = `✓ 已個別儲存 ${r.count} 個 .md 檔案到資料夾，可直接全選拖進 NotebookLM！`;
      else if (r.ok) fb.textContent = `✓ 已儲存檔案，可直接拖進 NotebookLM 成為來源！`;
      else fb.textContent = r.error || '匯出失敗';
    });

    document.getElementById('src-nb-settings').addEventListener('click', (e) => {
      e.stopPropagation();
      close();
      LH.app.toggleSettings(true);
    });
    document.getElementById('src-nb-refresh').addEventListener('click', () => loadNotebooks(true));
    document.getElementById('src-nb-new').addEventListener('click', () => {
      document.getElementById('src-nb-new-row').hidden = false;
      document.getElementById('src-nb-new-name').focus();
    });
    document.getElementById('src-nb-new-cancel').addEventListener('click', () => {
      document.getElementById('src-nb-new-row').hidden = true;
    });
    document.getElementById('src-nb-new-create').addEventListener('click', async () => {
      const name = document.getElementById('src-nb-new-name').value.trim();
      const fb = document.getElementById('src-feedback');
      if (!name) { fb.textContent = '請輸入新筆記本名稱'; return; }
      const r = await LH.api.notebook.create(name);
      if (!r.ok) { fb.textContent = r.error || '建立失敗'; return; }
      document.getElementById('src-nb-new-name').value = '';
      document.getElementById('src-nb-new-row').hidden = true;
      await loadNotebooks(false);
      document.getElementById('src-nb-select').value = r.notebook.name;
      fb.textContent = `✓ 已建立筆記本「${r.notebook.displayName || name}」`;
    });

    document.getElementById('src-upload-btn').addEventListener('click', async () => {
      await LH.notes.saveNow();
      const fb = document.getElementById('src-feedback');
      const st = await LH.api.notebook.status();
      if (!st.connected) {
        fb.textContent = '尚未連接 Google 帳號，請先點「OAuth 設定」完成憑證匯入與登入。';
        return;
      }
      const notebookName = document.getElementById('src-nb-select').value;
      if (!notebookName) {
        fb.textContent = '請先選擇或新建要上傳的 NotebookLM 筆記本。';
        return;
      }
      const btn = document.getElementById('src-upload-btn');
      btn.disabled = true;
      fb.textContent = '正在直接上傳到 NotebookLM…';
      const payload = currentPayload('upload');
      payload.notebookName = notebookName;
      payload.separate = outMode === 'separate';
      const r = await LH.api.notebook.uploadSources(payload);
      btn.disabled = (selectedClass.size + selectedArticle.size) === 0;
      if (r && r.ok) {
        const names = (r.uploaded || []).map((u) => u.displayName).join('、');
        fb.textContent = `✓ 已直接上傳 ${r.count} 則來源到 NotebookLM：${names}`;
      } else {
        fb.textContent = (r && r.error) || '上傳失敗';
      }
    });
  }

  LH.sourceExport = { init, open, close };
})();
