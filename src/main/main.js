'use strict';
const path = require('path');
const fs = require('fs');
const { app, BrowserWindow, dialog, ipcMain, nativeTheme } = require('electron');
const { Store } = require('./store');
const { QuizStore } = require('./quiz-store');
const { NotebookClient } = require('./notebook-client');
const ipc = require('./ipc');
const menu = require('./menu');

let win = null;
let store = null;
let quizStore = null;
let notebookClient = null;
let flushed = false;

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 980,
    minHeight: 600,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 14, y: 18 },
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#2b2b2d' : '#f2f2f3',
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.loadFile(path.join(__dirname, '..', '..', 'renderer', 'index.html'));
  win.on('closed', () => {
    win = null;
  });

  // Dev aid: LAWHOW_SCREENSHOT=/path/out.png captures the window after load and quits.
  // LAWHOW_DEVSCRIPT=/path/script.js runs that script in the renderer first (test automation).
  const shot = process.env.LAWHOW_SCREENSHOT;
  if (shot) {
    win.webContents.once('did-finish-load', () => {
      setTimeout(async () => {
        try {
          if (process.env.LAWHOW_DEVSCRIPT) {
            const code = fs.readFileSync(process.env.LAWHOW_DEVSCRIPT, 'utf8');
            const result = await win.webContents.executeJavaScript(`(async () => { ${code} })()`);
            console.log('DEVSCRIPT:', JSON.stringify(result));
          }
        } catch (err) {
          console.error('DEVSCRIPT error:', err);
        }
        const img = await win.webContents.capturePage();
        fs.writeFileSync(shot, img.toPNG());
        app.quit();
      }, Number(process.env.LAWHOW_SCREENSHOT_DELAY || 1500));
    });
  }
}

// Dev aid: LAWHOW_DATA_DIR overrides where notes.json / ui-state.json live.
if (process.env.LAWHOW_DATA_DIR) app.setPath('userData', process.env.LAWHOW_DATA_DIR);

app.whenReady().then(() => {
  store = new Store();
  quizStore = new QuizStore();
  notebookClient = new NotebookClient();
  ipc.register(store, quizStore, notebookClient, () => win);
  menu.build((action) => win && win.webContents.send('menu:action', action));
  ipcMain.on('app:flushed', () => {
    flushed = true;
  });
  createWindow();
  if (quizStore.notice) dialog.showMessageBox(win, { type: 'warning', message: '題庫沒有載入', detail: quizStore.notice });
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

// Ask the renderer to flush pending autosaves before quitting (max 1.5s).
app.on('before-quit', (e) => {
  if (flushed || !win) return;
  e.preventDefault();
  win.webContents.send('app:flush-request');
  const timer = setTimeout(done, 1500);
  function done() {
    clearTimeout(timer);
    flushed = true;
    app.quit();
  }
  ipcMain.once('app:flushed', done);
});

app.on('window-all-closed', () => {
  app.quit();
});
