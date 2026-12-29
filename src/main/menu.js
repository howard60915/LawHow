'use strict';
const { Menu, app } = require('electron');

function build(send) {
  const act = (action) => () => send(action);
  const template = [
    {
      label: app.name,
      submenu: [
        { role: 'about', label: '關於 LawHow' },
        { type: 'separator' },
        { label: '外觀設定…', accelerator: 'Cmd+,', click: act('settings') },
        { type: 'separator' },
        { role: 'hide', label: '隱藏 LawHow' },
        { role: 'hideOthers', label: '隱藏其他' },
        { role: 'unhide', label: '顯示全部' },
        { type: 'separator' },
        { role: 'quit', label: '結束 LawHow' },
      ],
    },
    {
      label: '檔案',
      submenu: [
        { label: '新增課堂筆記', accelerator: 'Cmd+N', click: act('newClassNote') },
        { label: '立即儲存', accelerator: 'Cmd+S', click: act('save') },
        { label: '切換筆記…', accelerator: 'Cmd+T', click: act('noteSwitcher') },
        { type: 'separator' },
        { label: '匯出課堂筆記為 HTML…', accelerator: 'Cmd+E', click: act('exportHtml') },
        { label: '匯出課堂筆記為 Markdown…', accelerator: 'Cmd+Shift+E', click: act('exportMd') },
        { label: '送筆記為 NotebookLM 來源…', accelerator: 'Cmd+Shift+U', click: act('sourceExport') },
        { type: 'separator' },
        { label: '開啟資料夾', click: act('openDataFolder') },
      ],
    },
    {
      label: '編輯',
      submenu: [
        { role: 'undo', label: '復原' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪下' },
        { role: 'copy', label: '拷貝' },
        { role: 'paste', label: '貼上' },
        { role: 'pasteAndMatchStyle', label: '貼上並符合樣式' },
        { role: 'selectAll', label: '全選' },
        { type: 'separator' },
        { label: '搜尋…', accelerator: 'Cmd+K', click: act('search') },
        { label: '搜尋…', accelerator: 'Cmd+F', click: act('search'), visible: false },
      ],
    },
    {
      label: '條文',
      submenu: [
        { label: '民法', accelerator: 'Cmd+1', click: act('law:civil') },
        { label: '刑法', accelerator: 'Cmd+2', click: act('law:criminal') },
        { label: '所有筆記', accelerator: 'Cmd+3', click: act('notesList') },
        { label: '測驗分頁', accelerator: 'Cmd+4', click: act('toggleQuizTab') },
        { type: 'separator' },
        { label: '上一條', accelerator: 'Alt+Up', click: act('prevArticle') },
        { label: '下一條', accelerator: 'Alt+Down', click: act('nextArticle') },
        { type: 'separator' },
        { label: '標記考試重點', accelerator: 'Cmd+D', click: act('toggleStar') },
        { label: '加入目前課堂筆記', accelerator: 'Cmd+Shift+L', click: act('linkToClassNote') },
        { label: '引用到筆記', accelerator: 'Cmd+Shift+Q', click: act('cite') },
      ],
    },
    {
      label: '顯示方式',
      submenu: [
        { role: 'reload', label: '重新載入' },
        { role: 'toggleDevTools', label: '開發者工具' },
        { type: 'separator' },
        { role: 'resetZoom', label: '實際大小' },
        { role: 'zoomIn', label: '放大' },
        { role: 'zoomOut', label: '縮小' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '全螢幕' },
      ],
    },
    { label: '視窗', role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

module.exports = { build };
