// Shared quiz helpers: schema normalization, NotebookLM prompt builder, forgiving JSON importer,
// grading (including multiple-choice partial diagnostics), and law reference extraction.
// Pure CommonJS + browser global (no DOM), usable from main and renderer.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./law-utils'));
  else root.QuizUtils = factory(root.LawUtils);
})(typeof self !== 'undefined' ? self : this, function (LawUtils) {
  'use strict';

  const LETTERS = 'ABCDEFGHIJ';
  const TYPE_LABELS = {
    single: '單選題',
    multiple: '多選題',
    tf: '是非題',
    short: '簡答／案例題',
  };
  const DIFF_LABELS = {
    easy: '基礎',
    medium: '中等',
    hard: '進階',
    mixed: '混合',
  };

  function normalizeType(raw, item) {
    const s = String(raw || '').trim().toLowerCase();
    if (['single', 'single_choice', 'single-choice', 'mcq', 'choice', '單選', '單選題', '選擇', '選擇題'].includes(s)) return 'single';
    if (['multiple', 'multi', 'multiple_choice', 'multiple-choice', 'checkbox', '多選', '多選題', '複選', '複選題'].includes(s)) return 'multiple';
    if (['tf', 'true_false', 'true-false', 'truefalse', 'boolean', 'bool', '是非', '是非題', '判斷', '判斷題'].includes(s)) return 'tf';
    if (['short', 'short_answer', 'short-answer', 'essay', 'case', 'open', '簡答', '簡答題', '申論', '申論題', '案例', '案例題', '問答', '問答題'].includes(s)) return 'short';
    // Fallback heuristic from item shape
    if (item && Array.isArray(item.answer)) return 'multiple';
    if (item && typeof item.answer === 'boolean') return 'tf';
    if (item && Array.isArray(item.options) && item.options.length >= 2) return 'single';
    return 'short';
  }

  function normalizeDifficulty(raw) {
    const s = String(raw || '').trim().toLowerCase();
    if (['easy', 'basic', '簡單', '基礎', '易'].includes(s)) return 'easy';
    if (['hard', 'difficult', 'advanced', '困難', '進階', '難'].includes(s)) return 'hard';
    return 'medium';
  }

  function letterOrIndexToInt(val, optCount) {
    if (typeof val === 'number' && Number.isInteger(val)) {
      if (val >= 0 && val < optCount) return val;
      return -1;
    }
    const s = String(val == null ? '' : val).trim();
    if (!s) return -1;
    if (/^\d+$/.test(s)) {
      const n = Number(s);
      if (n >= 0 && n < optCount) return n;
      return -1;
    }
    // Strip leading parentheses / dots like "(A)" or "A."
    const m = /^[\(\[（]?([A-Ja-j])[\)\]）\.、:：\s]?$/.exec(s);
    if (m) {
      const idx = LETTERS.indexOf(m[1].toUpperCase());
      if (idx >= 0 && idx < optCount) return idx;
    }
    return -1;
  }

  function parseBooleanAnswer(val) {
    if (typeof val === 'boolean') return val;
    const s = String(val == null ? '' : val).trim().toLowerCase();
    if (['true', 't', 'yes', 'y', '1', 'o', '○', '〇', '對', '正確', '是'].includes(s)) return true;
    if (['false', 'f', 'no', 'n', '0', 'x', '×', '✗', '錯', '錯誤', '否'].includes(s)) return false;
    return null;
  }

  function parseRefToken(token, defaultLaw = 'civil') {
    const s = String(token || '').trim();
    if (!s) return null;
    if (/^(civil|criminal):\d+(-\d+)?$/.test(s)) return s;
    const parsed = LawUtils ? LawUtils.parseRefInput(s, defaultLaw) : null;
    return parsed || null;
  }

  // Extract inline article refs such as §184, 民 §184, 刑 §277, 民法第184條, 刑法277條之1.
  function extractInlineRefs(text, defaultLaw = 'civil') {
    const s = String(text || '');
    if (!s || !LawUtils) return [];
    const out = [];
    const seen = new Set();
    const push = (id) => {
      if (id && !seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    };
    const reSym = /(民法|刑法|民|刑)?\s*§\s*(\d+(?:-\d+)?)/g;
    let m;
    while ((m = reSym.exec(s))) {
      let law = defaultLaw;
      if (m[1] === '民法' || m[1] === '民') law = 'civil';
      else if (m[1] === '刑法' || m[1] === '刑') law = 'criminal';
      push(`${law}:${m[2]}`);
    }
    const reCn = /(民法|刑法)?\s*第\s*(\d+|[一二三四五六七八九十百千零〇]+)\s*條(?:\s*之\s*(\d+|[一二三四五六七八九十]+))?/g;
    while ((m = reCn.exec(s))) {
      let law = defaultLaw;
      if (m[1] === '民法') law = 'civil';
      else if (m[1] === '刑法') law = 'criminal';
      const n = /^\d+$/.test(m[2]) ? Number(m[2]) : LawUtils.cnToInt(m[2]);
      if (!n || Number.isNaN(n)) continue;
      const sub = m[3] ? (/^\d+$/.test(m[3]) ? Number(m[3]) : LawUtils.cnToInt(m[3])) : null;
      const key = sub && !Number.isNaN(sub) ? `${n}-${sub}` : String(n);
      push(`${law}:${key}`);
    }
    return out;
  }

  function normalizeRefs(rawRefs, questionText, explanationText, defaultLaw = 'civil') {
    const out = [];
    const seen = new Set();
    const push = (id) => {
      if (id && !seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    };
    if (Array.isArray(rawRefs)) {
      for (const r of rawRefs) {
        const direct = parseRefToken(r, defaultLaw);
        if (direct) push(direct);
        else for (const id of extractInlineRefs(r, defaultLaw)) push(id);
      }
    } else if (typeof rawRefs === 'string' && rawRefs.trim()) {
      for (const id of extractInlineRefs(rawRefs, defaultLaw)) push(id);
    }
    for (const id of extractInlineRefs(questionText, defaultLaw)) push(id);
    for (const id of extractInlineRefs(explanationText, defaultLaw)) push(id);
    return out;
  }

  function stripOptionPrefix(opt) {
    return String(opt == null ? '' : opt).trim().replace(/^(?:[\(\[（][A-Ja-j][\)\]）]|[A-Ja-j][\.\、:：\s]+)\s*/, '').trim();
  }

  function normalizeQuestion(raw, index, defaultLaw = 'civil') {
    const warnings = [];
    if (!raw || typeof raw !== 'object') {
      return { question: null, warnings: [`第 ${index + 1} 題格式不是物件，已略過`] };
    }
    const stem = String(raw.question || raw.prompt || raw.stem || raw.q || '').trim();
    if (!stem) {
      return { question: null, warnings: [`第 ${index + 1} 題缺少題幹，已略過`] };
    }
    const type = normalizeType(raw.type || raw.kind, raw);
    const explanation = String(raw.explanation || raw.rationale || raw.reason || raw.analysis || '').trim();
    const difficulty = normalizeDifficulty(raw.difficulty || raw.level);
    const refs = normalizeRefs(raw.refs || raw.articles || raw.lawRefs, stem, explanation, defaultLaw);

    let options = [];
    let answer = null;

    if (type === 'single' || type === 'multiple') {
      const rawOpts = Array.isArray(raw.options) ? raw.options : Array.isArray(raw.choices) ? raw.choices : [];
      options = rawOpts.map(stripOptionPrefix).filter(Boolean);
      if (options.length < 2) {
        return { question: null, warnings: [`第 ${index + 1} 題選項少於 2 個，已略過`] };
      }
      const rawAns = raw.answer != null ? raw.answer : raw.correctAnswer != null ? raw.correctAnswer : raw.correct;
      if (type === 'single') {
        let idx = letterOrIndexToInt(rawAns, options.length);
        if (idx < 0 && Array.isArray(rawAns) && rawAns.length) {
          idx = letterOrIndexToInt(rawAns[0], options.length);
        }
        if (idx < 0 && typeof rawAns === 'string') {
          const byText = options.findIndex((o) => o === stripOptionPrefix(rawAns));
          if (byText >= 0) idx = byText;
        }
        if (idx < 0) {
          warnings.push(`第 ${index + 1} 題單選答案無法辨識，已暫設為 A`);
          idx = 0;
        }
        answer = idx;
      } else {
        let rawList = [];
        if (Array.isArray(rawAns)) rawList = rawAns;
        else if (typeof rawAns === 'string') {
          // Handle "A, C" / "A、C" / "AC"
          const cleaned = rawAns.trim();
          if (/^[A-Ja-j]{2,}$/.test(cleaned)) rawList = cleaned.split('');
          else rawList = cleaned.split(/[,，、;；\s]+/).filter(Boolean);
        } else if (typeof rawAns === 'number') {
          rawList = [rawAns];
        }
        const indices = [];
        for (const tok of rawList) {
          let idx = letterOrIndexToInt(tok, options.length);
          if (idx < 0 && typeof tok === 'string') {
            const byText = options.findIndex((o) => o === stripOptionPrefix(tok));
            if (byText >= 0) idx = byText;
          }
          if (idx >= 0 && !indices.includes(idx)) indices.push(idx);
        }
        indices.sort((a, b) => a - b);
        if (!indices.length) {
          warnings.push(`第 ${index + 1} 題多選答案無法辨識，已暫設為 [A]`);
          answer = [0];
        } else {
          answer = indices;
        }
      }
    } else if (type === 'tf') {
      const rawAns = raw.answer != null ? raw.answer : raw.correctAnswer != null ? raw.correctAnswer : raw.correct;
      const b = parseBooleanAnswer(rawAns);
      if (b === null) {
        warnings.push(`第 ${index + 1} 題是非答案無法辨識，已暫設為「正確」`);
        answer = true;
      } else {
        answer = b;
      }
    } else {
      const rawAns = raw.answer != null ? raw.answer : raw.referenceAnswer != null ? raw.referenceAnswer : raw.modelAnswer || '';
      answer = String(rawAns || '').trim();
    }

    return {
      question: {
        type,
        question: stem,
        options,
        answer,
        explanation,
        difficulty,
        refs,
      },
      warnings,
    };
  }

  // Extract JSON candidate from raw text or markdown code fence.
  function extractJsonText(raw) {
    const s = String(raw || '').trim();
    if (!s) return null;
    const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(s);
    if (fence && fence[1]) return fence[1].trim();
    const firstObj = s.indexOf('{');
    const firstArr = s.indexOf('[');
    if (firstObj < 0 && firstArr < 0) return null;
    const useArr = firstArr >= 0 && (firstObj < 0 || firstArr < firstObj);
    const start = useArr ? firstArr : firstObj;
    const end = s.lastIndexOf(useArr ? ']' : '}');
    if (end <= start) return null;
    return s.slice(start, end + 1);
  }

  function parseQuizImport(rawText, opts = {}) {
    const jsonText = extractJsonText(rawText);
    if (!jsonText) {
      return { ok: false, error: '找不到 JSON 內容。請貼上包含 { ... } 或 [ ... ] 的測驗 JSON。', title: '', questions: [], warnings: [] };
    }
    let parsed;
    try {
      parsed = JSON.parse(jsonText);
    } catch (err) {
      return { ok: false, error: 'JSON 解析失敗：' + err.message, title: '', questions: [], warnings: [] };
    }

    const defaultLaw = opts.defaultLaw || 'civil';
    let rawTitle = '';
    let rawItems = [];
    if (Array.isArray(parsed)) {
      rawItems = parsed;
    } else if (parsed && typeof parsed === 'object') {
      rawTitle = String(parsed.title || parsed.name || '').trim();
      if (Array.isArray(parsed.questions)) rawItems = parsed.questions;
      else if (Array.isArray(parsed.items)) rawItems = parsed.items;
      else if (Array.isArray(parsed.quiz)) rawItems = parsed.quiz;
      else {
        return { ok: false, error: 'JSON 物件內缺少 questions 陣列。', title: rawTitle, questions: [], warnings: [] };
      }
    } else {
      return { ok: false, error: 'JSON 根節點必須是物件或陣列。', title: '', questions: [], warnings: [] };
    }

    const questions = [];
    const warnings = [];
    rawItems.forEach((item, idx) => {
      const res = normalizeQuestion(item, idx, defaultLaw);
      if (res.warnings.length) warnings.push(...res.warnings);
      if (res.question) questions.push(res.question);
    });

    if (!questions.length) {
      return { ok: false, error: '沒有任何有效題目可匯入。', title: rawTitle, questions: [], warnings };
    }
    return { ok: true, title: rawTitle, questions, warnings, error: null };
  }

  function gradeQuestion(q, userAnswer) {
    if (!q) return { gradable: false, correct: false };
    if (q.type === 'single') {
      return { gradable: true, correct: userAnswer === q.answer };
    }
    if (q.type === 'tf') {
      return { gradable: true, correct: userAnswer === q.answer };
    }
    if (q.type === 'multiple') {
      const expected = Array.isArray(q.answer) ? [...new Set(q.answer)].sort((a, b) => a - b) : [];
      const got = Array.isArray(userAnswer) ? [...new Set(userAnswer)].sort((a, b) => a - b) : [];
      const missed = expected.filter((i) => !got.includes(i));
      const extra = got.filter((i) => !expected.includes(i));
      return {
        gradable: true,
        correct: missed.length === 0 && extra.length === 0 && expected.length > 0,
        missed,
        extra,
      };
    }
    // short / case question is self-graded
    return { gradable: false, correct: null };
  }

  function formatAnswerText(q) {
    if (!q) return '';
    if (q.type === 'single') {
      const idx = q.answer;
      const lbl = LETTERS[idx] != null ? LETTERS[idx] : String(idx + 1);
      const txt = q.options && q.options[idx] ? ` ${q.options[idx]}` : '';
      return `${lbl}.${txt}`;
    }
    if (q.type === 'multiple') {
      const arr = Array.isArray(q.answer) ? q.answer : [];
      return arr.map((idx) => (LETTERS[idx] != null ? LETTERS[idx] : String(idx + 1))).join('、');
    }
    if (q.type === 'tf') return q.answer ? '正確（○）' : '錯誤（×）';
    return String(q.answer || '');
  }

  function buildNotebookLMPrompt(opts = {}) {
    const counts = opts.counts || {};
    const nSingle = Math.max(0, Number(counts.single) || 0);
    const nMulti = Math.max(0, Number(counts.multiple) || 0);
    const nTf = Math.max(0, Number(counts.tf) || 0);
    const nShort = Math.max(0, Number(counts.short) || 0);
    const total = nSingle + nMulti + nTf + nShort;
    const diff = DIFF_LABELS[opts.difficulty] || DIFF_LABELS.mixed;
    const title = String(opts.title || '台灣法律測驗').trim();
    const extra = String(opts.extraInstructions || '').trim();
    const lawFocus = String(opts.lawFocus || '').trim();

    const parts = [];
    if (nSingle) parts.push(`單選題 ${nSingle} 題（type: "single"，4 個選項，answer 為單一字母如 "B"）`);
    if (nMulti) parts.push(`多選題 ${nMulti} 題（type: "multiple"，4～5 個選項，至少 2 個正確答案，answer 為陣列如 ["A", "C"]）`);
    if (nTf) parts.push(`是非題 ${nTf} 題（type: "tf"，answer 為 true 或 false）`);
    if (nShort) parts.push(`簡答／案例題 ${nShort} 題（type: "short"，answer 為條理清楚的參考擬答）`);

    const lines = [
      '請只根據我目前筆記本中的來源內容（繁體中文、台灣法制語境），為我設計一份測驗。',
      '',
      `【題數與題型】共 ${total} 題：`,
      ...parts.map((p) => `- ${p}`),
      `【難度】${diff}`,
    ];
    if (lawFocus) lines.push(`【聚焦法條／範圍】${lawFocus}`);
    if (extra) lines.push(`【額外要求】${extra}`);
    lines.push(
      '',
      '【輸出格式要求】',
      '請「只輸出一個合法的 JSON 程式碼區塊」（不要在前後加多餘說明），格式如下：',
      '```json',
      JSON.stringify({
        title,
        questions: [
          {
            type: 'single',
            difficulty: 'medium',
            question: '題幹內容…',
            options: ['選項 A', '選項 B', '選項 C', '選項 D'],
            answer: 'B',
            explanation: '解析內容（請盡量引用條號，例如 民 §184 或 刑 §277）',
            refs: ['民 §184'],
          },
          {
            type: 'multiple',
            difficulty: 'hard',
            question: '下列敘述何者正確？（多選）',
            options: ['選項 A', '選項 B', '選項 C', '選項 D'],
            answer: ['A', 'C'],
            explanation: '逐項說明對錯理由與法條依據…',
            refs: ['民 §184', '民 §185'],
          },
          {
            type: 'tf',
            difficulty: 'easy',
            question: '陳述句…',
            answer: false,
            explanation: '說明錯誤或正確之理由…',
            refs: ['民 §345'],
          },
          {
            type: 'short',
            difficulty: 'hard',
            question: '簡短案例或申論題幹…',
            answer: '1. 請求權基礎… 2. 要件涵攝… 3. 結論…',
            explanation: '補充爭點或容易遺漏的要件…',
            refs: ['民 §184'],
          },
        ],
      }, null, 2),
      '```',
      '',
      '請務必確保：',
      '1. 題目答案完全符合來源資料，不要編造來源沒有提到的學說或條文。',
      '2. 每題的 options 不要包含「A. 」「B. 」等前綴文字。',
      '3. 多選題務必至少有 2 個正確選項，且在 explanation 中逐項說明。',
      '4. refs 與 explanation 盡量使用 `民 §184`、`刑 §277` 這類條號標記。',
    );
    return lines.join('\n');
  }

  return {
    LETTERS,
    TYPE_LABELS,
    DIFF_LABELS,
    normalizeType,
    normalizeDifficulty,
    extractInlineRefs,
    parseQuizImport,
    gradeQuestion,
    formatAnswerText,
    buildNotebookLMPrompt,
  };
});
