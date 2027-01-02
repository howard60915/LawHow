// Shared helpers for article ids/labels, search normalization, and reference detection.
// Plain CommonJS + browser global (no DOM), usable from main and renderer.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LawUtils = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const LAW_SHORT = { civil: '民', criminal: '刑' };
  const LAW_NAME = { civil: '民法', criminal: '中華民國刑法' };

  function splitId(id) {
    const i = id.indexOf(':');
    return { law: id.slice(0, i), key: id.slice(i + 1) };
  }

  // "184" → "§184", "15-1" → "§15-1"
  function shortLabel(key) {
    return '§' + key;
  }
  // "184" → "第 184 條", "15-1" → "第 15 條之 1"
  function fullLabel(key) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(key);
    if (!m) return key;
    return m[2] ? `第 ${m[1]} 條之 ${m[2]}` : `第 ${m[1]} 條`;
  }
  // Label with law prefix when the article belongs to a different law than `ctxLaw`.
  function refLabel(id, ctxLaw) {
    const { law, key } = splitId(id);
    return (ctxLaw && law === ctxLaw ? '' : LAW_SHORT[law] + ' ') + shortLabel(key);
  }

  const CN = { 零: 0, 〇: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  const UNIT = { 十: 10, 百: 100, 千: 1000 };
  // Chinese numeral → integer, handles 十/百/千, leading 十 (=10), 零 separators.
  function cnToInt(s) {
    let total = 0;
    let cur = 0;
    let sawUnit = false;
    for (const ch of s) {
      if (ch in CN) {
        cur = CN[ch];
      } else if (ch in UNIT) {
        const u = UNIT[ch];
        if (cur === 0 && !sawUnit && u === 10) cur = 1; // leading 十
        if (cur === 0 && u === 10) cur = 1; // "二百十一" → 十 alone = 10
        total += cur * u;
        cur = 0;
        sawUnit = true;
      } else return NaN;
    }
    return total + cur;
  }

  // Normalize a user query for article-number lookup.
  // "第184條" / "１８４" / "15之1" / "§15-1" → "184" / "15-1"; returns null when not numeric.
  function normalizeArticleQuery(q) {
    let s = String(q || '')
      .replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0))
      .replace(/[第條§\s]/g, '')
      .replace(/之/g, '-');
    return /^\d+(-\d+)?$/.test(s) ? s : null;
  }

  // Parse user input like "184", "15-1", "刑277", "民法184-1" into an article id.
  // Bare numbers fall back to `defaultLaw`. Returns null when unparseable.
  function parseRefInput(raw, defaultLaw) {
    let law = defaultLaw;
    let rest = String(raw || '').trim();
    if (/^(刑法|刑)/.test(rest)) { law = 'criminal'; rest = rest.replace(/^(刑法|刑)/, ''); }
    else if (/^(民法|民)/.test(rest)) { law = 'civil'; rest = rest.replace(/^(民法|民)/, ''); }
    const key = normalizeArticleQuery(rest);
    return key && law ? `${law}:${key}` : null;
  }

  // A citation is { id, para?, item? }: 項 and 款 are optional, so a bare { id } cites the whole article.
  // "15-II" → 第 15 條第 2 項, "15-2-I-3" → 第 15 條之 2 第 1 項第 3 款. Arabic right after the
  // article number is always 之; 項 is always a Roman numeral, so the two never collide.
  const PARA = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
  const RE_PARA = /^(.*\d)[\s-]*([IVX]+)(?:[\s-]*(\d+))?$/;
  function parseCite(raw, defaultLaw) {
    // NFKC folds Ⅱ and full-width characters to ASCII
    const s = String(raw || '').normalize('NFKC').replace(/[–—−]/g, '-').trim().toUpperCase();
    const m = RE_PARA.exec(s);
    const id = parseRefInput(m ? m[1] : s, defaultLaw);
    if (!id || !m) return id ? { id } : null;
    const para = PARA.indexOf(m[2]) + 1;
    if (!para) return null;
    return m[3] ? { id, para, item: Number(m[3]) } : { id, para };
  }
  function citeLabel(cite, ctxLaw) {
    const para = cite.para ? '-' + (PARA[cite.para - 1] || cite.para) : '';
    const item = para && cite.item ? '-' + cite.item : '';
    return refLabel(cite.id, ctxLaw) + para + item;
  }
  // Does the cited 項／款 exist in this article?
  function citeExists(article, cite) {
    if (!article) return false;
    if (cite.para == null) return true;
    const p = !article.deleted && article.paragraphs[cite.para - 1];
    return !!p && (cite.item == null || !!p.items[cite.item - 1]);
  }

  // Detect article references inside an article's text.
  // Returns array of { id, kind: 'auto' } in first-seen order, excluding self.
  const RE_REF = /(民法|刑法|本法)?第([一二三四五六七八九十百千零〇]+)條(?:之([一二三四五六七八九十]+))?/g;
  const RE_PREV = /前([一二三四五六七八九十]*)條/g;
  function detectRefs(article) {
    const out = [];
    const seen = new Set([article.id]);
    const push = (law, key) => {
      const id = `${law}:${key}`;
      if (!seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    };
    const text = article.searchText || '';
    let m;
    RE_REF.lastIndex = 0;
    while ((m = RE_REF.exec(text))) {
      let law = article.law;
      if (m[1] === '民法') law = 'civil';
      else if (m[1] === '刑法') law = 'criminal';
      const n = cnToInt(m[2]);
      if (!n) continue;
      const key = m[3] ? `${n}-${cnToInt(m[3])}` : String(n);
      push(law, key);
    }
    RE_PREV.lastIndex = 0;
    while ((m = RE_PREV.exec(text))) {
      const count = m[1] ? cnToInt(m[1]) : 1;
      if (!count || count > 5) continue;
      for (let i = 1; i <= count; i++) {
        const n = article.number - i;
        if (n >= 1) push(article.law, String(n));
      }
    }
    return out;
  }

  const ROMAN = ['Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ', 'Ⅴ', 'Ⅵ', 'Ⅶ', 'Ⅷ', 'Ⅸ', 'Ⅹ', 'Ⅺ', 'Ⅻ'];
  function roman(n) {
    return ROMAN[n - 1] || String(n);
  }

  return { LAW_SHORT, LAW_NAME, splitId, shortLabel, fullLabel, refLabel, cnToInt, normalizeArticleQuery, parseRefInput, parseCite, citeLabel, citeExists, detectRefs, roman };
});
