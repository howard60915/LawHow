'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../src/shared/diagram');
const { deltaToMarkdown } = require('../src/shared/delta-to-markdown');

const sample = {
  nodes: [
    { id: 'n1', label: '甲', kind: 'person', x: 1, y: 2 },
    { id: 'n2', label: '乙', kind: 'person', x: 4, y: 2 },
    { id: 'n3', label: '丙', kind: 'person', x: 4, y: 4 },
  ],
  edges: [
    { from: 'n1', to: 'n2', label: '買賣', ref: 'civil:348', style: 'debt' },
    { from: 'n2', to: 'n1', label: '價金', ref: 'civil:367', style: 'debt' },
    { from: 'n1', to: 'n3', label: '讓與', ref: 'civil:761', style: 'real' },
  ],
};

test('normalize drops dangling/self edges, clamps coords, defaults style', () => {
  const d = D.normalize({
    nodes: [{ id: 'a', label: '甲', x: 99, y: -3 }, { id: 'b', kind: 'thing' }],
    edges: [{ from: 'a', to: 'zz' }, { from: 'a', to: 'a' }, { from: 'a', to: 'b', style: 'weird', ref: 'bogus' }],
  });
  assert.deepEqual(d.nodes[0], { id: 'a', label: '甲', kind: 'person', x: D.COLS - 1, y: 0 });
  assert.equal(d.nodes[1].kind, 'thing');
  assert.deepEqual(d.edges, [{ from: 'a', to: 'b', label: '', ref: '', style: 'debt' }]);
  assert.deepEqual(D.normalize(null), { nodes: [], edges: [] });
  assert.ok(D.isEmpty(null) && D.isEmpty({ nodes: [] }) && !D.isEmpty(sample));
});

test('refIds and text form', () => {
  assert.deepEqual(D.refIds(sample), ['civil:348', 'civil:367', 'civil:761']);
  assert.deepEqual(D.toText(sample), [
    '當事人／標的：甲、乙、丙',
    '甲 → 乙：買賣 民 §348（債）',
    '乙 → 甲：價金 民 §367（債）',
    '甲 → 丙：讓與 民 §761（物權）',
  ]);
});

test('svg: escapes labels, links refs, fans out opposite edges', () => {
  const svg = D.toSvg({ nodes: [{ id: 'a', label: '<x>' }], edges: [] });
  assert.ok(svg.includes('&lt;x&gt;') && !svg.includes('<x>'));
  const s = D.toSvg(sample);
  assert.equal((s.match(/class="dg-edge /g) || []).length, 3);
  assert.ok(s.includes('data-ref="civil:348"'));
  assert.ok(s.includes('stroke-dasharray'));
  // 買賣 and 價金 between the same pair must not be drawn on top of each other
  const paths = [...s.matchAll(/class="dg-line" d="([^"]+)"/g)].map((m) => m[1]);
  assert.notEqual(paths[0].split('Q')[1], paths[1].split('Q')[1]);
  assert.ok(!s.includes('NaN'));
});

test('markdown: diagram becomes its own list block', () => {
  const md = deltaToMarkdown({ ops: [{ insert: '案例\n' }, { insert: { diagram: sample } }, { insert: '結論\n' }] });
  assert.equal(md, ['案例', '', '**關係圖**', '', '- 當事人／標的：甲、乙、丙', '- 甲 → 乙：買賣 民 §348（債）', '- 乙 → 甲：價金 民 §367（債）', '- 甲 → 丙：讓與 民 §761（物權）', '', '結論', ''].join('\n'));
});
