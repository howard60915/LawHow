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
  source: {
    preview: (opts) => invoke('source:preview', opts),
    export: (opts) => invoke('source:export', opts),
  },
  notebook: {
    status: () => invoke('notebook:status'),
    saveConfig: (cfg) => invoke('notebook:saveConfig', cfg),
    importSecretJson: () => invoke('notebook:importSecretJson'),
    connect: () => invoke('notebook:connect'),
    cancelConnect: () => invoke('notebook:cancelConnect'),
    disconnect: () => invoke('notebook:disconnect'),
    clearConfig: () => invoke('notebook:clearConfig'),
    list: () => invoke('notebook:list'),
    create: (displayName) => invoke('notebook:create', displayName),
    uploadSources: (opts) => invoke('notebook:uploadSources', opts),
    openWindow: () => invoke('notebook:openWindow'),
  },
  quiz: {
    snapshot: () => invoke('quiz:snapshot'),
    createSet: (init) => invoke('quiz:createSet', init),
    importSets: (list, common) => invoke('quiz:importSets', list, common),
    updateSet: (id, patch) => invoke('quiz:updateSet', id, patch),
    deleteSet: (id) => invoke('quiz:deleteSet', id),
    addQuestions: (setId, items) => invoke('quiz:addQuestions', setId, items),
    updateQuestion: (setId, qId, patch) => invoke('quiz:updateQuestion', setId, qId, patch),
    deleteQuestion: (setId, qId) => invoke('quiz:deleteQuestion', setId, qId),
    toggleStar: (setId, qId) => invoke('quiz:toggleStar', setId, qId),
    recordAnswer: (setId, qId, isCorrect) => invoke('quiz:recordAnswer', setId, qId, isCorrect),
    recordAttempt: (init) => invoke('quiz:recordAttempt', init),
    openJsonFile: () => invoke('quiz:openJsonFile'),
    exportJson: (setId) => invoke('quiz:exportJson', setId),
  },
  shell: {
    openExternal: (url) => invoke('shell:openExternal', url),
  },
  ui: {
    set: (patch) => invoke('ui:set', patch),
    openDataFolder: () => invoke('ui:openDataFolder'),
  },
  onMenuAction: (cb) => ipcRenderer.on('menu:action', (_e, action) => cb(action)),
  onFlushRequest: (cb) => ipcRenderer.on('app:flush-request', () => cb()),
  flushed: () => ipcRenderer.send('app:flushed'),
});
