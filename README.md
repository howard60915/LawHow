# LawHow

民法／中華民國刑法 課堂筆記 Mac app（Electron + Quill）。

## 安裝與開啟 app

**從安裝檔安裝（一般使用）**

1. 打開 `dist/LawHow-0.1.0-arm64.dmg`（或從 GitHub Releases 下載）。
2. 把 `LawHow` 拖進「應用程式」資料夾。
3. 第一次開啟：因為 app 沒有 Apple 開發者簽章，直接雙擊會被 macOS 擋下。
   對 app 按**右鍵 → 打開**，在跳出的視窗再按一次「打開」即可；之後就能正常雙擊。
   如果右鍵也打不開，在終端機執行：
   ```
   xattr -cr /Applications/LawHow.app
   ```
4. 目前的安裝檔是 Apple Silicon（M 系列晶片）版本。Intel Mac 需要用下方的 `npm run dist:x64` 另外建置。

**從原始碼執行（開發用）**

```
npm install
npm start
```

需要 Node.js 22。`npm install` 會自動把 Quill 複製到 `renderer/vendor/`。

## 介面

| 區塊 | 內容 |
|---|---|
| 左欄 | 法規目錄（點表頭切換民法／刑法，＋／－全部展開收合），有筆記的條文顯示圓點，考試重點顯示星號；左側細欄的星號可切換「考試重點清單」，「＋」下方的清單圖示（⌘3）可切換「所有筆記」清單（條文／課堂分頁，可依最近更新或條號／週次排序） |
| 中欄 | 目前條文：麵包屑、§條號、條文標題（內建 1776 條簡述，可直接改寫；清空即隱藏，↺ 可還原內建）、項（Ⅰ Ⅱ …）與款（一、二、）、引用到筆記／考試重點／加入課堂筆記、相關條文（自動偵測＋手動加入，輸入如 `185` 或 `刑277`） |
| 右上 | 條文筆記：每條一份，Quill 編輯，自動儲存。工具列：標題 1–4、字型（黑體／明體／楷體）、字級、粗體／斜體／底線／刪除線、文字顏色、螢光標記、清單、引用區塊、縮排、對齊、連結（字型、字級、對齊、縮排在 Markdown 匯出時不保留，HTML 匯出會保留） |
| 右下 | 課堂筆記：可關聯多條，有週次與主題，下拉切換，⋯ 選單可匯出 HTML／Markdown 或刪除 |

條文筆記與課堂筆記之間的邊界可以上下拖曳調整高度（雙擊還原），位置會記住。

頂欄搜尋（⌘K）可搜條號（`184`、`15-1`、`第１８４條`）、條文關鍵字與筆記內容。外觀按鈕可切換淺色／深色／跟隨系統。

⌘T 會叫出「切換筆記」面板：列出所有課堂筆記與條文筆記，可打字篩選，↑↓ 選擇、Enter 打開。

快捷鍵：⌘N 新增課堂筆記、⌘3 所有筆記清單、⌘T 切換筆記、⌘S 立即儲存、⌘E／⌘⇧E 匯出、⌘1／⌘2 切換法規、⌥↑／⌥↓ 上下條、⌘D 考試重點、⌘⇧L 加入課堂筆記、⌘⇧Q 引用到筆記。

## 資料

筆記存在 `~/Library/Application Support/LawHow/notes.json`（設定面板有「開啟筆記資料夾」）。
條文簡述在 `data/titles.json`（key 為 `civil:184` 這類 id），可直接編輯後重新打包。
法規資料由 `npm run parse` 從上層目錄的 `民法.pdf`、`中華民國刑法.pdf`（全國法規資料庫匯出）產生到 `data/`；法條更新時替換 PDF 重新執行即可。

## 建置

在任何一台裝有 Node.js 22 的 Mac 上：

```
npm install     # 安裝相依套件並複製 Quill 到 renderer/vendor
npm test        # 解析器、Markdown 轉換、引用偵測、標題覆蓋率測試
npm run dist    # Apple Silicon：產生 dist/mac-arm64/LawHow.app、.dmg、.zip（ad-hoc 簽章）
npm run dist:x64  # Intel Mac 版本
```

`npm run parse` 只在法條更新時需要執行（需要上層目錄的 PDF 與 Homebrew 的 pdftotext），平常建置直接用 repo 內已產生的 `data/*.json`。
