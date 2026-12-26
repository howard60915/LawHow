// 法律關係圖: data model, SVG rendering and plain-text rendering. No DOM.
// Shared by the renderer (Quill embed + editor) and main (Markdown export).
//
// data = { nodes: [{ id, label, kind: 'person'|'thing', x, y }],   x/y are grid cells
//          edges: [{ from, to, label, ref: 'civil:348'|'', style: 'debt'|'real'|'tort'|'agency'|'static',
//                    dir: 'to'|'none'|'meet',   → / 契約線（無箭頭）/ 合意（相向箭頭）
//                    line: ''|'solid'|'dashed'|'dotted',   '' = the style's own line
//                    status: ''|'valid'|'void'|'pending'|'voidable',   效力狀態 ✔ ✖ ？ △
//                    note: '代理權、意思表示、本人名義' }] }   要件／註記, items split on 、，, or newline
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./law-utils'));
  else root.Diagram = factory(root.LawUtils);
})(typeof self !== 'undefined' ? self : this, function (U) {
  'use strict';

  const GX = 120; // grid cell width
  const GY = 90; // grid cell height
  const PAD = 60; // canvas padding around the grid
  const COLS = 7;
  const ROWS = 5;
  const FONT = 14;
  const EDGE_FONT = 12;
  const NOTE_FONT = 11;
  const STYLES = {
    debt: { name: '債之關係', short: '債', stroke: '#416180', dash: '' },
    real: { name: '物權變動', short: '物權', stroke: '#416180', dash: '6 4' },
    tort: { name: '侵權／犯罪', short: '侵權', stroke: '#c0392b', dash: '' },
    agency: { name: '代理／授權', short: '代理', stroke: '#416180', dash: '1.5 4' },
    // a standing state, not something one party does to another, hence no arrow
    static: { name: '靜態（所有／身分）', short: '靜態', stroke: '#8a8a90', dash: '', dir: 'none' },
  };
  const STATUSES = {
    valid: { mark: '✔', name: '有效／成立', color: '#2e8b57', opacity: 1 },
    void: { mark: '✖', name: '無效／不成立', color: '#c0392b', opacity: 0.4 },
    pending: { mark: '？', name: '效力未定', color: '#b7791f', opacity: 1 },
    voidable: { mark: '△', name: '得撤銷', color: '#b7791f', opacity: 1 },
  };
  // Every character read as a status, including look-alikes typed from other sources.
  const MARKS = { '✔': 'valid', '✓': 'valid', '✅': 'valid', '✖': 'void', '✘': 'void', '✗': 'void', '❌': 'void', '？': 'pending', '?': 'pending', '△': 'voidable' };
  const MARK_RE = /[✔✓✅✖✘✗❌？?△]\uFE0F?/gu;
  const LINES = { solid: '', dashed: '6 4', dotted: '1.5 4' };
  const LINE_WORDS = { 實線: 'solid', 虛線: 'dashed', 點線: 'dotted' };
  const DIRS = { to: '→', none: '—', meet: '→←' };

  // Relation words → line style; first matching style wins. Anything else is 債, unless the
  // article cited is in 刑法 (then it is 侵權／犯罪).
  const STYLE_WORDS = {
    tort: /侵權|竊盜|詐欺|傷害|殺人|毀損|侵占|背信|搶奪|強盜|恐嚇|教唆|幫助/,
    real: /讓與|交付|移轉|抵押|質權|物權/,
    // before agency (法定代理人 is a status); 所有 only as the whole word, not 返還所有物
    static: /^(所有|所有權|所有權人|擁有|共有|父|母|子|女)$|父母|父子|父女|母子|母女|子女|配偶|夫妻|繼承|法定代理|監護|身分/,
    agency: /代理|授權/,
  };
  // A name ending like this is a thing (A車、房屋、土地); everything else is a person.
  const THING_RE = /(物|車|屋|房|地|錶|畫|貨|機|款|債權|股份|槍|刀|錢|印章|文件|契約書)$/;
  // Tried in order, so →← is not read as →, and --> is not read as --.
  const ARROWS = [
    ['meet', /\s*(?:→\s*←|[>＞]\s*[<＜])\s*/], // →←  ><
    ['to', /\s*(?:→|[-－]*[>＞])\s*/], // →  ->  >
    ['none', /\s*(?:—+|─+|-{2,}|－{2,})\s*/], // —  ──  --
  ];
  const noteItems = (note) => String(note || '').split(/[、，,\n]/).map((x) => x.trim()).filter(Boolean);

  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const clampInt = (v, max) => Math.min(max, Math.max(0, Math.round(Number(v) || 0)));
  // Rough text width: CJK ≈ 1em, ASCII ≈ .55em. Good enough for boxes behind labels.
  const textWidth = (s, size) => [...s].reduce((w, ch) => w + (ch.charCodeAt(0) > 0xff ? size : size * 0.55), 0);

  function normalize(v) {
    const nodes = (v && Array.isArray(v.nodes) ? v.nodes : [])
      .filter((n) => n && n.id != null)
      .map((n) => ({ id: String(n.id), label: String(n.label || ''), kind: n.kind === 'thing' ? 'thing' : 'person', x: clampInt(n.x, COLS - 1), y: clampInt(n.y, ROWS - 1) }));
    const ids = new Set(nodes.map((n) => n.id));
    const edges = (v && Array.isArray(v.edges) ? v.edges : [])
      .filter((e) => e && ids.has(String(e.from)) && ids.has(String(e.to)) && String(e.from) !== String(e.to))
      .map((e) => ({
        from: String(e.from),
        to: String(e.to),
        label: String(e.label || ''),
        ref: typeof e.ref === 'string' && e.ref.includes(':') ? e.ref : '',
        style: STYLES[e.style] ? e.style : 'debt',
        dir: DIRS[e.dir] ? e.dir : 'to',
        line: LINES[e.line] != null ? e.line : '',
        status: STATUSES[e.status] ? e.status : '',
        note: noteItems(e.note).join('、'),
      }));
    return { nodes, edges };
  }

  // ---------- quick input: "甲 買賣 §348 → 乙 ：要件、要件" ----------
  // Returns an edge whose from/to are lists of node labels (乙、丙 價金 → 甲), or { error }.
  // Words after the names are the relation; the one that reads as an article is the ref;
  // 實線/虛線/點線 set the line; ✔ ✖ ？ △ set the status; everything after a colon is the note,
  // kept as typed, so 「：代理權✔、本人名義✖」 marks single 要件.
  function parseLine(text, defaultLaw) {
    const law = defaultLaw || 'civil';
    const raw = String(text || '');
    const colon = raw.search(/[:：]/);
    const note = colon < 0 ? '' : noteItems(raw.slice(colon + 1)).join('、');
    // "買賣§348" → "買賣 §348", but keep "刑§277" / "民法§184" whole
    const head = colon < 0 ? raw : raw.slice(0, colon);
    const marks = new Set((head.match(MARK_RE) || []).map((m) => MARKS[m.replace('\uFE0F', '')]));
    if (marks.size > 1) return { error: '一條關係只能有一個效力狀態' };
    const body = head.replace(MARK_RE, ' ').replace(/\s*[、，,]\s*/g, '、').replace(/([^\s民刑法])§/g, '$1 §');
    const hit = ARROWS.find(([, re]) => re.test(body));
    if (!hit) return { error: '一行寫一條關係，例如：甲 買賣 §348 → 乙' };
    const [dir, re] = hit;
    const sides = body.split(re);
    if (sides.length !== 2 || sides.some((x) => ARROWS.some(([, r]) => r.test(x)))) return { error: '一行只能有一個箭頭' };
    const [l, r] = sides.map((x) => x.trim().split(/\s+/).filter(Boolean));
    const names = (t) => [...new Set(noteItems(t))];
    const from = names(l[0]);
    const to = names(r[0]);
    if (!from.length || !to.length) return { error: '箭頭兩邊都要有名稱' };
    if (from.some((n) => to.includes(n))) return { error: '起點和終點不能是同一個' };
    const words = [...l.slice(1), ...r.slice(1)];
    const lines = words.filter((w) => LINE_WORDS[w]);
    const refs = words.filter((w) => !LINE_WORDS[w] && U.parseRefInput(w, law));
    if (refs.length > 1) return { error: '一條關係只能有一個條號' };
    const ref = refs.length ? U.parseRefInput(refs[0], law) : '';
    const label = words.filter((w) => w !== refs[0] && !LINE_WORDS[w]).join(' ');
    // 合意 is drawn dashed unless a line word says otherwise
    const line = lines.length ? LINE_WORDS[lines[lines.length - 1]] : dir === 'meet' ? 'dashed' : '';
    return { from, to, label, ref, style: guessStyle(label, ref), dir, line, status: [...marks][0] || '', note };
  }

  function guessStyle(label, ref) {
    const hit = Object.keys(STYLE_WORDS).find((k) => label.split(' ').some((w) => STYLE_WORDS[k].test(w)));
    return hit || (ref.startsWith('criminal:') ? 'tort' : 'debt');
  }
  const guessKind = (label) => (THING_RE.test(label) ? 'thing' : 'person');

  // ---------- editing helpers (mutate a normalized diagram) ----------
  const occupied = (d, x, y, except) => d.nodes.some((n) => n.id !== except && n.x === x && n.y === y);

  // Placement order for new nodes: middle row first, left to right (甲 左、乙 右), every other
  // cell so neighbours keep room for an arrow and its label; then the remaining cells.
  const PLACE_ORDER = (() => {
    const out = [];
    const add = (x, y) => { if (!out.some((c) => c.x === x && c.y === y)) out.push({ x, y }); };
    for (const y of [2, 0, 4]) for (let x = 1; x < COLS - 1; x += 2) add(x, y);
    for (const y of [2, 1, 3, 0, 4]) for (let x = 0; x < COLS; x++) add(x, y);
    return out;
  })();
  const freeCells = (d) => PLACE_ORDER.filter((c) => !occupied(d, c.x, c.y)).map((c) => ({ ...c }));

  // Adds a node at `at` if that cell is free, else at the first free cell. null when full.
  function addNode(d, label, kind, at) {
    const cell = at && !occupied(d, at.x, at.y) ? at : freeCells(d)[0];
    if (!cell) return null;
    let k = d.nodes.length + 1;
    while (d.nodes.some((n) => n.id === 'n' + k)) k++;
    const n = { id: 'n' + k, label, kind, x: cell.x, y: cell.y };
    d.nodes.push(n);
    return n;
  }

  // Is c (nearly) on the straight line between nodes/cells a and b?
  function onLine(c, a, b) {
    const [P, A, B] = [center(c), center(a), center(b)];
    const [dx, dy] = [B.x - A.x, B.y - A.y];
    const t = ((P.x - A.x) * dx + (P.y - A.y) * dy) / (dx * dx + dy * dy || 1);
    return t > 0 && t < 1 && Math.hypot(P.x - A.x - t * dx, P.y - A.y - t * dy) < 30;
  }

  // First free cell where lines to `peers` run through no other node and which is not itself
  // on an existing line; any free cell when there is none.
  function clearCell(d, peers) {
    const byId = new Map(d.nodes.map((n) => [n.id, n]));
    const free = freeCells(d);
    return free.find((c) =>
      !peers.some((p) => d.nodes.some((n) => n !== p && onLine(n, c, p))) &&
      !d.edges.some((e) => onLine(c, byId.get(e.from), byId.get(e.to)))) || free[0];
  }

  // Adds parseLine's edges, one per from/to pair, reusing nodes by label and creating the
  // missing ones. Returns the new edges' indexes, or null (nothing added) when out of room.
  function addRelation(d, p) {
    const find = (label) => d.nodes.find((n) => n.label === label);
    if ([...p.from, ...p.to].filter((l) => !find(l)).length > freeCells(d).length) return null;
    const place = (labels, others) => labels.map((l) =>
      find(l) || addNode(d, l, guessKind(l), clearCell(d, others.map(find).filter(Boolean))));
    const from = place(p.from, p.to);
    const to = place(p.to, p.from);
    const added = [];
    for (const a of from) for (const b of to) added.push(d.edges.push({ ...p, from: a.id, to: b.id }) - 1);
    return added;
  }

  // Width of an edge's label box ("買賣 民 §348 ✔"), 0 when it has none.
  function labelWidth(e) {
    const words = [e.label, refLabel(e.ref), e.status && STATUSES[e.status].mark].filter(Boolean);
    return words.length && words.reduce((w, t) => w + textWidth(t, EDGE_FONT) + 4, 6);
  }

  const isEmpty = (v) => !v || !Array.isArray(v.nodes) || v.nodes.length === 0;
  const refLabel = (id) => (id ? U.refLabel(id, null) : '');
  const edgeText = (e) => [e.label, refLabel(e.ref)].filter(Boolean).join(' ');

  function refIds(v) {
    const out = [];
    for (const e of (v && v.edges) || []) if (e.ref && !out.includes(e.ref)) out.push(e.ref);
    return out;
  }

  // "當事人：甲、乙、A車" + one line per edge: "甲 → 乙：買賣 民 §348（債）"
  function toText(v) {
    const d = normalize(v);
    const name = new Map(d.nodes.map((n) => [n.id, n.label || '？']));
    const lines = [];
    if (d.nodes.length) lines.push('當事人／標的：' + d.nodes.map((n) => name.get(n.id)).join('、'));
    for (const e of d.edges) {
      const what = edgeText(e);
      const note = e.note ? `；要件：${e.note}` : '';
      const st = STATUSES[e.status];
      lines.push(`${name.get(e.from)} ${DIRS[e.dir]} ${name.get(e.to)}${what ? '：' + what : ''}（${STYLES[e.style].short}）${st ? `${st.mark} ${st.name}` : ''}${note}`);
    }
    return lines;
  }

  // ---------- geometry ----------
  function nodeBox(n) {
    const w = textWidth(n.label || '？', FONT);
    return n.kind === 'thing' ? { hw: Math.max(26, w / 2 + 12), hh: 17, round: false } : { hw: Math.max(21, w / 2 + 9), hh: Math.max(21, w / 2 + 9), round: true };
  }
  const center = (n) => ({ x: PAD + n.x * GX, y: PAD + n.y * GY });
  // Distance from a node's center to its outline along unit vector (ux, uy).
  function reach(n, ux, uy) {
    const b = nodeBox(n);
    if (b.round) return b.hw;
    return Math.min(ux ? b.hw / Math.abs(ux) : Infinity, uy ? b.hh / Math.abs(uy) : Infinity);
  }

  // Edges between the same pair of nodes fan out symmetrically around the straight line,
  // so a single edge (offset 0) and a 買賣/價金 pair are the same code path.
  function edgeGeometry(d) {
    const byId = new Map(d.nodes.map((n) => [n.id, n]));
    const pairKey = (e) => (e.from < e.to ? e.from + '\u0000' + e.to : e.to + '\u0000' + e.from);
    const groups = new Map();
    d.edges.forEach((e, i) => {
      const k = pairKey(e);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(i);
    });
    const out = [];
    d.edges.forEach((e, i) => {
      const a = byId.get(e.from);
      const b = byId.get(e.to);
      const A = center(a);
      const B = center(b);
      const len = Math.hypot(B.x - A.x, B.y - A.y);
      if (len < 1) return; // stacked nodes: nothing sensible to draw
      const g = groups.get(pairKey(e));
      // perpendicular of the canonical direction, so 甲→乙 and 乙→甲 fan to opposite sides
      const s = e.from < e.to ? 1 : -1;
      const nx = (-(B.y - A.y) / len) * s;
      const ny = ((B.x - A.x) / len) * s;
      // spacing = the labels' extent across the line, so labels on a vertical pair don't collide
      const w = Math.max(...g.map((j) => labelWidth(d.edges[j])));
      const spacing = Math.max(34, Math.abs(nx) * w + Math.abs(ny) * 20 + 8);
      const offset = (g.indexOf(i) - (g.length - 1) / 2) * spacing;
      const C = { x: (A.x + B.x) / 2 + nx * offset * 2, y: (A.y + B.y) / 2 + ny * offset * 2 };
      const ua = unit(C.x - A.x, C.y - A.y);
      const ub = unit(C.x - B.x, C.y - B.y);
      const S = { x: A.x + ua.x * reach(a, ua.x, ua.y), y: A.y + ua.y * reach(a, ua.x, ua.y) };
      const E = { x: B.x + ub.x * (reach(b, ub.x, ub.y) + 2), y: B.y + ub.y * (reach(b, ub.x, ub.y) + 2) };
      const M = { x: 0.25 * S.x + 0.5 * C.x + 0.25 * E.x, y: 0.25 * S.y + 0.5 * C.y + 0.25 * E.y };
      out.push({ i, e, S, C, E, M, heads: heads(e, S, C, E, M) });
    });
    return out;
  }
  // Arrowheads as { at, d }: the tip and the unit direction it points.
  // to: one at the end. none: no head. meet: two pointing at each other beside the label.
  function heads(e, S, C, E, M) {
    if (e.dir === 'none') return [];
    if (e.dir === 'to') return [{ at: E, d: unit(E.x - C.x, E.y - C.y) }];
    // tangents at the curve's midpoint, one coming from each end
    const da = unit(E.x - S.x, E.y - S.y);
    // half the label's extent along the line, so the tips sit just outside its box
    const w = labelWidth(e);
    const gap = w ? Math.abs(da.x) * (w / 2) + Math.abs(da.y) * 10 + 3 : 6;
    return [
      { at: { x: M.x - da.x * gap, y: M.y - da.y * gap }, d: da },
      { at: { x: M.x + da.x * gap, y: M.y + da.y * gap }, d: { x: -da.x, y: -da.y } },
    ];
  }
  function unit(x, y) {
    const l = Math.hypot(x, y) || 1;
    return { x: x / l, y: y / l };
  }
  const f = (n) => Math.round(n * 10) / 10;

  // ---------- SVG ----------
  // opts.fixed: draw the whole editing grid (editor canvas); otherwise crop to content.
  // opts.selected: { node: id } | { edge: index } to highlight.
  function toSvg(v, opts = {}) {
    const d = normalize(v);
    const sel = opts.selected || {};
    const geo = edgeGeometry(d);
    const parts = [];
    const boxes = [];

    if (opts.fixed) {
      for (let x = 0; x < COLS; x++) for (let y = 0; y < ROWS; y++) parts.push(`<circle class="dg-dot" cx="${PAD + x * GX}" cy="${PAD + y * GY}" r="1.6" fill="#b7b7ba"/>`);
    }

    for (const g of geo) {
      const st = STYLES[g.e.style];
      const on = sel.edge === g.i ? ' sel' : '';
      const p = `M${f(g.S.x)} ${f(g.S.y)} Q${f(g.C.x)} ${f(g.C.y)} ${f(g.E.x)} ${f(g.E.y)}`;
      const dash = g.e.line ? LINES[g.e.line] : st.dash;
      const status = STATUSES[g.e.status];
      const fade = status && status.opacity < 1 ? ` opacity="${status.opacity}"` : '';
      parts.push(`<g class="dg-edge ${g.e.style}${on}" data-edge="${g.i}">`);
      if (opts.fixed) parts.push(`<path class="dg-hit" d="${p}" fill="none" stroke="transparent" stroke-width="14"/>`);
      parts.push(`<path class="dg-line" d="${p}" fill="none" stroke="${st.stroke}" stroke-width="1.6" stroke-linecap="round"${fade}${dash ? ` stroke-dasharray="${dash}"` : ''}/>`);
      for (const { at, d: { x: dx, y: dy } } of g.heads) {
        const pts = [
          [at.x, at.y],
          [at.x - dx * 10 - dy * 5, at.y - dy * 10 + dx * 5],
          [at.x - dx * 10 + dy * 5, at.y - dy * 10 - dx * 5],
        ].map(([x, y]) => `${f(x)},${f(y)}`).join(' ');
        parts.push(`<polygon class="dg-head" points="${pts}" fill="${st.stroke}"${fade}/>`);
      }
      const label = g.e.label;
      const ref = refLabel(g.e.ref);
      if (label || ref || status) {
        const w = labelWidth(g.e);
        const box = { x: g.M.x - w / 2, y: g.M.y - 10, w, h: 20 };
        boxes.push(box);
        parts.push(`<rect class="dg-label-bg" x="${f(box.x)}" y="${f(box.y)}" width="${f(w)}" height="20" rx="3" fill="#f5f5f8"/>`);
        parts.push(`<text class="dg-label" x="${f(g.M.x)}" y="${f(g.M.y + 4)}" text-anchor="middle" font-size="${EDGE_FONT}" fill="#2b2b2d">`);
        if (label) parts.push(esc(label));
        if (ref) parts.push(`${label ? ' ' : ''}<tspan class="dg-ref" data-ref="${esc(g.e.ref)}" fill="#416180" font-weight="700">${esc(ref)}</tspan>`);
        if (status) parts.push(`${label || ref ? ' ' : ''}<tspan class="dg-status" fill="${status.color}" font-weight="700">${status.mark}</tspan>`);
        parts.push('</text>');
      }
      // 要件: a small list under the label (or under the line's middle when there is no label)
      const items = noteItems(g.e.note);
      if (items.length) {
        const w = Math.max(...items.map((t) => textWidth(t, NOTE_FONT))) + 12;
        const top = g.M.y + (label || ref || status ? 12 : 6);
        const box = { x: g.M.x - w / 2, y: top, w, h: items.length * 15 + 6 };
        boxes.push(box);
        parts.push(`<rect class="dg-note-bg" x="${f(box.x)}" y="${f(box.y)}" width="${f(w)}" height="${f(box.h)}" rx="3" fill="#ffffff" stroke="#d4d4d8" stroke-width="1"/>`);
        items.forEach((t, k) => parts.push(`<text class="dg-note" x="${f(g.M.x)}" y="${f(top + 15 + k * 15)}" text-anchor="middle" font-size="${NOTE_FONT}" fill="#55575a">${esc(t)}</text>`));
      }
      parts.push('</g>');
    }

    for (const n of d.nodes) {
      const c = center(n);
      const b = nodeBox(n);
      const on = sel.node === n.id ? ' sel' : '';
      boxes.push({ x: c.x - b.hw, y: c.y - b.hh, w: b.hw * 2, h: b.hh * 2 });
      parts.push(`<g class="dg-node ${n.kind}${on}" data-node="${esc(n.id)}">`);
      parts.push(
        b.round
          ? `<circle class="dg-shape" cx="${f(c.x)}" cy="${f(c.y)}" r="${f(b.hw)}" fill="#ffffff" stroke="#2b2b2d" stroke-width="1.6"/>`
          : `<rect class="dg-shape" x="${f(c.x - b.hw)}" y="${f(c.y - b.hh)}" width="${f(b.hw * 2)}" height="${f(b.hh * 2)}" fill="#ffffff" stroke="#2b2b2d" stroke-width="1.6"/>`
      );
      parts.push(`<text class="dg-text" x="${f(c.x)}" y="${f(c.y + FONT * 0.36)}" text-anchor="middle" font-size="${FONT}" font-weight="700" fill="#1d1f20">${esc(n.label || '？')}</text>`);
      // editor only: drag from this dot to draw a relation
      if (opts.fixed) parts.push(`<circle class="dg-handle" data-handle="${esc(n.id)}" cx="${f(c.x + b.hw)}" cy="${f(c.y)}" r="6"/>`);
      parts.push('</g>');
    }

    let vb;
    if (opts.fixed || !boxes.length) {
      vb = { x: 0, y: 0, w: PAD * 2 + (COLS - 1) * GX, h: PAD * 2 + (ROWS - 1) * GY };
    } else {
      const x0 = Math.min(...boxes.map((b) => b.x)) - 12;
      const y0 = Math.min(...boxes.map((b) => b.y)) - 12;
      const x1 = Math.max(...boxes.map((b) => b.x + b.w)) + 12;
      const y1 = Math.max(...boxes.map((b) => b.y + b.h)) + 12;
      vb = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" class="dg" viewBox="${f(vb.x)} ${f(vb.y)} ${f(vb.w)} ${f(vb.h)}" width="${f(vb.w)}" height="${f(vb.h)}" ` +
      `font-family="-apple-system, 'PingFang TC', 'Noto Sans TC', sans-serif">${parts.join('')}</svg>`
    );
  }

  return { GX, GY, PAD, COLS, ROWS, STYLES, LINES, DIRS, STATUSES, normalize, isEmpty, refIds, toText, toSvg, edgeText, parseLine, occupied, freeCells, addNode, addRelation };
});
