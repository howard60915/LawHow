// Middle pane: the selected article.
(function () {
  'use strict';
  const LH = window.LH;
  const U = LH.U;
  let titleTimer = null;

  function crumbs(a) {
    const host = document.getElementById('crumbs');
    host.innerHTML = '';
    host.append(LH.el('span', {}, U.LAW_NAME[a.law]));
    const ids = LH.ancestors(a.id);
    ids.forEach((sid) => {
      const { node } = LH.state.sectionById.get(sid);
      host.append(LH.el('span', {}, '›'));
      host.append(LH.el('span', { class: 'c', onclick: () => revealSection(sid) }, `${node.label} ${node.title}`));
    });
  }

  function revealSection(sid) {
    LH.state.dirMode = 'tree';
    LH.tree.updateHead();
    const row = document.querySelector(`.tr-sec[data-id="${sid}"]`);
    if (row) {
      if (!row.classList.contains('open')) row.click();
      row.scrollIntoView({ block: 'start' });
    }
  }

  function tags(a) {
    const host = document.getElementById('art-tags');
    host.innerHTML = '';
    for (const n of LH.classNotesFor(a.id)) {
      host.append(LH.el('span', { class: 'tag accent', title: '開啟這則課堂筆記', onclick: () => LH.notes.setClassNote(n.id) }, [n.week, n.title || '未命名筆記'].filter(Boolean).join(' · ')));
    }
    const law = LH.state.laws[a.law];
    if (law.revisionDate) host.append(LH.el('span', { class: 'tag' }, `修正 ${law.revisionDate.replace(/-/g, '/')}`));
    if (a.deleted) host.append(LH.el('span', { class: 'tag' }, '已刪除'));
  }

  function body(a) {
    const host = document.getElementById('art-body');
    host.innerHTML = '';
    if (a.deleted) {
      host.append(LH.el('div', { class: 'deleted-body' }, '（刪除）'));
      return;
    }
    const multi = a.paragraphs.length > 1;
    for (const p of a.paragraphs) {
      const row = LH.el('div', { class: 'para' });
      row.append(LH.el('span', { class: 'para-no' }, multi ? U.roman(p.no) : ''));
      const txt = LH.el('div', { class: 'ptext' }, LH.el('p', {}, p.text));
      if (p.items.length) {
        const ul = LH.el('ul', { class: 'items' });
        for (const it of p.items) ul.append(LH.el('li', {}, LH.el('span', { class: 'ino' }, it.no + '、'), LH.el('span', {}, it.text)));
        txt.append(ul);
      }
      row.append(txt);
      host.append(row);
    }
  }

  function chip(id, ctxLaw, manual) {
    const target = LH.getArticle(id);
    if (!target) return null;
    const cross = target.law !== ctxLaw;
    const c = LH.el('span', { class: 'chip' + (cross ? ' cross' : ''), title: target.path.join(' › '), onclick: () => LH.app.selectArticle(id, { from: 'related' }) },
      LH.el('b', {}, U.refLabel(id, ctxLaw)),
      LH.el('span', {}, LH.articleTitle(id) || (target.deleted ? '（刪除）' : target.path[target.path.length - 1] || '')));
    if (manual) {
      c.append(LH.el('span', { class: 'x', title: '移除', onclick: async (e) => {
        e.stopPropagation();
        const rec = await LH.api.article.removeRelated(LH.state.selectedArticleId, id);
        LH.state.notes.articles[LH.state.selectedArticleId] = rec || undefined;
        if (!rec) delete LH.state.notes.articles[LH.state.selectedArticleId];
        related(LH.getArticle(LH.state.selectedArticleId));
        LH.tree.refreshRow(LH.state.selectedArticleId);
      } }, '×'));
    }
    return c;
  }

  function related(a) {
    const host = document.getElementById('related-chips');
    host.innerHTML = '';
    const note = LH.articleNote(a.id);
    const manual = (note && note.related) || [];
    const auto = U.detectRefs(a).filter((id) => LH.getArticle(id) && !manual.includes(id));
    for (const id of manual) {
      const c = chip(id, a.law, true);
      if (c) host.append(c);
    }
    for (const id of auto) {
      const c = chip(id, a.law, false);
      if (c) host.append(c);
    }
    const add = LH.el('span', { class: 'chip add', title: '手動加入相關條文' }, '＋ 加入');
    add.addEventListener('click', () => {
      const inp = LH.el('input', { id: 'related-input', type: 'text', placeholder: '184 或 刑277' });
      add.replaceWith(inp);
      inp.focus();
      const done = () => related(a);
      inp.addEventListener('keydown', async (e) => {
        if (e.key === 'Escape') return done();
        if (e.key !== 'Enter') return;
        const raw = inp.value.trim();
        let law = a.law;
        let rest = raw;
        if (/^(刑|刑法)/.test(raw)) { law = 'criminal'; rest = raw.replace(/^(刑法|刑)/, ''); }
        else if (/^(民|民法)/.test(raw)) { law = 'civil'; rest = raw.replace(/^(民法|民)/, ''); }
        const key = U.normalizeArticleQuery(rest);
        const id = key ? `${law}:${key}` : null;
        if (!id || !LH.getArticle(id)) {
          inp.style.borderColor = '#c0392b';
          return;
        }
        const rec = await LH.api.article.addRelated(a.id, id);
        if (rec && !rec.error) LH.state.notes.articles[a.id] = rec;
        done();
        LH.tree.refreshRow(a.id);
      });
      inp.addEventListener('blur', done);
    });
    host.append(add);
  }

  function starButtons(a) {
    const on = LH.isStarred(a.id);
    document.getElementById('btn-star').classList.toggle('active', on);
    const b2 = document.getElementById('btn-star2');
    b2.classList.toggle('active', on);
    b2.querySelector('span').textContent = on ? '已標記重點' : '考試重點';
  }

  function render(id) {
    const a = LH.getArticle(id);
    const empty = document.getElementById('article-empty');
    const view = document.getElementById('article-view');
    if (!a) {
      empty.hidden = false;
      view.hidden = true;
      return;
    }
    empty.hidden = true;
    view.hidden = false;
    crumbs(a);
    document.getElementById('art-num').textContent = U.shortLabel(a.key);
    titleField(id);
    tags(a);
    body(a);
    starButtons(a);
    related(a);
    const cn = LH.currentClassNote();
    const linkBtn = document.getElementById('btn-link-class');
    linkBtn.disabled = !cn;
    linkBtn.lastChild.textContent = cn && cn.articleIds.includes(id) ? '已在課堂筆記' : '加入課堂筆記';
    document.getElementById('article').scrollTop = 0;
  }

  // Re-render the parts that depend on notes state (title, tags, star, related, link button).
  function refresh() {
    const id = LH.state.selectedArticleId;
    const a = LH.getArticle(id);
    if (!a) return;
    tags(a);
    starButtons(a);
    related(a);
    const cn = LH.currentClassNote();
    const linkBtn = document.getElementById('btn-link-class');
    linkBtn.disabled = !cn;
    linkBtn.lastChild.textContent = cn && cn.articleIds.includes(id) ? '已在課堂筆記' : '加入課堂筆記';
    if (!titleTimer) titleField(id);
  }

  // Title input shows the effective title; a ↺ button appears when the user overrode or cleared the built-in one.
  function titleField(id) {
    const t = document.getElementById('art-title');
    if (document.activeElement !== t) t.value = LH.articleTitle(id);
    t.placeholder = LH.builtinTitle(id) ? '（已清除內建標題）' : '輸入條文標題…';
    document.getElementById('art-title-reset').hidden = !LH.titleIsCustom(id) || !LH.builtinTitle(id);
  }

  async function saveTitle(id, raw) {
    clearTimeout(titleTimer);
    titleTimer = null;
    const val = raw.trim();
    const builtin = LH.builtinTitle(id);
    let patch;
    if (val === '' && builtin) patch = { title: '', titleCleared: true };
    else if (val === builtin) patch = { title: '', titleCleared: false };
    else patch = { title: val, titleCleared: false };
    const rec = await LH.api.article.update(id, patch);
    if (rec) LH.state.notes.articles[id] = rec;
    else delete LH.state.notes.articles[id];
    LH.tree.refreshRow(id);
    if (LH.state.selectedArticleId === id) titleField(id);
  }

  function init() {
    const t = document.getElementById('art-title');
    t.addEventListener('input', () => {
      clearTimeout(titleTimer);
      const id = LH.state.selectedArticleId;
      const val = t.value;
      titleTimer = setTimeout(() => {
        titleTimer = null;
        saveTitle(id, val);
      }, 400);
    });
    t.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === 'Escape') t.blur();
    });
    t.addEventListener('blur', () => {
      if (titleTimer) {
        clearTimeout(titleTimer);
        titleTimer = null;
        saveTitle(LH.state.selectedArticleId, t.value);
      }
    });
    document.getElementById('art-title-reset').addEventListener('click', () => {
      const id = LH.state.selectedArticleId;
      saveTitle(id, LH.builtinTitle(id));
    });
    document.getElementById('btn-star').addEventListener('click', () => LH.app.toggleStar());
    document.getElementById('btn-star2').addEventListener('click', () => LH.app.toggleStar());
    document.getElementById('btn-cite').addEventListener('click', () => LH.notes.cite(LH.state.selectedArticleId));
    document.getElementById('btn-link-class').addEventListener('click', () => LH.notes.linkCurrent());
    document.getElementById('btn-prev').addEventListener('click', () => LH.app.step(-1));
    document.getElementById('btn-next').addEventListener('click', () => LH.app.step(1));
  }

  LH.article = { init, render, refresh };
})();
