// Left pane: law tree (collapsible sections + article rows) and the starred list.
// The third mode, the notes list, lives in notelist.js.
(function () {
  'use strict';
  const LH = window.LH;
  const U = LH.U;
  const CHEVRON = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>';
  const rows = new Map(); // articleId → row element (tree)

  function articleRow(id, lvl, withLaw) {
    const a = LH.getArticle(id);
    const row = LH.el('div', { class: 'tr tr-art' + (a.deleted ? ' deleted' : ''), dataset: { id }, style: `--lvl:${lvl}` });
    const num = LH.el('span', { class: 'tr-num' }, (withLaw ? U.LAW_SHORT[a.law] + ' ' : '') + U.shortLabel(a.key));
    const title = LH.el('span', { class: 'tr-title' });
    const flags = LH.el('span', { class: 'tr-flags' }, LH.el('i', { class: 'dot' }), LH.el('i', { class: 'star' }, '★'));
    row.append(num, title, flags);
    applyFlags(row, id);
    return row;
  }

  function applyFlags(row, id) {
    row.classList.toggle('has-note', LH.hasNote(id));
    row.classList.toggle('starred', LH.isStarred(id));
    row.classList.toggle('selected', LH.state.selectedArticleId === id);
    const t = LH.articleTitle(id);
    const el = row.querySelector('.tr-title');
    el.textContent = t;
    el.title = t;
  }

  function sectionRow(node, lvl) {
    const open = LH.state.expanded.has(node.id);
    const row = LH.el('div', { class: 'tr tr-sec' + (open ? ' open' : ''), dataset: { id: node.id }, style: `--lvl:${lvl}`, html: CHEVRON });
    row.append(LH.el('span', { class: 'tr-label' }, `${node.label} ${node.title}`));
    const kids = LH.el('div', { class: 'tr-children' });
    if (!open) kids.hidden = true;
    for (const c of node.children) {
      if (c.kind === 'section') kids.append(...sectionRow(c, lvl + 1));
      else {
        const r = articleRow(c.id, lvl + 1, false);
        rows.set(c.id, r);
        kids.append(r);
      }
    }
    return [row, kids];
  }

  function renderLaw(lawId) {
    const host = document.getElementById(`tree-${lawId}`);
    host.innerHTML = '';
    const frag = document.createDocumentFragment();
    for (const n of LH.state.laws[lawId].tree) {
      if (n.kind === 'section') frag.append(...sectionRow(n, 0));
      else {
        const r = articleRow(n.id, 0, false);
        rows.set(n.id, r);
        frag.append(r);
      }
    }
    host.append(frag);
  }

  function renderStarred() {
    const host = document.getElementById('tree-starred');
    host.innerHTML = '';
    let any = false;
    for (const lawId of ['civil', 'criminal']) {
      const ids = LH.state.orderByLaw[lawId].filter((id) => LH.isStarred(id));
      if (!ids.length) continue;
      any = true;
      host.append(LH.el('div', { class: 'tree-law-head' }, `${U.LAW_NAME[lawId]} · ${ids.length} 條`));
      for (const id of ids) host.append(articleRow(id, 0, false));
    }
    if (!any) host.append(LH.el('div', { class: 'tree-empty' }, '尚未標記任何考試重點。在條文頁按星號即可加入。'));
  }

  function renderAll() {
    rows.clear();
    // default: 編 expanded on first run
    if (LH.state.expanded.size === 0) {
      for (const lawId of ['civil', 'criminal']) for (const n of LH.state.laws[lawId].tree) if (n.kind === 'section') LH.state.expanded.add(n.id);
    }
    renderLaw('civil');
    renderLaw('criminal');
    updateHead();
  }

  function updateHead() {
    const s = LH.state;
    const title = document.getElementById('dir-title');
    if (s.dirMode === 'starred') title.textContent = '考試重點';
    else if (s.dirMode === 'notes') title.textContent = '筆記';
    else title.textContent = `${U.LAW_NAME[s.currentLaw]} · ${s.laws[s.currentLaw].articles[s.laws[s.currentLaw].articles.length - 1].number} 條`;
    document.getElementById('tree-civil').hidden = !(s.dirMode === 'tree' && s.currentLaw === 'civil');
    document.getElementById('tree-criminal').hidden = !(s.dirMode === 'tree' && s.currentLaw === 'criminal');
    document.getElementById('tree-starred').hidden = s.dirMode !== 'starred';
    document.getElementById('tree-notes').hidden = s.dirMode !== 'notes';
    document.getElementById('dir-tools').hidden = s.dirMode === 'notes';
    document.getElementById('rail-star').classList.toggle('active', s.dirMode === 'starred');
    document.getElementById('rail-notes').classList.toggle('active', s.dirMode === 'notes');
    document.querySelectorAll('#dir-law-menu button').forEach((b) => b.classList.toggle('active', b.dataset.law === s.currentLaw));
    if (s.dirMode === 'starred') renderStarred();
    if (s.dirMode === 'notes') LH.notelist.render();
  }

  function toggleSection(row, force) {
    const id = row.dataset.id;
    const open = force != null ? force : !row.classList.contains('open');
    row.classList.toggle('open', open);
    row.nextElementSibling.hidden = !open;
    if (open) LH.state.expanded.add(id);
    else LH.state.expanded.delete(id);
    persistExpanded();
  }

  let persistTimer = null;
  function persistExpanded() {
    clearTimeout(persistTimer);
    persistTimer = setTimeout(() => LH.api.ui.set({ expanded: [...LH.state.expanded] }), 400);
  }

  function setAll(open) {
    const host = document.getElementById(`tree-${LH.state.currentLaw}`);
    host.querySelectorAll('.tr-sec').forEach((row) => {
      row.classList.toggle('open', open);
      row.nextElementSibling.hidden = !open;
      if (open) LH.state.expanded.add(row.dataset.id);
      else LH.state.expanded.delete(row.dataset.id);
    });
    if (!open) {
      // keep 編 visible
      host.querySelectorAll('.tr-sec[style="--lvl:0"]').forEach((row) => toggleSection(row, true));
    }
    persistExpanded();
  }

  function reveal(id) {
    const a = LH.getArticle(id);
    if (!a) return;
    if (LH.state.dirMode === 'tree') {
      for (const sid of LH.ancestors(id)) {
        const row = document.querySelector(`#tree-${a.law} .tr-sec[data-id="${sid}"]`);
        if (row && !row.classList.contains('open')) toggleSection(row, true);
      }
    }
    setSelected(id);
    if (LH.state.dirMode === 'notes') return LH.notelist.render();
    const host = LH.state.dirMode === 'starred' ? document.getElementById('tree-starred') : document.getElementById(`tree-${a.law}`);
    const row = host.querySelector(`.tr-art[data-id="${id}"]`);
    if (row) row.scrollIntoView({ block: 'nearest' });
  }

  function setSelected(id) {
    document.querySelectorAll('.tr-art.selected').forEach((r) => r.classList.remove('selected'));
    document.querySelectorAll(`.tr-art[data-id="${id}"]`).forEach((r) => r.classList.add('selected'));
  }

  function refreshRow(id) {
    document.querySelectorAll(`.tr-art[data-id="${id}"]`).forEach((r) => applyFlags(r, id));
    if (LH.state.dirMode === 'starred') renderStarred();
  }

  function refreshAll() {
    for (const [id, r] of rows) applyFlags(r, id);
    if (LH.state.dirMode === 'starred') renderStarred();
  }

  function init() {
    document.getElementById('dir-body').addEventListener('click', (e) => {
      const sec = e.target.closest('.tr-sec');
      if (sec) return toggleSection(sec);
      const art = e.target.closest('.tr-art');
      if (art) LH.app.selectArticle(art.dataset.id, { from: 'tree' });
    });
    document.getElementById('dir-expand').addEventListener('click', () => setAll(true));
    document.getElementById('dir-collapse').addEventListener('click', () => setAll(false));
    const menu = document.getElementById('dir-law-menu');
    document.getElementById('dir-switch').addEventListener('click', (e) => {
      e.stopPropagation();
      menu.hidden = !menu.hidden;
    });
    menu.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-law]');
      if (!b) return;
      menu.hidden = true;
      LH.state.dirMode = 'tree';
      LH.app.switchLaw(b.dataset.law);
    });
    document.addEventListener('click', () => {
      menu.hidden = true;
    });
    document.getElementById('rail-star').addEventListener('click', () => {
      LH.state.dirMode = LH.state.dirMode === 'starred' ? 'tree' : 'starred';
      updateHead();
      if (LH.state.selectedArticleId) reveal(LH.state.selectedArticleId);
    });
  }

  LH.tree = { init, renderAll, updateHead, reveal, setSelected, refreshRow, refreshAll };
})();
