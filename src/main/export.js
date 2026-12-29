// Build HTML / Markdown exports for a class note (linked articles first, then the note body).
'use strict';
const { deltaToMarkdown } = require('../shared/delta-to-markdown');
const U = require('../shared/law-utils');

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

const CSS = `
body{font-family:-apple-system,"PingFang TC","Noto Sans TC",sans-serif;max-width:760px;margin:40px auto;padding:0 20px;color:#1d1f20;line-height:1.8}
h1{font-size:28px;margin:0 0 4px}h2{font-size:20px;margin:32px 0 8px;border-bottom:1px solid #d4d4d7;padding-bottom:4px}
h3{font-size:17px;margin:20px 0 4px}.meta,.path{font-size:12px;color:#7a7a7d}.no{color:#5980a6;font-family:"Barlow Condensed",system-ui;margin-right:8px}
.items{margin:4px 0 8px 28px;padding:0;list-style:none}.items li{margin:2px 0}
.note{margin-top:24px}.lawref{background:#eef6ff;color:#416180;padding:0 6px;font-size:.9em}
blockquote{border-left:3px solid #d4d4d7;margin:8px 0;padding:2px 12px;color:#5d5d60}
pre{background:#f5f5f8;padding:10px;overflow:auto}u{text-decoration:underline}s{text-decoration:line-through}
.ql-indent-1{margin-left:2em}.ql-indent-2{margin-left:4em}.ql-indent-3{margin-left:6em}
.ql-align-center{text-align:center}.ql-align-right{text-align:right}
.ql-indent-4{margin-left:8em}.ql-indent-5{margin-left:10em}.ql-indent-6{margin-left:12em}.ql-indent-7{margin-left:14em}.ql-indent-8{margin-left:16em}
h4{font-size:15px;margin:14px 0 2px;color:#416180}
.note h1{font-size:23px;margin:26px 0 6px}
.ql-font-ming{font-family:"Songti TC","PMingLiU","Noto Serif TC",serif}.ql-font-kai{font-family:"Kaiti TC","BiauKai","DFKai-SB",serif}
.ql-size-small{font-size:.85em}.ql-size-large{font-size:1.25em}.ql-size-huge{font-size:1.65em}
.lh-diagram{margin:12px 0;padding:8px;border:1px solid #d4d4d7;background:#f5f5f8;overflow-x:auto}.lh-diagram svg{display:block;max-width:100%;height:auto;margin:0 auto}
`;

function articleHtml(a, lawName) {
  const paras = a.paragraphs
    .map((p) => {
      const no = a.paragraphs.length > 1 ? `<span class="no">${U.roman(p.no)}</span>` : '';
      const items = p.items.length ? `<ul class="items">${p.items.map((it) => `<li>${esc(it.no)}、${esc(it.text)}</li>`).join('')}</ul>` : '';
      return `<p>${no}${esc(p.text)}</p>${items}`;
    })
    .join('');
  return `<h3>${esc(lawName)} ${esc(U.fullLabel(a.key))}</h3><div class="path">${esc(a.path.join(' › '))}</div>${paras}`;
}

function articleMd(a, lawName) {
  const lines = [`### ${lawName} ${U.fullLabel(a.key)}`, `_${a.path.join(' › ')}_`, ''];
  for (const p of a.paragraphs) {
    lines.push(a.paragraphs.length > 1 ? `${p.no}. ${p.text}` : p.text);
    for (const it of p.items) lines.push(`    - ${it.no}、${it.text}`);
  }
  lines.push('');
  return lines.join('\n');
}

function buildHtml(note, articles, laws) {
  const title = note.title || '未命名筆記';
  const head = [note.week, note.title].filter(Boolean).join(' · ');
  const arts = articles.map((a) => articleHtml(a, laws[a.law].name)).join('');
  return `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${CSS}</style></head><body>
<h1>${esc(title)}</h1><div class="meta">${esc(head)} · 匯出自 LawHow</div>
${arts ? `<h2>相關條文</h2>${arts}` : ''}
<h2>筆記</h2><section class="note">${note.html || ''}</section>
</body></html>`;
}

function buildMarkdown(note, articles, laws) {
  const title = note.title || '未命名筆記';
  const parts = [`# ${title}`, ''];
  if (note.week) parts.push(`_${note.week}_`, '');
  if (articles.length) {
    parts.push('## 相關條文', '');
    for (const a of articles) parts.push(articleMd(a, laws[a.law].name));
  }
  parts.push('## 筆記', '', deltaToMarkdown(note.delta));
  return parts.join('\n');
}

function safeName(s) {
  return (s || '未命名筆記').replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 80) || '未命名筆記';
}

function ensureMdName(s, fallback) {
  let base = String(s || '').trim();
  if (base.toLowerCase().endsWith('.md')) base = base.slice(0, -3);
  return `${safeName(base || fallback)}.md`;
}

function buildArticleNoteMd(article, articleNote, lawName) {
  const lines = [`### ${lawName} ${U.fullLabel(article.key)}`, `_${article.path.join(' › ')}_`, ''];
  for (const p of article.paragraphs) {
    lines.push(article.paragraphs.length > 1 ? `${p.no}. ${p.text}` : p.text);
    for (const it of p.items) lines.push(`    - ${it.no}、${it.text}`);
  }
  if (articleNote && articleNote.delta) {
    lines.push('', '#### 條文筆記', '', deltaToMarkdown(articleNote.delta).trimEnd());
  }
  lines.push('');
  return lines.join('\n');
}

// Build one combined Markdown source document from multiple class notes and/or article notes.
function buildBundleMarkdown({ title, classNotes = [], articleNotes = [], getArticle, laws, includeLinkedArticles = true, includeLinkedArticleNotes = false, articleNoteMap = {}, includeDate = true }) {
  const parts = [`# ${title || 'LawHow 筆記彙整'}`, ''];
  const meta = [];
  if (includeDate) meta.push(`匯出日期：${new Date().toISOString().slice(0, 10)}`);
  meta.push(`課堂筆記 ${classNotes.length} 則`);
  if (articleNotes.length) meta.push(`條文筆記 ${articleNotes.length} 條`);
  parts.push(`_${meta.join(' · ')}_`, '');

  if (classNotes.length) {
    parts.push('## 目錄', '');
    classNotes.forEach((n, i) => {
      const label = [n.week, n.title || '未命名筆記'].filter(Boolean).join(' · ');
      parts.push(`${i + 1}. 課堂筆記：${label}`);
    });
    if (articleNotes.length) {
      articleNotes.forEach((id, i) => {
        const a = getArticle(id);
        if (a) parts.push(`${classNotes.length + i + 1}. 條文筆記：${laws[a.law].name} ${U.fullLabel(a.key)}`);
      });
    }
    parts.push('');
  }

  const emittedArticles = new Set();
  const emittedWithNote = new Set();

  if (classNotes.length) {
    for (const n of classNotes) {
      const label = [n.week, n.title || '未命名筆記'].filter(Boolean).join(' · ');
      parts.push('---', '', `## ${label}`, '');
      parts.push(deltaToMarkdown(n.delta).trimEnd(), '');
      if (includeLinkedArticles && Array.isArray(n.articleIds) && n.articleIds.length) {
        const arts = n.articleIds.map(getArticle).filter(Boolean);
        const fresh = arts.filter((a) => !emittedArticles.has(a.id));
        if (fresh.length) {
          parts.push('### 相關條文參考', '');
          for (const a of fresh) {
            emittedArticles.add(a.id);
            const aNote = includeLinkedArticleNotes ? articleNoteMap[a.id] : null;
            if (aNote && aNote.delta) emittedWithNote.add(a.id);
            parts.push(buildArticleNoteMd(a, aNote, laws[a.law].name));
          }
        }
      }
    }
  }

  if (articleNotes.length) {
    const pending = articleNotes.filter((id) => {
      const a = getArticle(id);
      if (!a) return false;
      if (emittedWithNote.has(id)) return false;
      if (emittedArticles.has(id) && !(articleNoteMap[id] && articleNoteMap[id].delta)) return false;
      return true;
    });
    if (pending.length) {
      parts.push('---', '', '## 條文筆記', '');
      for (const id of pending) {
        const a = getArticle(id);
        emittedArticles.add(id);
        parts.push(buildArticleNoteMd(a, articleNoteMap[id], laws[a.law].name));
      }
    }
  }

  return parts.join('\n').trimEnd() + '\n';
}

module.exports = { buildHtml, buildMarkdown, buildBundleMarkdown, buildArticleNoteMd, safeName, ensureMdName };
