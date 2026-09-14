#!/usr/bin/env node
// Build-time parser: 全國法規資料庫 PDF → data/<id>.json
// Usage: node scripts/parse-law.js   (env LAW_PDF_DIR, PDFTOTEXT override defaults)
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const LAWS = [
  { id: 'civil', name: '民法', short: '民', pdf: '民法.pdf', expectedMax: 1225, expectedCount: 1439 },
  { id: 'criminal', name: '中華民國刑法', short: '刑', pdf: '中華民國刑法.pdf', expectedMax: 363, expectedCount: 422 },
];

const RE_META = /^(法規名稱|修正日期|生效狀態)：(.*)$/;
const RE_SECTION = /^第\s+([一二三四五六七八九十]+)\s+(編|章|節|款|目)(?:之([一二三四五六七八九十]+))?\s+(\S.*)$/;
const RE_ARTICLE = /^第\s+(\d+)(?:-(\d+))?\s+條$/;
const RE_PARA = /^(\d{1,2})\s{2,}(\S.*)$/;
const RE_ITEM = /^([一二三四五六七八九十]+)、(.*)$/;
const RE_DELETED = /^（刪除）$/;
const RANK = { 編: 1, 章: 2, 節: 3, 款: 4, 目: 5 };

const CN_DIGIT = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
function cnToInt(s) {
  // handles 一..九, 十, 十一..十九, 二十, 二十一.., up to 九十九
  if (!s) return 0;
  const i = s.indexOf('十');
  if (i < 0) return CN_DIGIT[s] || 0;
  const tens = i === 0 ? 1 : CN_DIGIT[s[0]] || 0;
  const ones = s.length > i + 1 ? CN_DIGIT[s[i + 1]] || 0 : 0;
  return tens * 10 + ones;
}

function rocDateToIso(roc) {
  const m = /民國\s*(\d+)\s*年\s*(\d+)\s*月\s*(\d+)\s*日/.exec(roc || '');
  if (!m) return null;
  return `${Number(m[1]) + 1911}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
}

function parseText(text, law) {
  const lines = text.split('\n').map((l) => l.replace(/\f/g, '').trim());
  const meta = {};
  const tree = [];
  const stack = [];
  const articles = [];
  const warnings = [];
  let sectionCount = 0;
  let phase = 'preamble';
  let cur = null;
  let curPara = null;
  let curItem = null;

  function finishArticle() {
    if (!cur) return;
    if (cur.paragraphs.length === 0) throw new Error(`article ${cur.id} has no body`);
    cur.searchText = cur.paragraphs
      .map((p) => p.text + p.items.map((it) => it.no + '、' + it.text).join(''))
      .join('\n');
    cur.pathText = cur.path.join(' ');
    articles.push(cur);
    cur = null;
    curPara = null;
    curItem = null;
  }

  lines.forEach((line, idx) => {
    const n = idx + 1;
    if (line === '') return;
    if (phase === 'preamble') {
      const mm = RE_META.exec(line);
      if (mm) {
        meta[mm[1]] = mm[2].trim();
        return;
      }
      if (!RE_SECTION.test(line) && !RE_ARTICLE.test(line)) return;
      phase = 'body';
    }
    let m;
    if ((m = RE_SECTION.exec(line))) {
      finishArticle();
      const type = m[2];
      const rank = RANK[type];
      while (stack.length && stack[stack.length - 1].rank >= rank) stack.pop();
      const node = {
        kind: 'section',
        id: `${law.id}:s:${sectionCount++}`,
        type,
        rank,
        numeral: m[1],
        suffix: m[3] || null,
        label: `第${m[1]}${type}${m[3] ? '之' + m[3] : ''}`,
        title: m[4].trim(),
        children: [],
      };
      (stack.length ? stack[stack.length - 1].children : tree).push(node);
      stack.push(node);
      return;
    }
    if ((m = RE_ARTICLE.exec(line))) {
      finishArticle();
      const key = m[2] ? `${m[1]}-${m[2]}` : m[1];
      cur = {
        id: `${law.id}:${key}`,
        law: law.id,
        number: Number(m[1]),
        sub: m[2] ? Number(m[2]) : null,
        key,
        sectionId: stack.length ? stack[stack.length - 1].id : null,
        path: stack.map((s) => `${s.label} ${s.title}`),
        deleted: false,
        paragraphs: [],
      };
      (stack.length ? stack[stack.length - 1].children : tree).push({ kind: 'article', id: cur.id });
      return;
    }
    if (!cur) throw new Error(`orphan line ${n}: ${line}`);
    if (RE_DELETED.test(line)) {
      cur.deleted = true;
      cur.paragraphs = [{ no: 1, text: '（刪除）', items: [] }];
      curPara = null;
      curItem = null;
      return;
    }
    if ((m = RE_PARA.exec(line))) {
      const no = Number(m[1]);
      const expect = cur.paragraphs.length + 1;
      if (no !== expect) throw new Error(`項 out of sequence in ${cur.id} at line ${n}: got ${no}, expected ${expect}`);
      curPara = { no, text: m[2], items: [] };
      cur.paragraphs.push(curPara);
      curItem = null;
      return;
    }
    if ((m = RE_ITEM.exec(line))) {
      if (!curPara) {
        curPara = { no: 1, text: '', items: [] };
        cur.paragraphs.push(curPara);
      }
      curItem = { no: m[1], text: m[2] };
      curPara.items.push(curItem);
      if (cnToInt(m[1]) !== curPara.items.length) warnings.push(`款 numbering in ${cur.id} line ${n}: ${m[1]}`);
      return;
    }
    if (curItem) curItem.text += line;
    else if (curPara) curPara.text += line;
    else {
      curPara = { no: 1, text: line, items: [] };
      cur.paragraphs.push(curPara);
    }
  });
  finishArticle();

  return {
    schemaVersion: 1,
    id: law.id,
    name: law.name,
    short: law.short,
    revisionDateRoc: meta['修正日期'] || null,
    revisionDate: rocDateToIso(meta['修正日期']),
    status: meta['生效狀態'] || null,
    tree,
    articles,
    sectionCount,
    warnings,
  };
}

function check(cond, msg) {
  if (!cond) throw new Error('sanity check failed: ' + msg);
}

function sanity(doc, law) {
  const byId = new Map(doc.articles.map((a) => [a.id, a]));
  check(doc.articles.length === law.expectedCount, `${law.id}: ${doc.articles.length} articles, expected ${law.expectedCount}`);
  check(byId.size === doc.articles.length, `${law.id}: duplicate ids`);
  const nums = new Set(doc.articles.map((a) => a.number));
  for (let i = 1; i <= law.expectedMax; i++) check(nums.has(i), `${law.id}: missing 第 ${i} 條`);
  check(Math.max(...nums) === law.expectedMax, `${law.id}: max number`);
  for (const a of doc.articles) {
    check(a.paragraphs.length >= 1 && a.paragraphs[0].text, `${a.id}: empty body`);
    a.paragraphs.forEach((p, i) => check(p.no === i + 1, `${a.id}: 項 numbering`));
  }
  check(doc.articles.some((a) => a.deleted), `${law.id}: no deleted article found`);
  let sections = 0;
  const walk = (nodes) => nodes.forEach((n) => { if (n.kind === 'section') { sections++; check(n.title, `section ${n.id} without title`); walk(n.children); } });
  walk(doc.tree);
  check(sections === doc.sectionCount, `${law.id}: section count`);
  if (law.id === 'civil') {
    const a184 = byId.get('civil:184');
    check(a184 && a184.paragraphs.length === 2 && a184.paragraphs[0].text.startsWith('因故意或過失'), 'civil:184');
    check(byId.has('civil:15-1') && byId.has('civil:1225'), 'civil:15-1 / civil:1225');
    let mu = 0; const w2 = (ns) => ns.forEach((n) => { if (n.kind === 'section') { if (n.type === '目') mu++; w2(n.children); } }); w2(doc.tree);
    check(mu === 3, `civil: expected 3 目 sections, got ${mu}`);
  }
  if (law.id === 'criminal') {
    const a2 = byId.get('criminal:2');
    check(a2 && a2.paragraphs.length === 3 && a2.paragraphs[0].text.includes('最有利於行為人之法律。'), 'criminal:2');
    const a10 = byId.get('criminal:10');
    check(a10 && a10.paragraphs.length >= 8 && a10.paragraphs[1].items.length === 2, 'criminal:10');
    const a5 = byId.get('criminal:5');
    check(a5 && a5.paragraphs[0].items.length === 11, 'criminal:5');
    check(byId.has('criminal:363'), 'criminal:363');
  }
  return sections;
}

function main() {
  const root = path.resolve(__dirname, '..');
  const pdfDir = process.env.LAW_PDF_DIR || path.resolve(root, '..');
  const pdftotext = process.env.PDFTOTEXT || '/opt/homebrew/bin/pdftotext';
  const outDir = path.join(root, 'data');
  fs.mkdirSync(outDir, { recursive: true });
  for (const law of LAWS) {
    const pdfPath = path.join(pdfDir, law.pdf);
    const text = execFileSync(pdftotext, ['-layout', '-enc', 'UTF-8', pdfPath, '-'], { maxBuffer: 64 << 20 }).toString('utf8');
    const doc = parseText(text, law);
    const sections = sanity(doc, law);
    doc.generatedAt = new Date().toISOString();
    doc.source = { file: law.pdf, sha256: crypto.createHash('sha256').update(fs.readFileSync(pdfPath)).digest('hex') };
    const warnings = doc.warnings;
    delete doc.warnings;
    delete doc.sectionCount;
    fs.writeFileSync(path.join(outDir, `${law.id}.json`), JSON.stringify(doc, null, 1));
    console.log(`${law.id}: ${doc.articles.length} articles (max ${law.expectedMax}), ${sections} sections, revision ${doc.revisionDate}, deleted ${doc.articles.filter((a) => a.deleted).length}`);
    for (const w of warnings) console.warn('  warn:', w);
  }
}

module.exports = { parseText, rocDateToIso, cnToInt, LAWS };
if (require.main === module) main();
