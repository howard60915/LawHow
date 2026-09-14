'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const invoke = (ch, ...args) => ipcRenderer.invoke(ch, ...args);

contextBridge.exposeInMainWorld('lawhow', {
  law: { getAll: () => invoke('law:getAll') },
  store: { snapshot: () => invoke('store:snapshot') },
  article: {
    update: (id, patch) => invoke('article:update', id, patch),
    toggleStar: (id) => invoke('article:toggleStar', id),
    addRelated: (id, relId) => invoke('article:addRelated', id, relId),
    removeRelated: (id, relId) => invoke('article:removeRelated', id, relId),
  },
  classNote: {
    list: () => invoke('class:list'),
    get: (id) => invoke('class:get', id),
    create: (init) => invoke('class:create', init),
    update: (id, patch) => invoke('class:update', id, patch),
    delete: (id) => invoke('class:delete', id),
    link: (id, articleId) => invoke('class:link', id, articleId),
    unlink: (id, articleId) => invoke('class:unlink', id, articleId),
    export: (id, format) => invoke('class:export', id, format),
  },
  ui: {
    set: (patch) => invoke('ui:set', patch),
    openDataFolder: () => invoke('ui:openDataFolder'),
  },
  onMenuAction: (cb) => ipcRenderer.on('menu:action', (_e, action) => cb(action)),
  onFlushRequest: (cb) => ipcRenderer.on('app:flush-request', () => cb()),
  flushed: () => ipcRenderer.send('app:flushed'),
});
