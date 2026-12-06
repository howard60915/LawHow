// 法律關係圖 editor: a modal over the app. open(data, onDone) — onDone(newData) is called
// only when the user finishes with a changed diagram; cancelling never calls it.
(function () {
  'use strict';
  const LH = window.LH;
  const D = window.Diagram;
  const PEOPLE = '甲乙丙丁戊己庚辛壬癸';
  const RELATIONS = ['買賣', '贈與', '租賃', '使用借貸', '消費借貸', '委任', '承攬', '僱傭', '保證', '代理', '債權讓與', '讓與', '交付', '移轉所有權', '設定抵押權', '侵權行為', '不當得利', '無因管理', '竊盜', '詐欺', '傷害', '教唆', '幫助'];

  let root, canvas, side, modeBtns;
  let d = null; // working copy
  let origJson = '';
  let done = null;
  let sel = null; // { node: id } | { edge: index }
  let mode = 'move';
  let edgeStyle = 'debt';
  let drag = null; // { id, start: {x,y}, off: {x,y} }
  let link = null; // { from, x, y }

  const $ = (sel, el = root) => el.querySelector(sel);
  const isOpen = () => !!root && !root.hidden;
  const nodeById = (id) => d.nodes.find((n) => n.id === id);
  const occupied = (x, y, except) => d.nodes.some((n) => n.id !== except && n.x === x && n.y === y);

  function build() {
    const el = LH.el;
    modeBtns = ['move', 'link'].map((m) =>
      el('button', { dataset: { mode: m }, title: m === 'move' ? '拖曳節點移動位置' : '從一個節點拖到另一個節點畫出關係（移動模式下按住 ⇧ 拖曳也可以）', onclick: () => setMode(m) }, m === 'move' ? '移動' : '連線'));
    canvas = el('div', { id: 'dgm-canvas' });
    side = el('aside', { id: 'dgm-side' });
    root = el('div', { id: 'dgm', hidden: '' },
      el('div', { id: 'dgm-panel' },
        el('div', { id: 'dgm-head' },
          el('span', { class: 'kicker accent' }, '法律關係圖'),
          el('div', { class: 'dgm-seg' }, ...modeBtns),
          el('button', { class: 'btn', onclick: () => addNode('person') }, '＋ 人'),
          el('button', { class: 'btn', onclick: () => addNode('thing') }, '＋ 物'),
          el('span', { class: 'spacer' }),
          el('button', { class: 'btn btn-secondary', onclick: () => close(false) }, '取消'),
          el('button', { class: 'btn primary', onclick: () => close(true) }, '完成')),
        el('div', { id: 'dgm-body' }, canvas, side),
        el('div', { id: 'dgm-foot' },
          el('span', {}, '雙擊空白處 新增當事人'), el('span', {}, '⇧＋拖曳 連線'), el('span', {}, '⌫ 刪除選取'), el('span', {}, 'esc 完成')),
        el('datalist', { id: 'dgm-relations' }, ...RELATIONS.map((r) => el('option', { value: r })))));
    root.addEventListener('mousedown', (e) => { if (e.target === root) close(true); });
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('dblclick', onDblClick);
    document.addEventListener('keydown', onKey, true);
    document.getElementById('app').append(root);
  }

  function open(data, onDone) {
    if (!root) build();
    d = D.normalize(data);
    origJson = JSON.stringify(d);
    done = onDone;
    sel = null;
    drag = link = null;
    setMode('move');
    root.hidden = false;
    renderSide();
  }

  function close(save) {
    if (!isOpen()) return;
    root.hidden = true;
    const out = D.normalize(d);
    if (save && JSON.stringify(out) !== origJson && done) done(out);
    done = null;
  }

  function setMode(m) {
    mode = m;
    for (const b of modeBtns) b.classList.toggle('active', b.dataset.mode === m);
    canvas.dataset.mode = m;
    render();
  }

  // ---------- canvas ----------
  function render() {
    let svg = D.toSvg(d, { fixed: true, selected: sel || {} });
    if (link) {
      const a = nodeById(link.from);
      const line = `<line class="dg-ghost" x1="${D.PAD + a.x * D.GX}" y1="${D.PAD + a.y * D.GY}" x2="${link.x}" y2="${link.y}"/>`;
      svg = svg.replace('</svg>', line + '</svg>');
    }
    canvas.innerHTML = svg;
  }

  function svgPoint(e) {
    const svg = canvas.querySelector('svg');
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse());
    return { x: p.x, y: p.y };
  }
  const toGrid = (p) => ({ x: (p.x - D.PAD) / D.GX, y: (p.y - D.PAD) / D.GY });
  const clampGrid = (g) => ({ x: Math.min(D.COLS - 1, Math.max(0, g.x)), y: Math.min(D.ROWS - 1, Math.max(0, g.y)) });

  function onDown(e) {
    if (e.button !== 0) return;
    const nodeEl = e.target.closest('[data-node]');
    const edgeEl = e.target.closest('[data-edge]');
    const p = svgPoint(e);
    if (nodeEl) {
      const n = nodeById(nodeEl.dataset.node);
      canvas.setPointerCapture(e.pointerId);
      if (mode === 'link' || e.shiftKey) {
        link = { from: n.id, x: p.x, y: p.y };
      } else {
        const g = toGrid(p);
        drag = { id: n.id, start: { x: n.x, y: n.y }, off: { x: g.x - n.x, y: g.y - n.y } };
      }
      select({ node: n.id });
    } else if (edgeEl) {
      select({ edge: Number(edgeEl.dataset.edge) });
    } else {
      select(null);
    }
  }

  function onMove(e) {
    if (drag) {
      const n = nodeById(drag.id);
      const g = clampGrid(toGrid(svgPoint(e)));
      n.x = g.x - drag.off.x;
      n.y = g.y - drag.off.y;
      render();
    } else if (link) {
      Object.assign(link, svgPoint(e));
      render();
    }
  }

  function onUp(e) {
    if (drag) {
      const n = nodeById(drag.id);
      const g = clampGrid({ x: Math.round(n.x), y: Math.round(n.y) });
      Object.assign(n, occupied(g.x, g.y, n.id) ? drag.start : g);
      drag = null;
      render();
    } else if (link) {
      const hit = document.elementFromPoint(e.clientX, e.clientY);
      const target = hit && hit.closest('#dgm-canvas [data-node]');
      const from = link.from;
      link = null;
      if (target && target.dataset.node !== from) {
        d.edges.push({ from, to: target.dataset.node, label: '', ref: '', style: edgeStyle });
        select({ edge: d.edges.length - 1 });
        focusSide('.dgm-rel');
      } else render();
    }
  }

  function onDblClick(e) {
    if (e.target.closest('[data-node], [data-edge]')) return;
    const g = clampGrid(toGrid(svgPoint(e)));
    addNode('person', { x: Math.round(g.x), y: Math.round(g.y) });
  }

  function freeCell() {
    // fill from the middle row outward, left to right — the usual 甲 左、乙 右 layout
    const rows = [2, 1, 3, 0, 4];
    for (const y of rows) for (let x = 1; x < D.COLS - 1; x++) if (!occupied(x, y)) return { x, y };
    for (const y of rows) for (let x = 0; x < D.COLS; x++) if (!occupied(x, y)) return { x, y };
    return null;
  }

  function addNode(kind, at) {
    const cell = at && !occupied(at.x, at.y) ? at : freeCell();
    if (!cell) return;
    const used = new Set(d.nodes.map((n) => n.label));
    const pool = kind === 'person' ? [...PEOPLE] : [...'ABCDEFGHIJ'].map((c) => c + '物');
    const label = pool.find((l) => !used.has(l)) || '';
    let k = d.nodes.length + 1;
    while (nodeById('n' + k)) k++;
    d.nodes.push({ id: 'n' + k, label, kind, x: cell.x, y: cell.y });
    select({ node: 'n' + k });
    focusSide('.dgm-name');
  }

  function deleteSelected() {
    if (!sel) return;
    if (sel.node) {
      d.nodes = d.nodes.filter((n) => n.id !== sel.node);
      d.edges = d.edges.filter((e) => e.from !== sel.node && e.to !== sel.node);
    } else {
      d.edges.splice(sel.edge, 1);
    }
    select(null);
  }

  function select(s) {
    sel = s;
    render();
    renderSide();
  }

  function onKey(e) {
    if (!isOpen()) return;
    const typing = e.target.closest && e.target.closest('input, textarea');
    if (e.key === 'Escape') {
      e.preventDefault();
      if (typing) e.target.blur();
      else close(true);
    } else if ((e.key === 'Backspace' || e.key === 'Delete') && !typing) {
      e.preventDefault();
      deleteSelected();
    } else if (e.key === 'Enter' && typing) {
      e.target.blur();
    } else return;
    e.stopPropagation();
  }

  // ---------- side panel ----------
  function focusSide(q) {
    const inp = side.querySelector(q);
    if (inp) inp.select();
  }

  function seg(options, value, onPick) {
    const wrap = LH.el('div', { class: 'dgm-seg' });
    for (const [v, label] of options) {
      wrap.append(LH.el('button', { class: v === value ? 'active' : '', onclick: () => onPick(v) }, label));
    }
    return wrap;
  }

  function field(label, ...ctrl) {
    return LH.el('div', { class: 'dgm-field' }, LH.el('span', { class: 'kicker' }, label), ...ctrl);
  }

  function renderSide() {
    const el = LH.el;
    side.innerHTML = '';
    if (sel && sel.node) {
      const n = nodeById(sel.node);
      side.append(
        el('div', { class: 'dgm-title' }, n.kind === 'person' ? '當事人' : '標的物'),
        field('名稱', el('input', { class: 'dgm-name', type: 'text', value: n.label, spellcheck: 'false', placeholder: '甲、A車…', oninput: (e) => { n.label = e.target.value.trim(); render(); } })),
        field('類型', seg([['person', '人'], ['thing', '物']], n.kind, (k) => { n.kind = k; select(sel); })),
        el('button', { class: 'btn btn-secondary danger', onclick: deleteSelected }, '刪除節點'));
    } else if (sel && sel.edge != null) {
      const e = d.edges[sel.edge];
      const name = (id) => nodeById(id).label || '？';
      const refInfo = el('div', { class: 'dgm-refinfo' });
      const showRef = () => {
        refInfo.textContent = e.ref ? LH.articleTitle(e.ref) || LH.U.refLabel(e.ref, null) : '可留空';
      };
      showRef();
      const refInput = el('input', {
        class: 'dgm-ref', type: 'text', spellcheck: 'false', placeholder: '348、刑277…', value: e.ref ? LH.U.refLabel(e.ref, null) : '',
        oninput: (ev) => {
          const raw = ev.target.value.trim();
          const id = raw ? LH.U.parseRefInput(raw, LH.state.currentLaw) : '';
          const ok = !raw || (id && LH.getArticle(id));
          ev.target.classList.toggle('bad', !ok);
          e.ref = ok ? id : '';
          showRef();
          render();
        },
      });
      side.append(
        el('div', { class: 'dgm-title' }, `${name(e.from)} → ${name(e.to)}`),
        field('法律關係', el('input', { class: 'dgm-rel', type: 'text', list: 'dgm-relations', value: e.label, spellcheck: 'false', placeholder: '買賣、讓與…', oninput: (ev) => { e.label = ev.target.value.trim(); render(); } })),
        field('條號', refInput, refInfo),
        field('線型', seg(Object.entries(D.STYLES).map(([k, s]) => [k, s.name]), e.style, (k) => { e.style = edgeStyle = k; select(sel); })),
        el('div', { class: 'dgm-row' },
          el('button', { class: 'btn btn-secondary', onclick: () => { [e.from, e.to] = [e.to, e.from]; select(sel); } }, '⇄ 反轉方向'),
          el('button', { class: 'btn btn-secondary danger', onclick: deleteSelected }, '刪除')));
    } else {
      side.append(
        el('div', { class: 'dgm-title' }, '怎麼畫'),
        el('ol', { class: 'dgm-help' },
          el('li', {}, '「＋ 人」「＋ 物」或雙擊空白處，新增甲、乙、A車。'),
          el('li', {}, '切到「連線」，從甲拖到乙，畫出一條關係。'),
          el('li', {}, '點選箭頭，填上法律關係與條號；條號在筆記裡點一下就能跳到該條。')),
        el('div', { class: 'dgm-title' }, '線型'),
        el('ul', { class: 'dgm-legend' },
          ...Object.entries(D.STYLES).map(([k, s]) => el('li', { class: k }, el('i'), s.name))));
    }
  }

  LH.diagram = { open, close, isOpen };
})();
