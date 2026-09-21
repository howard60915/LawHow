// All notes in one place: the left-pane notes list (rail button / ⌘3) and the quick switcher (⌘T).
(function () {
  'use strict';
  const LH = window.LH;
  const U = LH.U;
  let tab = 'article'; // 'article' | 'class'
  let sort = 'recent'; // 'recent' | 'order'

  const fmtDate = (iso) => {
    const d = iso ? new Date(iso) : null;
    return d && !isNaN(d) ? `${d.getMonth() + 1}/${d.getDate()}` : '';
  };
  const snippet = (delta) => LH.editor.plainText(delta).replace(/\s+/g, ' ').trim();
  const weekNo = (w) => {
    const m = /\d+/.exec(w || '');
    return m ? Number(m[0]) : Infinity;
  };
  const byRecent = (x, y) => (y.updatedAt > x.updatedAt ? 1 : y.updatedAt < x.updatedAt ? -1 : 0);

  function articleItems() {
    const out = [];
    for (const [id, n] of Object.entries(LH.state.notes.articles)) {
      const a = LH.getArticle(id);
      if (!a || !LH.hasContent(n.delta)) continue;
      out.push({ type: 'anote', id, num: U.refLabel(id, null), title: LH.articleTitle(id), text: snippet(n.delta), starred: !!n.starred, updatedAt: n.updatedAt || '', pos: (a.law === 'civil' ? 0 : 1e6) + LH.state.orderByLaw[a.law].indexOf(id) });
    }
    return out.sort(sort === 'recent' ? byRecent : (x, y) => x.pos - y.pos);
  }

  function classItems() {
    const out = LH.state.notes.classNotes.map((n) => ({ type: 'cnote', id: n.id, num: n.week || '課堂', title: n.title || '未命名筆記', text: snippet(n.delta), updatedAt: n.updatedAt || '', week: weekNo(n.week), createdAt: n.createdAt || '' }));
    return out.sort(sort === 'recent' ? byRecent : (x, y) => x.week - y.week || (x.createdAt > y.createdAt ? 1 : -1));
  }

  function open(it) {
    if (it.type === 'cnote') LH.notes.setClassNote(it.id);
    else LH.app.selectArticle(it.id, { from: 'notelist' });
  }

  const isCurrent = (it) => (it.type === 'cnote' ? it.id === LH.state.currentClassNoteId : it.id === LH.state.selectedArticleId);

  // ---------- left-pane list ----------
  function count() {
    return articleItems().length + LH.state.notes.classNotes.length;
  }

  function render() {
    const host = document.getElementById('tree-notes');
    if (!host || LH.state.dirMode !== 'notes') return;
    const arts = articleItems();
    const classes = classItems();
    document.getElementById('dir-title').textContent = `筆記 · ${arts.length + classes.length} 則`;
    host.innerHTML = '';
    const tabs = LH.el('div', { class: 'nl-tabs' },
      LH.el('button', { class: tab === 'article' ? 'active' : '', onclick: () => { tab = 'article'; render(); } }, `條文 ${arts.length}`),
      LH.el('button', { class: tab === 'class' ? 'active' : '', onclick: () => { tab = 'class'; render(); } }, `課堂 ${classes.length}`));
    const sortBtn = LH.el('button', { class: 'nl-sort', title: '切換排序', onclick: () => { sort = sort === 'recent' ? 'order' : 'recent'; render(); } },
      sort === 'recent' ? '最近更新' : tab === 'article' ? '依條號' : '依週次');
    host.append(LH.el('div', { class: 'nl-head' }, tabs, sortBtn));
    const list = tab === 'article' ? arts : classes;
    if (!list.length) {
      host.append(LH.el('div', { class: 'tree-empty' }, tab === 'article' ? '還沒有條文筆記。在右上方的條文筆記寫下內容後，會出現在這裡。' : '還沒有課堂筆記。'));
      return;
    }
    for (const it of list) {
      const row = LH.el('div', { class: 'nl-row' + (isCurrent(it) ? ' selected' : ''), title: it.text, onclick: () => open(it) },
        LH.el('span', { class: 'nl-num' }, it.num),
        LH.el('span', { class: 'nl-title' }, it.title, it.starred ? LH.el('i', { class: 'nl-star' }, ' ★') : null),
        LH.el('span', { class: 'nl-date' }, fmtDate(it.updatedAt)),
        LH.el('span', { class: 'nl-text' }, it.text || '（空白）'));
      host.append(row);
    }
  }

  function toggle() {
    LH.state.dirMode = LH.state.dirMode === 'notes' ? 'tree' : 'notes';
    LH.tree.updateHead();
    if (LH.state.dirMode === 'tree' && LH.state.selectedArticleId) LH.tree.reveal(LH.state.selectedArticleId);
  }

  // ---------- quick switcher ----------
  let overlay, input, box, items = [], active = 0;

  function filterItems(q) {
    const ql = q.trim().toLowerCase();
    const hit = (it) => !ql || [it.num, it.title, it.text].join(' ').toLowerCase().includes(ql);
    return [...classItems().filter(hit), ...articleItems().filter(hit)];
  }

  function renderSwitcher() {
    items = filterItems(input.value);
    active = Math.min(active, Math.max(0, items.length - 1));
    document.getElementById('nswitch-count').textContent = `${items.length} 則`;
    box.innerHTML = '';
    if (!items.length) {
      box.append(LH.el('div', { class: 'sr-empty' }, input.value.trim() ? '沒有符合的筆記' : '還沒有任何筆記'));
      return;
    }
    let last = null;
    items.forEach((it, i) => {
      if (it.type !== last) {
        box.append(LH.el('div', { class: 'sr-group' }, it.type === 'cnote' ? '課堂筆記' : '條文筆記'));
        last = it.type;
      }
      const row = LH.el('div', { class: 'sr-item' + (i === active ? ' active' : ''), dataset: { i } },
        LH.el('span', { class: 'sr-num' }, it.num),
        LH.el('span', { class: 'sr-text' }, it.title + (it.starred ? ' ★' : ''), LH.el('span', { class: 'ns-snip' }, it.text ? '　' + it.text : '')),
        LH.el('span', { class: 'sr-path mono' }, fmtDate(it.updatedAt)));
      row.addEventListener('mousedown', (e) => {
        e.preventDefault();
        choose(i);
      });
      box.append(row);
    });
  }

  function setActive(i) {
    if (!items.length) return;
    active = (i + items.length) % items.length;
    box.querySelectorAll('.sr-item').forEach((r) => r.classList.toggle('active', Number(r.dataset.i) === active));
    const row = box.querySelector(`.sr-item[data-i="${active}"]`);
    if (row) row.scrollIntoView({ block: 'nearest' });
  }

  function choose(i) {
    const it = items[i];
    closeSwitcher();
    if (it) open(it);
  }

  async function openSwitcher() {
    if (!overlay.hidden) return closeSwitcher();
    await LH.notes.saveNow();
    input.value = '';
    active = 0;
    overlay.hidden = false;
    renderSwitcher();
    input.focus();
  }

  function closeSwitcher() {
    overlay.hidden = true;
  }

  function init() {
    document.getElementById('rail-notes').addEventListener('click', toggle);
    overlay = document.getElementById('nswitch');
    input = document.getElementById('nswitch-input');
    box = document.getElementById('nswitch-list');
    overlay.addEventListener('mousedown', (e) => {
      if (e.target === overlay) closeSwitcher();
    });
    input.addEventListener('input', () => {
      active = 0;
      renderSwitcher();
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeSwitcher();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActive(active + 1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActive(active - 1);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        choose(active);
      }
    });
    LH.on('notes:changed', render);
  }

  LH.notelist = { init, render, toggle, count, openSwitcher, closeSwitcher };
})();
