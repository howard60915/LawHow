'use strict';
const fs = require('fs');
const path = require('path');
const { ipcMain, dialog, shell, clipboard, BrowserWindow } = require('electron');
const lawData = require('./law-data');
const exp = require('./export');
const U = require('../shared/law-utils');
const { parseClientSecretJson } = require('./notebook-client');

function str(x) {
  if (typeof x !== 'string' || !x) throw new Error('invalid id');
  return x;
}

function register(store, quizStore, notebookClient, getWin) {
  ipcMain.handle('law:getAll', () => lawData.getAll());
  ipcMain.handle('store:snapshot', () => store.snapshot());

  // article notes
  ipcMain.handle('article:update', (_e, id, patch) => store.updateArticle(str(id), patch || {}));
  ipcMain.handle('article:toggleStar', (_e, id) => store.toggleStar(str(id)));
  ipcMain.handle('article:addRelated', (_e, id, relId) => {
    if (!lawData.hasArticle(str(relId))) return { error: '找不到該條文' };
    return store.addRelated(str(id), relId);
  });
  ipcMain.handle('article:removeRelated', (_e, id, relId) => store.removeRelated(str(id), str(relId)));

  // class notes
  ipcMain.handle('class:list', () => store.listClassNotes());
  ipcMain.handle('class:get', (_e, id) => store.getClassNote(str(id)));
  ipcMain.handle('class:create', (_e, init) => store.createClassNote(init || {}));
  ipcMain.handle('class:update', (_e, id, patch) => store.updateClassNote(str(id), patch || {}));
  ipcMain.handle('class:delete', async (_e, id) => {
    const n = store.getClassNote(str(id));
    if (!n) return { deleted: false };
    const { response } = await dialog.showMessageBox(getWin(), {
      type: 'warning',
      message: '確定要刪除這則課堂筆記？',
      detail: [n.week, n.title || '未命名筆記'].filter(Boolean).join(' · '),
      buttons: ['刪除', '取消'],
      defaultId: 1,
      cancelId: 1,
    });
    if (response !== 0) return { deleted: false };
    return { deleted: store.deleteClassNote(id) };
  });
  ipcMain.handle('class:link', (_e, id, articleId) => {
    if (!lawData.hasArticle(str(articleId))) return null;
    return store.linkClassNote(str(id), articleId);
  });
  ipcMain.handle('class:unlink', (_e, id, articleId) => store.unlinkClassNote(str(id), str(articleId)));

  ipcMain.handle('class:export', async (_e, id, format) => {
    const n = store.getClassNote(str(id));
    if (!n) return { saved: false };
    const laws = lawData.getAll();
    const articles = n.articleIds.map((a) => lawData.getArticle(a)).filter(Boolean);
    const isMd = format === 'md';
    const content = isMd ? exp.buildMarkdown(n, articles, laws) : exp.buildHtml(n, articles, laws);
    const { canceled, filePath } = await dialog.showSaveDialog(getWin(), {
      defaultPath: `${exp.safeName([n.week, n.title].filter(Boolean).join(' '))}.${isMd ? 'md' : 'html'}`,
      filters: isMd ? [{ name: 'Markdown', extensions: ['md'] }] : [{ name: 'HTML', extensions: ['html'] }],
    });
    if (canceled || !filePath) return { saved: false };
    fs.writeFileSync(filePath, content, 'utf8');
    shell.showItemInFolder(filePath);
    return { saved: true, path: filePath };
  });

  // multi-note NotebookLM source export (preview / copy / single file / separate files)
  function buildSourceMarkdown(opts = {}) {
    const laws = lawData.getAll();
    const classIds = Array.isArray(opts.classNoteIds) ? opts.classNoteIds : [];
    const articleIds = Array.isArray(opts.articleNoteIds) ? opts.articleNoteIds : [];
    const classNotes = classIds.map((id) => store.getClassNote(id)).filter(Boolean);
    const articleNotes = articleIds.filter((id) => lawData.hasArticle(id) && store.getArticle(id));
    const title = String(opts.title || '').trim() || (
      classNotes.length === 1 && !articleNotes.length
        ? [classNotes[0].week, classNotes[0].title || '未命名筆記'].filter(Boolean).join(' · ')
        : 'LawHow 筆記彙整'
    );
    const content = exp.buildBundleMarkdown({
      title,
      classNotes,
      articleNotes,
      getArticle: (id) => lawData.getArticle(id),
      laws,
      includeLinkedArticles: opts.includeLinkedArticles !== false,
      includeLinkedArticleNotes: !!opts.includeLinkedArticleNotes,
      articleNoteMap: store.notes.articles || {},
      includeDate: opts.includeDate !== false,
    });
    return { content, bytes: Buffer.byteLength(content, 'utf8'), chars: content.length, classNotes, articleNotes, laws, title };
  }

  ipcMain.handle('source:preview', (_e, opts) => {
    const r = buildSourceMarkdown(opts || {});
    return { bytes: r.bytes, chars: r.chars, title: r.title, noteCount: r.classNotes.length + r.articleNotes.length };
  });

  ipcMain.handle('source:export', async (_e, opts = {}) => {
    const mode = opts.mode || 'save';
    const r = buildSourceMarkdown(opts);
    if (!r.classNotes.length && !r.articleNotes.length) return { ok: false, error: '請至少勾選一則筆記' };

    if (mode === 'copy') {
      clipboard.writeText(r.content);
      return { ok: true, mode: 'copy', bytes: r.bytes, chars: r.chars };
    }

    if (mode === 'saveSeparate') {
      const { canceled, filePaths } = await dialog.showOpenDialog(getWin(), {
        title: '選擇儲存 NotebookLM 來源檔案的資料夾',
        properties: ['openDirectory', 'createDirectory'],
      });
      if (canceled || !filePaths || !filePaths.length) return { ok: false, canceled: true };
      const dir = filePaths[0];
      const names = opts.fileNames || {};
      const saved = [];
      const used = new Set();
      const pickUnique = (base) => {
        let candidate = base;
        let i = 2;
        while (used.has(candidate.toLowerCase())) {
          candidate = base.replace(/\.md$/i, ` (${i}).md`);
          i += 1;
        }
        used.add(candidate.toLowerCase());
        return candidate;
      };

      for (const n of r.classNotes) {
        const defaultName = [n.week, n.title || '未命名筆記'].filter(Boolean).join(' ');
        const fileName = pickUnique(exp.ensureMdName(names[`class:${n.id}`], defaultName));
        const arts = opts.includeLinkedArticles !== false ? n.articleIds.map((id) => lawData.getArticle(id)).filter(Boolean) : [];
        const md = exp.buildMarkdown(n, arts, r.laws);
        const full = path.join(dir, fileName);
        fs.writeFileSync(full, md, 'utf8');
        saved.push(full);
      }

      for (const id of r.articleNotes) {
        const a = lawData.getArticle(id);
        if (!a) continue;
        const defaultName = `${U.LAW_SHORT[a.law]} ${U.fullLabel(a.key)}`;
        const fileName = pickUnique(exp.ensureMdName(names[`article:${id}`], defaultName));
        const md = exp.buildArticleNoteMd(a, store.getArticle(id), r.laws[a.law].name);
        const full = path.join(dir, fileName);
        fs.writeFileSync(full, md, 'utf8');
        saved.push(full);
      }

      if (saved.length) shell.showItemInFolder(saved[0]);
      return { ok: true, mode: 'saveSeparate', count: saved.length, dir, paths: saved };
    }

    // single merged markdown file with user-editable filename
    const defaultFile = exp.ensureMdName(opts.fileName, r.title);
    const { canceled, filePath } = await dialog.showSaveDialog(getWin(), {
      defaultPath: defaultFile,
      filters: [{ name: 'Markdown', extensions: ['md'] }],
    });
    if (canceled || !filePath) return { ok: false, canceled: true };
    fs.writeFileSync(filePath, r.content, 'utf8');
    shell.showItemInFolder(filePath);
    return { ok: true, mode: 'save', path: filePath, bytes: r.bytes };
  });

  // quiz store
  ipcMain.handle('quiz:snapshot', () => quizStore.snapshot());
  ipcMain.handle('quiz:createSet', (_e, init) => quizStore.createSet(init || {}));
  ipcMain.handle('quiz:importSets', (_e, list, common) => quizStore.importSets(Array.isArray(list) ? list : [], common || {}));
  ipcMain.handle('quiz:updateSet', (_e, id, patch) => quizStore.updateSet(str(id), patch || {}));
  ipcMain.handle('quiz:deleteSet', async (_e, id) => {
    const s = quizStore.getSet(str(id));
    if (!s) return { deleted: false };
    const { response } = await dialog.showMessageBox(getWin(), {
      type: 'warning',
      message: '確定要刪除這個題組？',
      detail: `${s.title}（共 ${s.questions.length} 題）`,
      buttons: ['刪除', '取消'],
      defaultId: 1,
      cancelId: 1,
    });
    if (response !== 0) return { deleted: false };
    return { deleted: quizStore.deleteSet(id) };
  });
  ipcMain.handle('quiz:addQuestions', (_e, setId, items) => quizStore.addQuestions(str(setId), Array.isArray(items) ? items : []));
  ipcMain.handle('quiz:updateQuestion', (_e, setId, qId, patch) => quizStore.updateQuestion(str(setId), str(qId), patch || {}));
  ipcMain.handle('quiz:deleteQuestion', (_e, setId, qId) => quizStore.deleteQuestion(str(setId), str(qId)));
  ipcMain.handle('quiz:toggleStar', (_e, setId, qId) => quizStore.toggleQuestionStar(str(setId), str(qId)));
  ipcMain.handle('quiz:recordAnswer', (_e, setId, qId, isCorrect) => quizStore.recordAnswer(str(setId), str(qId), !!isCorrect));
  ipcMain.handle('quiz:recordAttempt', (_e, init) => quizStore.recordAttempt(init || {}));

  ipcMain.handle('quiz:openJsonFile', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(getWin(), {
      title: '選擇測驗 JSON 檔案',
      filters: [{ name: 'JSON / Text', extensions: ['json', 'txt', 'md'] }],
      properties: ['openFile'],
    });
    if (canceled || !filePaths || !filePaths.length) return { canceled: true };
    const text = fs.readFileSync(filePaths[0], 'utf8');
    return { canceled: false, text, name: path.basename(filePaths[0]) };
  });

  ipcMain.handle('quiz:exportJson', async (_e, setId) => {
    const s = quizStore.getSet(str(setId));
    if (!s) return { saved: false };
    const { canceled, filePath } = await dialog.showSaveDialog(getWin(), {
      defaultPath: `${exp.safeName(s.title)}.json`,
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (canceled || !filePath) return { saved: false };
    const payload = {
      title: s.title,
      sourceLabel: s.sourceLabel,
      questions: s.questions.map((q) => ({
        type: q.type,
        difficulty: q.difficulty,
        question: q.question,
        options: q.options,
        answer: q.answer,
        explanation: q.explanation,
        refs: q.refs,
      })),
    };
    fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), 'utf8');
    shell.showItemInFolder(filePath);
    return { saved: true, path: filePath };
  });

  // official Gemini Notebook API (OAuth 2.0 + direct source upload)
  ipcMain.handle('notebook:status', () => notebookClient.status());
  ipcMain.handle('notebook:saveConfig', (_e, cfg) => {
    try {
      return { ok: true, status: notebookClient.setConfig(cfg || {}) };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });
  ipcMain.handle('notebook:importSecretJson', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(getWin(), {
      title: '選擇 Google Cloud 下載的 OAuth 憑證 JSON',
      filters: [{ name: 'JSON', extensions: ['json'] }],
      properties: ['openFile'],
    });
    if (canceled || !filePaths || !filePaths.length) return { ok: false, canceled: true };
    try {
      const text = fs.readFileSync(filePaths[0], 'utf8');
      const parsed = parseClientSecretJson(text);
      const status = notebookClient.setConfig(parsed);
      return { ok: true, status };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });
  ipcMain.handle('notebook:connect', async () => {
    try {
      const status = await notebookClient.connect();
      return { ok: true, status };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });
  ipcMain.handle('notebook:cancelConnect', () => {
    notebookClient.cancelPendingAuth();
    return { ok: true };
  });
  ipcMain.handle('notebook:disconnect', () => {
    try {
      return { ok: true, status: notebookClient.disconnect() };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });
  ipcMain.handle('notebook:clearConfig', () => ({ ok: true, status: notebookClient.clearConfig() }));
  ipcMain.handle('notebook:list', async () => {
    try {
      const notebooks = await notebookClient.listNotebooks();
      return { ok: true, notebooks };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });
  ipcMain.handle('notebook:create', async (_e, displayName) => {
    try {
      const notebook = await notebookClient.createNotebook(displayName);
      return { ok: true, notebook };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });
  ipcMain.handle('notebook:uploadSources', async (_e, opts = {}) => {
    const notebookName = String(opts.notebookName || '').trim();
    if (!notebookName.startsWith('notebooks/')) return { ok: false, error: '請先選擇要上傳的 NotebookLM 筆記本' };
    const r = buildSourceMarkdown(opts);
    if (!r.classNotes.length && !r.articleNotes.length) return { ok: false, error: '請至少勾選一則筆記' };

    const stripMd = (s, fallback) => {
      let t = String(s || '').trim();
      if (t.toLowerCase().endsWith('.md')) t = t.slice(0, -3).trim();
      return t || fallback;
    };

    try {
      if (opts.separate) {
        const names = opts.fileNames || {};
        const uploaded = [];
        for (const n of r.classNotes) {
          const fallback = [n.week, n.title || '未命名筆記'].filter(Boolean).join(' ');
          const displayName = stripMd(names[`class:${n.id}`], fallback);
          const arts = opts.includeLinkedArticles !== false ? n.articleIds.map((id) => lawData.getArticle(id)).filter(Boolean) : [];
          const md = exp.buildMarkdown(n, arts, r.laws);
          const src = await notebookClient.createTextSource(notebookName, displayName, md);
          uploaded.push({ displayName, name: src.name });
        }
        for (const id of r.articleNotes) {
          const a = lawData.getArticle(id);
          if (!a) continue;
          const fallback = `${U.LAW_SHORT[a.law]} ${U.fullLabel(a.key)}`;
          const displayName = stripMd(names[`article:${id}`], fallback);
          const md = exp.buildArticleNoteMd(a, store.getArticle(id), r.laws[a.law].name);
          const src = await notebookClient.createTextSource(notebookName, displayName, md);
          uploaded.push({ displayName, name: src.name });
        }
        return { ok: true, count: uploaded.length, uploaded };
      }

      const displayName = stripMd(opts.fileName, r.title);
      const src = await notebookClient.createTextSource(notebookName, displayName, r.content);
      return { ok: true, count: 1, uploaded: [{ displayName, name: src.name }] };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  let nlmWin = null;
  ipcMain.handle('notebook:openWindow', () => {
    if (nlmWin && !nlmWin.isDestroyed()) {
      if (nlmWin.isMinimized()) nlmWin.restore();
      nlmWin.focus();
      return { ok: true, reused: true };
    }
    nlmWin = new BrowserWindow({
      width: 1180,
      height: 820,
      title: 'NotebookLM — LawHow',
      autoHideMenuBar: true,
      webPreferences: {
        partition: 'persist:notebooklm',
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    nlmWin.webContents.setWindowOpenHandler(({ url }) => {
      try {
        const u = new URL(url);
        const keepInside = u.hostname === 'notebook.google.com' || u.hostname === 'notebooklm.google.com' || u.hostname === 'accounts.google.com' || u.hostname.endsWith('.googleusercontent.com');
        if (keepInside) return { action: 'allow' };
        if (u.protocol === 'https:' || u.protocol === 'http:') shell.openExternal(u.href);
      } catch (_) {}
      return { action: 'deny' };
    });
    nlmWin.on('closed', () => { nlmWin = null; });
    nlmWin.loadURL('https://notebook.google.com/');
    return { ok: true, reused: false };
  });

  ipcMain.handle('shell:openExternal', async (_e, rawUrl) => {
    let parsed;
    try { parsed = new URL(String(rawUrl || '')); } catch (_) { return false; }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    await shell.openExternal(parsed.href);
    return true;
  });

  // ui state
  ipcMain.handle('ui:set', (_e, patch) => store.setUi(patch || {}));
  ipcMain.handle('ui:openDataFolder', () => shell.openPath(store.dir));
}

module.exports = { register };
