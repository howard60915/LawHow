// 法律關係圖 editor: a modal over the app. open(data, onDone) — onDone(newData) is called
// only when the user finishes with a changed diagram; cancelling never calls it.
(function () {
  'use strict';
  const LH = window.LH;
  const D = window.Diagram;
  const PEOPLE = '甲乙丙丁戊己庚辛壬癸';
  const RELATIONS = ['買賣', '贈與', '租賃', '使用借貸', '消費借貸', '委任', '承攬', '僱傭', '保證', '代理', '債權讓與', '讓與', '交付', '移轉所有權', '設定抵押權', '侵權行為', '不當得利', '無因管理', '竊盜', '詐欺', '傷害', '教唆', '幫助', '所有', '父母', '配偶', '法定代理人', '繼承人'];

  let root, canvas, side, line, lineMsg;
  let d = null; // working copy
  let origJson = '';
  let done = null;
  let sel = null; // { node: id } | { edge: index }
  const history = []; // quick-input lines, recalled with ↑ ↓
  let histAt = 0;
  let drag = null; // { id, start: {x,y}, off: {x,y} }
  let link = null; // { from, x, y }

  const $ = (sel, el = root) => el.querySelector(sel);
  const isOpen = () => !!root && !root.hidden;
  const nodeById = (id) => d.nodes.find((n) => n.id === id);
  const occupied = (x, y, except) => D.occupied(d, x, y, except);

  function build() {
    const el = LH.el;
    line = el('input', { id: 'dgm-line', type: 'text', spellcheck: 'false', autocomplete: 'off', placeholder: '甲 買賣 §348 → 乙　（Enter 加入）', oninput: () => setLineError('') });
    line.addEventListener('keydown', onLineKey);
    lineMsg = el('span', { class: 'dgm-msg' });
    const marks = el('div', { class: 'dgm-seg dgm-marks' }, ...Object.entries(D.STATUSES).map(([k, s]) =>
      el('button', { class: k, title: `插入 ${s.mark}（${s.name}）`, onclick: () => insertMark(s.mark) }, s.mark)));
    marks.addEventListener('mousedown', (e) => e.preventDefault()); // keep the text cursor where it is
    canvas = el('div', { id: 'dgm-canvas' });
    side = el('aside', { id: 'dgm-side' });
    root = el('div', { id: 'dgm', hidden: '' },
      el('div', { id: 'dgm-panel' },
        el('div', { id: 'dgm-head' },
          el('span', { class: 'kicker accent' }, '法律關係圖'),
          el('button', { class: 'btn', onclick: () => addNode('person') }, '＋ 人'),
          el('button', { class: 'btn', onclick: () => addNode('thing') }, '＋ 物'),
          el('span', { class: 'spacer' }),
          el('button', { class: 'btn btn-secondary', onclick: () => close(false) }, '取消'),
          el('button', { class: 'btn primary', onclick: () => close(true) }, '完成')),
        el('div', { id: 'dgm-quick' }, line, marks, lineMsg),
        el('div', { id: 'dgm-body' }, canvas, side),
        el('div', { id: 'dgm-foot' },
          el('span', {}, '雙擊空白處 新增當事人'), el('span', {}, '從節點右側圓點拖曳 連線'), el('span', {}, '拖到空白處 新增並連線'), el('span', {}, '⌫ 刪除選取'), el('span', {}, 'esc 完成')),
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
    line.value = '';
    setLineError('');
    root.hidden = false;
    render();
    renderSide();
    line.focus();
  }

  function close(save) {
    if (!isOpen()) return;
    root.hidden = true;
    const out = D.normalize(d);
    if (save && JSON.stringify(out) !== origJson && done) done(out);
    done = null;
  }

  // ---------- quick input ----------
  function setLineError(msg) {
    line.classList.toggle('bad', !!msg);
    lineMsg.textContent = msg;
  }

  // Types a status mark at the text cursor: in the 要件 field when that is focused, else the line.
  function insertMark(mark) {
    if (!document.activeElement.matches('.dgm-note')) line.focus();
    document.execCommand('insertText', false, mark); // fires input and can be undone with ⌘Z
  }

  function submitLine() {
    const text = line.value.trim();
    if (!text) return;
    const p = D.parseLine(text, LH.state.currentLaw);
    if (p.error) return setLineError(p.error);
    if (p.ref && !LH.getArticle(p.ref)) return setLineError(`找不到 ${LH.U.refLabel(p.ref, null)}`);
    const added = D.addRelation(d, p);
    if (!added) return setLineError('格子滿了，先刪掉一些節點');
    history.push(text);
    histAt = history.length;
    line.value = '';
    setLineError('');
    select({ edge: added[added.length - 1] });
  }

  function onLineKey(e) {
    if (e.isComposing) return; // Enter that picks an IME candidate is not a submit
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      submitLine();
    } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && history.length) {
      e.preventDefault();
      histAt = Math.min(history.length, Math.max(0, histAt + (e.key === 'ArrowUp' ? -1 : 1)));
      line.value = history[histAt] || '';
      setLineError('');
    }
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
    const handle = e.target.closest('[data-handle]');
    const edgeEl = e.target.closest('[data-edge]');
    const p = svgPoint(e);
    if (nodeEl) {
      const n = nodeById(nodeEl.dataset.node);
      canvas.setPointerCapture(e.pointerId);
      if (handle || e.shiftKey) {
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
      // dropped on blank space: a new party there, linked
      const to = target ? target.dataset.node : dropNode(e);
      if (to && to !== from) {
        d.edges.push({ from, to, label: '', ref: '', style: 'debt', dir: 'to', line: '', status: '', note: '' });
        select({ edge: d.edges.length - 1 });
        focusSide('.dgm-rel');
      } else render();
    }
  }

  function dropNode(e) {
    const g = clampGrid(toGrid(svgPoint(e)));
    const cell = { x: Math.round(g.x), y: Math.round(g.y) };
    if (occupied(cell.x, cell.y)) return null;
    return newNode('person', cell).id;
  }

  function onDblClick(e) {
    if (e.target.closest('[data-node], [data-edge]')) return;
    const g = clampGrid(toGrid(svgPoint(e)));
    addNode('person', { x: Math.round(g.x), y: Math.round(g.y) });
  }

  // A node with the next unused default name (甲、乙… / A物、B物…). null when the grid is full.
  function newNode(kind, at) {
    const used = new Set(d.nodes.map((n) => n.label));
    const pool = kind === 'person' ? [...PEOPLE] : [...'ABCDEFGHIJ'].map((c) => c + '物');
    return D.addNode(d, pool.find((l) => !used.has(l)) || '', kind, at);
  }

  function addNode(kind, at) {
    const n = newNode(kind, at);
    if (!n) return;
    select({ node: n.id });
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
    if (!isOpen() || e.isComposing) return;
    const typing = e.target.closest && e.target.closest('input, textarea');
    if (e.key === 'Escape') {
      e.preventDefault();
      if (typing) e.target.blur();
      else close(true);
    } else if ((e.key === 'Backspace' || e.key === 'Delete') && !typing) {
      e.preventDefault();
      deleteSelected();
    } else if (e.key === 'Enter' && typing && e.target.tagName === 'INPUT' && e.target !== line) { // quick input submits; textarea takes newlines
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
        el('div', { class: 'dgm-title' }, `${name(e.from)} ${D.DIRS[e.dir]} ${name(e.to)}`),
        field('法律關係', el('input', { class: 'dgm-rel', type: 'text', list: 'dgm-relations', value: e.label, spellcheck: 'false', placeholder: '買賣、讓與…', oninput: (ev) => { e.label = ev.target.value.trim(); render(); } })),
        field('條號', refInput, refInfo),
        field(e.status ? `效力：${D.STATUSES[e.status].name}` : '效力', seg([['', '無'], ...Object.entries(D.STATUSES).map(([k, s]) => [k, s.mark])], e.status, (k) => { e.status = k; select(sel); })),
        field('線型', seg(Object.entries(D.STYLES).map(([k, s]) => [k, s.name]), e.style, (k) => { e.style = k; e.dir = D.STYLES[k].dir || e.dir; select(sel); })),
        field('方向', seg([['to', '→ 單向'], ['none', '— 無箭頭'], ['meet', '→← 合意']], e.dir, (k) => { e.dir = k; select(sel); })),
        field('線條', seg([['', '依線型'], ['solid', '實線'], ['dashed', '虛線'], ['dotted', '點線']], e.line, (k) => { e.line = k; select(sel); })),
        field('要件／註記', el('textarea', { class: 'dgm-note', rows: 3, spellcheck: 'false', placeholder: '代理權、意思表示、本人名義\n（一行一項，或用、分隔）', oninput: (ev) => { e.note = ev.target.value.split(/[、，,\n]/).map((x) => x.trim()).filter(Boolean).join('、'); render(); } }, e.note.split('、').join('\n'))),
        el('div', { class: 'dgm-row' },
          el('button', { class: 'btn btn-secondary', onclick: () => { [e.from, e.to] = [e.to, e.from]; select(sel); } }, '⇄ 反轉方向'),
          el('button', { class: 'btn btn-secondary danger', onclick: deleteSelected }, '刪除')));
    } else {
      side.append(
        el('div', { class: 'dgm-title' }, '怎麼畫'),
        el('ol', { class: 'dgm-help' },
          el('li', {}, '在上方輸入「甲 買賣 §348 → 乙」按 Enter，沒有的節點會自動建立。'),
          el('li', {}, '箭頭：→ 單向、— 無箭頭（契約）、→← 合意；加「虛線」「點線」改線條；「：」後面寫要件，例如「丙 代理 §103 → 乙 ：代理權、意思表示、本人名義」。'),
          el('li', {}, '一對多用「、」：「乙、丙 價金 → 甲」。所有權、身分關係：「甲 所有 — A地」。'),
          el('li', {}, '輸入列右邊的 ✔ ✖ ？ △ 點一下就插入，標示這條關係的效力；寫在「：」後面則是標示個別要件。'),
          el('li', {}, '或從節點右側的圓點拖到另一個節點；拖到空白處會新增一個當事人。'),
          el('li', {}, '點選箭頭可以改法律關係、條號與線型；條號在筆記裡點一下就能跳到該條。')),
        el('div', { class: 'dgm-title' }, '線型'),
        el('ul', { class: 'dgm-legend' },
          ...Object.entries(D.STYLES).map(([k, s]) => el('li', { class: k }, el('i'), s.name))));
    }
  }

  LH.diagram = { open, close, isOpen };
})();
