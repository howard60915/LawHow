'use strict';
const fs = require('fs');
const { ipcMain, dialog, shell } = require('electron');
const lawData = require('./law-data');
const exp = require('./export');

function str(x) {
  if (typeof x !== 'string' || !x) throw new Error('invalid id');
  return x;
}

function register(store, getWin) {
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

  // ui state
  ipcMain.handle('ui:set', (_e, patch) => store.setUi(patch || {}));
  ipcMain.handle('ui:openDataFolder', () => shell.openPath(store.dir));
}

module.exports = { register };
