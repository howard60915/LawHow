// Global search (⌘K): article numbers, article text, article notes, class notes.
(function () {
  'use strict';
  const LH = window.LH;
  const U = LH.U;
  let input, box, timer, items = [], active = -1;

  function lawsInOrder() {
    const cur = LH.state.currentLaw;
    return cur === 'civil' ? ['civil', 'criminal'] : ['criminal', 'civil'];
  }

  function snippet(text, q, width) {
    text = text.replace(/\n/g, ' '); const i = text.indexOf(q);
    if (i < 0) return text.slice(0, width);
    const start = Math.max(0, i - Math.floor(width / 3));
    return (start > 0 ? '…' : '') + text.slice(start, start + width);
  }

  function search(qRaw) {
    const q = qRaw.trim();
    const out = [];
    if (!q) return out;
    const key = U.normalizeArticleQuery(q);
    if (key) {
      for (const lawId of lawsInOrder()) {
        for (const id of LH.state.orderByLaw[lawId]) {
          const a = LH.getArticle(id);
          if (a.key === key || a.key.startsWith(key + '-') || (a.key.startsWith(key) && out.length < 8)) {
            out.push({ type: 'article', id, num: U.LAW_SHORT[lawId] + ' ' + U.shortLabel(a.key), text: LH.articleTitle(id) || a.paragraphs[0].text, path: a.path[a.path.length - 1] || '' });
          }
          if (out.length >= 20) break;
        }
      }
      // exact matches first
      out.sort((x, y) => (LH.getArticle(y.id).key === key) - (LH.getArticle(x.id).key === key));
      return out;
    }
    const ql = q.toLowerCase();
    for (const lawId of lawsInOrder()) {
      let n = 0;
      for (const id of LH.state.orderByLaw[lawId]) {
        const a = LH.getArticle(id);
        const t = LH.articleTitle(id);
        if (a.searchText.includes(q) || a.pathText.includes(q) || (t && t.includes(q))) {
          out.push({ type: 'article', id, num: U.LAW_SHORT[lawId] + ' ' + U.shortLabel(a.key), text: t && t.includes(q) ? t : snippet(a.searchText, q, 40), path: a.path[a.path.length - 1] || '' });
          if (++n >= 15) break;
        }
      }
    }
    for (const [id, n] of Object.entries(LH.state.notes.articles)) {
      const text = LH.editor.plainText(n.delta);
      if (text.toLowerCase().includes(ql) && LH.getArticle(id)) {
        out.push({ type: 'anote', id, num: U.refLabel(id, null), text: snippet(text, q, 40), path: '條文筆記' });
      }
    }
    for (const n of LH.state.notes.classNotes) {
      const text = [n.week, n.title, LH.editor.plainText(n.delta)].join(' ');
      if (text.toLowerCase().includes(ql)) {
        out.push({ type: 'cnote', id: n.id, num: n.week || '課堂', text: (n.title || '未命名筆記') + '　' + snippet(LH.editor.plainText(n.delta), q, 30), path: '課堂筆記' });
      }
    }
    return out;
  }

  function render() {
    box.innerHTML = '';
    active = -1;
    if (!items.length) {
      box.append(LH.el('div', { class: 'sr-empty' }, input.value.trim() ? '沒有符合的結果' : '輸入條號（如 184、15-1）或關鍵字'));
      box.hidden = false;
      return;
    }
    let lastType = null;
    items.forEach((it, i) => {
      if (it.type !== lastType) {
        box.append(LH.el('div', { class: 'sr-group' }, it.type === 'article' ? '法條' : it.type === 'anote' ? '條文筆記' : '課堂筆記'));
        lastType = it.type;
      }
      const row = LH.el('div', { class: 'sr-item', dataset: { i } },
        LH.el('span', { class: 'sr-num' }, it.num),
        LH.el('span', { class: 'sr-text' }, it.text),
        LH.el('span', { class: 'sr-path' }, it.path));
      row.addEventListener('mousedown', (e) => {
        e.preventDefault();
        choose(i);
      });
      box.append(row);
    });
    box.hidden = false;
  }

  function choose(i) {
    const it = items[i];
    if (!it) return;
    input.value = '';
    close();
    if (it.type === 'cnote') LH.notes.setClassNote(it.id);
    else LH.app.selectArticle(it.id, { from: 'search' });
  }

  function setActive(i) {
    const rows = box.querySelectorAll('.sr-item');
    if (!rows.length) return;
    active = (i + rows.length) % rows.length;
    rows.forEach((r, k) => r.classList.toggle('active', k === active));
    rows[active].scrollIntoView({ block: 'nearest' });
  }

  function close() {
    box.hidden = true;
    input.blur();
  }

  function init() {
    input = document.getElementById('global-search');
    box = document.getElementById('search-results');
    input.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        items = search(input.value);
        render();
      }, 120);
    });
    input.addEventListener('focus', () => {
      items = search(input.value);
      render();
    });
    input.addEventListener('blur', () => setTimeout(() => (box.hidden = true), 150));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        input.value = '';
        close();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActive(active + 1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActive(active - 1);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        choose(active >= 0 ? active : 0);
      }
    });
  }

  function focus() {
    input.focus();
    input.select();
  }

  LH.search = { init, focus, close };
})();
