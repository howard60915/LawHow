// Dedicated Quiz tab: manages multiple quiz sets, NotebookLM prompt generation & JSON import,
// interactive practice (single / multiple / tf / short), lawref jump-back, and wrong/starred review.
(function () {
  'use strict';
  const LH = window.LH;
  const U = LH.U;
  const Q = window.QuizUtils;
  const NLM_URL = 'https://notebook.google.com/';

  let doc = { sets: [], attempts: [] };
  let activeSetId = null; // set id | '__wrong__' | '__star__' | null
  let mode = 'overview'; // 'overview' | 'practice' | 'summary'
  let typeFilter = 'all';
  let statusFilter = 'all';
  let setSearch = '';

  // practice state
  let session = null; // { title, setId, mode, items: [{ setId, q }], index, answers: Map<qId, val>, results: Map<qId, res>, shortDraft: Map<qId, str>, revealed: Set<qId>, orders: Map<qId, [optionIndex in display order]> }

  // import state
  let lastParsed = null;
  let importNoteIds = new Set();
  let promptNoteIds = new Set();

  // editor state
  let editCtx = null; // { setId, qId|null, tfValue: true, options: [{ text, correct }] }

  function sortedSets() {
    return [...doc.sets].sort((a, b) => (b.updatedAt > a.updatedAt ? 1 : -1));
  }

  function findSet(id) {
    return doc.sets.find((s) => s.id === id) || null;
  }

  function replaceSet(updated) {
    if (!updated) return;
    const i = doc.sets.findIndex((s) => s.id === updated.id);
    if (i >= 0) doc.sets[i] = updated;
    else doc.sets.push(updated);
  }

  function allQuestions() {
    const out = [];
    for (const s of sortedSets()) {
      for (const q of s.questions) out.push({ setId: s.id, setTitle: s.title, q });
    }
    return out;
  }

  function setStats(s) {
    let answered = 0, correct = 0, wrong = 0, starred = 0;
    for (const q of s.questions) {
      if (q.starred) starred += 1;
      if (q.stats && q.stats.attempts > 0) {
        answered += 1;
        if (q.stats.lastResult === true) correct += 1;
        else if (q.stats.lastResult === false) wrong += 1;
      }
    }
    const acc = answered ? Math.round((correct / answered) * 100) : null;
    return { total: s.questions.length, answered, correct, wrong, starred, acc };
  }

  function updateTabBadge() {
    const badge = document.getElementById('quiz-tab-badge');
    if (!badge) return;
    const totalWrong = allQuestions().filter((x) => x.q.stats && x.q.stats.lastResult === false).length;
    if (totalWrong > 0) {
      badge.textContent = totalWrong;
      badge.hidden = false;
    } else {
      badge.hidden = true;
    }
  }

  function noteLabel(id) {
    const n = LH.state.notes.classNotes.find((x) => x.id === id);
    if (!n) return null;
    return [n.week, n.title || '未命名筆記'].filter(Boolean).join(' · ');
  }

  // Render text with inline 民 §184 / 刑 §277 turned into clickable jump chips.
  function renderRichText(text, fallbackRefs = []) {
    const frag = document.createDocumentFragment();
    const s = String(text || '');
    const re = /(民法|刑法|民|刑)\s*§\s*(\d+(?:-\d+)?)/g;
    let last = 0;
    let m;
    const seen = new Set();
    while ((m = re.exec(s))) {
      if (m.index > last) frag.append(document.createTextNode(s.slice(last, m.index)));
      const law = m[1].startsWith('刑') ? 'criminal' : 'civil';
      const id = `${law}:${m[2]}`;
      if (LH.getArticle(id)) {
        seen.add(id);
        frag.append(LH.el('span', {
          class: 'lawref',
          title: `跳到 ${U.refLabel(id, null)}`,
          onclick: (e) => { e.stopPropagation(); LH.app.jumpToArticle(id); },
        }, m[0].trim()));
      } else {
        frag.append(document.createTextNode(m[0]));
      }
      last = m.index + m[0].length;
    }
    if (last < s.length) frag.append(document.createTextNode(s.slice(last)));
    // Append explicit ref chips if not already shown inline
    const extraRefs = (fallbackRefs || []).filter((id) => !seen.has(id) && LH.getArticle(id));
    if (extraRefs.length) {
      const bar = LH.el('div', { class: 'qz-ref-row' });
      for (const id of extraRefs) {
        bar.append(LH.el('span', {
          class: 'lawref',
          title: `跳到 ${U.refLabel(id, null)}`,
          onclick: (e) => { e.stopPropagation(); LH.app.jumpToArticle(id); },
        }, U.refLabel(id, null)));
      }
      const wrap = document.createDocumentFragment();
      wrap.append(frag, bar);
      return wrap;
    }
    return frag;
  }

  // ---------- sidebar ----------
  function renderSidebar() {
    updateTabBadge();
    const list = document.getElementById('qz-set-list');
    list.innerHTML = '';

    const all = allQuestions();
    const wrongCount = all.filter((x) => x.q.stats && x.q.stats.lastResult === false).length;
    const starCount = all.filter((x) => x.q.starred).length;
    const bw = document.getElementById('qz-smart-wrong');
    const bs = document.getElementById('qz-smart-star');
    bw.textContent = `↻ 全部錯題${wrongCount ? ` (${wrongCount})` : ''}`;
    bs.textContent = `★ 星號題${starCount ? ` (${starCount})` : ''}`;
    bw.classList.toggle('active', activeSetId === '__wrong__');
    bs.classList.toggle('active', activeSetId === '__star__');

    const q = setSearch.trim().toLowerCase();
    const sets = sortedSets().filter((s) => {
      if (!q) return true;
      const noteText = (s.sourceNoteIds || []).map(noteLabel).filter(Boolean).join(' ');
      return `${s.title} ${s.sourceLabel || ''} ${noteText}`.toLowerCase().includes(q);
    });

    if (!sets.length) {
      list.append(LH.el('div', { class: 'tree-empty' }, doc.sets.length ? '沒有符合篩選的題組。' : '尚未建立題組。點上方「＋ 出題／匯入題組」，可直接把 NotebookLM 的測驗匯入這裡。'));
      return;
    }

    for (const s of sets) {
      const st = setStats(s);
      const row = LH.el('div', {
        class: 'qz-set-row' + (activeSetId === s.id ? ' selected' : ''),
        onclick: () => {
          activeSetId = s.id;
          mode = 'overview';
          typeFilter = 'all';
          statusFilter = 'all';
          render();
        },
      },
        LH.el('div', { class: 'qz-set-top' },
          LH.el('span', { class: 'qz-set-title' }, s.title),
          LH.el('span', { class: 'qz-set-count mono' }, `${st.total}題`),
        ),
        LH.el('div', { class: 'qz-set-meta' },
          s.sourceLabel ? LH.el('span', { class: 'qz-src-tag' }, s.sourceLabel) : null,
          st.acc != null ? LH.el('span', { class: 'status' }, `最近正確率 ${st.acc}%`) : LH.el('span', { class: 'status' }, '尚未作答'),
          st.wrong ? LH.el('span', { class: 'qz-wrong-badge' }, `錯 ${st.wrong}`) : null,
        ),
      );
      list.append(row);
    }
  }

  // ---------- main content router ----------
  function render() {
    renderSidebar();
    const host = document.getElementById('qz-content');
    host.innerHTML = '';

    if (mode === 'practice' && session) {
      renderPractice(host);
      return;
    }
    if (mode === 'summary' && session) {
      renderSummary(host);
      return;
    }

    if (activeSetId === '__wrong__' || activeSetId === '__star__') {
      renderSmartOverview(host, activeSetId === '__wrong__' ? 'wrong' : 'star');
      return;
    }

    const s = findSet(activeSetId);
    if (!s) {
      renderEmptyWelcome(host);
      return;
    }
    renderSetOverview(host, s);
  }

  function renderEmptyWelcome(host) {
    host.append(LH.el('div', { class: 'qz-welcome' },
      LH.el('div', { class: 'kicker accent' }, 'NOTEBOOKLM + LAWHOW 測驗中心'),
      LH.el('h2', {}, '在這裡練習單選、多選、是非與案例題'),
      LH.el('p', { class: 'hint' }, '可直接複製「出題 Prompt」貼給原本的 NotebookLM，拿到 JSON 後一鍵匯入；解析內的法條（例如 §184、刑 §277）可點擊跳回筆記對照。'),
      LH.el('div', { class: 'qz-welcome-btns' },
        LH.el('button', { class: 'btn primary', onclick: () => openImportModal('prompt') }, '1. 產生 NotebookLM 出題 Prompt'),
        LH.el('button', { class: 'btn', onclick: () => openImportModal('import') }, '2. 直接貼上 JSON 匯入'),
        LH.el('button', { class: 'btn btn-secondary', onclick: createEmptySet }, '建立空白題組'),
      ),
    ));
  }

  function renderSmartOverview(host, kind) {
    const isWrong = kind === 'wrong';
    const items = allQuestions().filter((x) => isWrong ? (x.q.stats && x.q.stats.lastResult === false) : x.q.starred);
    const title = isWrong ? '全部錯題複習' : '全部星號重點題';
    const desc = isWrong ? '自動彙整所有題組中「最近一次答錯」的題目。' : '自動彙整所有題組中標記 ★ 的題目。';

    host.append(LH.el('div', { class: 'qz-head' },
      LH.el('div', { class: 'qz-head-info' },
        LH.el('div', { class: 'kicker accent' }, '跨題組彙整'),
        LH.el('h2', { class: 'qz-title' }, title),
        LH.el('div', { class: 'hint' }, desc),
      ),
      LH.el('div', { class: 'qz-head-actions' },
        LH.el('button', {
          class: 'btn primary',
          disabled: !items.length,
          onclick: () => startSession(title, '__' + kind + '__', kind, items),
        }, `開始練習（${items.length} 題）`),
      ),
    ));

    if (!items.length) {
      host.append(LH.el('div', { class: 'qz-empty-list' }, isWrong ? '目前沒有錯題，保持下去！' : '目前沒有星號題目，在題目旁點 ★ 即可收藏。'));
      return;
    }

    const wrap = LH.el('div', { class: 'qz-qlist' });
    items.forEach((it, idx) => wrap.append(renderQuestionCard(it.setId, it.q, idx, it.setTitle)));
    host.append(wrap);
  }

  function renderSetOverview(host, s) {
    const st = setStats(s);
    const header = LH.el('div', { class: 'qz-head' },
      LH.el('div', { class: 'qz-head-info' },
        LH.el('div', { class: 'qz-head-meta' },
          LH.el('input', {
            class: 'qz-title-input',
            value: s.title,
            spellcheck: 'false',
            onchange: async (e) => {
              const updated = await LH.api.quiz.updateSet(s.id, { title: e.target.value.trim() || '未命名題組' });
              replaceSet(updated);
              renderSidebar();
            },
          }),
        ),
        LH.el('div', { class: 'qz-head-sub' },
          LH.el('input', {
            class: 'qz-src-input',
            value: s.sourceLabel || '',
            placeholder: '來源標籤（如 NotebookLM 筆記本名稱）',
            spellcheck: 'false',
            onchange: async (e) => {
              const updated = await LH.api.quiz.updateSet(s.id, { sourceLabel: e.target.value.trim() });
              replaceSet(updated);
              renderSidebar();
            },
          }),
          ...(s.sourceNoteIds || []).map((nid) => {
            const lbl = noteLabel(nid);
            if (!lbl) return null;
            return LH.el('span', { class: 'chip qz-note-chip', title: '跳到這則課堂筆記', onclick: () => LH.app.jumpToClassNote(nid) }, lbl);
          }).filter(Boolean),
        ),
      ),
      LH.el('div', { class: 'qz-head-actions' },
        LH.el('button', {
          class: 'btn primary',
          disabled: !s.questions.length,
          onclick: () => startSession(s.title, s.id, 'all', s.questions.map((q) => ({ setId: s.id, q }))),
        }, '開始測驗'),
        st.wrong ? LH.el('button', {
          class: 'btn',
          onclick: () => startSession(`${s.title} · 錯題`, s.id, 'wrong', s.questions.filter((q) => q.stats && q.stats.lastResult === false).map((q) => ({ setId: s.id, q }))),
        }, `重練錯題 (${st.wrong})`) : null,
        st.starred ? LH.el('button', {
          class: 'btn',
          onclick: () => startSession(`${s.title} · 星號`, s.id, 'starred', s.questions.filter((q) => q.starred).map((q) => ({ setId: s.id, q }))),
        }, `星號題 (${st.starred})`) : null,
      ),
    );
    host.append(header);

    // Stats strip
    host.append(LH.el('div', { class: 'qz-stats-strip' },
      statBox('總題數', st.total),
      statBox('已作答', st.answered),
      statBox('最近正確率', st.acc != null ? `${st.acc}%` : '—'),
      statBox('待加強錯題', st.wrong),
      statBox('星號重點', st.starred),
    ));

    // Toolbar
    const filterBar = LH.el('div', { class: 'qz-toolbar' },
      segControl([
        ['all', '全部'],
        ['single', '單選'],
        ['multiple', '多選'],
        ['tf', '是非'],
        ['short', '簡答'],
      ], typeFilter, (v) => { typeFilter = v; render(); }),
      segControl([
        ['all', '所有狀態'],
        ['wrong', '錯題'],
        ['star', '星號'],
      ], statusFilter, (v) => { statusFilter = v; render(); }),
      LH.el('span', { class: 'spacer' }),
      LH.el('button', { class: 'btn btn-secondary', onclick: () => openQuestionEditor(s.id, null) }, '＋ 新增題目'),
      LH.el('button', { class: 'btn btn-secondary', onclick: () => openImportModal('import', s.id) }, '匯入到此題組'),
      LH.el('button', { class: 'btn btn-secondary', onclick: () => LH.api.quiz.exportJson(s.id) }, '匯出 JSON'),
      LH.el('button', {
        class: 'btn btn-secondary danger',
        onclick: async () => {
          const r = await LH.api.quiz.deleteSet(s.id);
          if (r && r.deleted) {
            doc.sets = doc.sets.filter((x) => x.id !== s.id);
            const next = sortedSets()[0];
            activeSetId = next ? next.id : null;
            render();
          }
        },
      }, '刪除'),
    );
    host.append(filterBar);

    const filtered = s.questions.filter((q) => {
      if (typeFilter !== 'all' && q.type !== typeFilter) return false;
      if (statusFilter === 'wrong' && !(q.stats && q.stats.lastResult === false)) return false;
      if (statusFilter === 'star' && !q.starred) return false;
      return true;
    });

    if (!filtered.length) {
      host.append(LH.el('div', { class: 'qz-empty-list' }, s.questions.length ? '目前篩選條件下沒有題目。' : '這個題組還是空的。你可以點「匯入到此題組」貼上 NotebookLM 產出的 JSON，或手動新增題目。'));
      return;
    }

    const wrap = LH.el('div', { class: 'qz-qlist' });
    filtered.forEach((q, idx) => wrap.append(renderQuestionCard(s.id, q, idx, null)));
    host.append(wrap);
  }

  function statBox(label, value) {
    return LH.el('div', { class: 'qz-stat-box' },
      LH.el('div', { class: 'kicker' }, label),
      LH.el('div', { class: 'qz-stat-val mono' }, String(value)),
    );
  }

  function segControl(options, active, onPick) {
    const seg = LH.el('div', { class: 'dgm-seg' });
    for (const [val, label] of options) {
      seg.append(LH.el('button', {
        type: 'button',
        class: active === val ? 'active' : '',
        onclick: () => onPick(val),
      }, label));
    }
    return seg;
  }

  function renderQuestionCard(setId, q, idx, setTitle) {
    const statusCls = q.stats && q.stats.attempts > 0 ? (q.stats.lastResult ? 'ok' : 'bad') : '';
    const statusTxt = q.stats && q.stats.attempts > 0 ? (q.stats.lastResult ? '✓ 上次答對' : '× 上次答錯') : '';
    return LH.el('div', { class: 'qz-qcard' },
      LH.el('div', { class: 'qz-qcard-head' },
        LH.el('span', { class: 'qz-qnum mono' }, String(idx + 1).padStart(2, '0')),
        LH.el('span', { class: `qz-badge qz-type-${q.type}` }, Q.TYPE_LABELS[q.type] || q.type),
        LH.el('span', { class: 'qz-badge subtle' }, Q.DIFF_LABELS[q.difficulty] || '中等'),
        setTitle ? LH.el('span', { class: 'qz-src-tag' }, setTitle) : null,
        statusTxt ? LH.el('span', { class: `qz-res-tag ${statusCls}` }, statusTxt) : null,
        LH.el('span', { class: 'spacer' }),
        LH.el('button', {
          class: 'mini' + (q.starred ? ' starred' : ''),
          title: '標記星號',
          onclick: async () => {
            const updated = await LH.api.quiz.toggleStar(setId, q.id);
            replaceSet(updated);
            render();
          },
        }, q.starred ? '★' : '☆'),
        LH.el('button', { class: 'mini', title: '編輯題目', onclick: () => openQuestionEditor(setId, q.id) }, '✎'),
        LH.el('button', {
          class: 'mini danger',
          title: '刪除題目',
          onclick: async () => {
            const updated = await LH.api.quiz.deleteQuestion(setId, q.id);
            replaceSet(updated);
            render();
          },
        }, '×'),
      ),
      LH.el('div', { class: 'qz-qcard-stem' }, renderRichText(q.question, q.refs)),
      LH.el('div', { class: 'qz-qcard-foot' },
        LH.el('span', { class: 'status' }, q.type === 'short' ? '答案：（點擊開始練習可查看擬答）' : `正解：${Q.formatAnswerText(q)}`),
        LH.el('span', { class: 'spacer' }),
        LH.el('button', {
          class: 'link-btn',
          onclick: () => startSession('單題練習', setId, 'single', [{ setId, q }]),
        }, '練習此題 →'),
      ),
    );
  }

  // ---------- practice ----------
  function startSession(title, setId, practiceMode, items) {
    if (!items || !items.length) return;
    session = {
      title,
      setId,
      mode: practiceMode,
      items,
      index: 0,
      answers: new Map(),
      results: new Map(),
      shortDraft: new Map(),
      revealed: new Set(),
      orders: new Map(items.map((it) => [it.q.id, Q.optionOrder(it.q)])),
    };
    mode = 'practice';
    render();
  }

  function renderPractice(host) {
    const item = session.items[session.index];
    const q = item.q;
    const total = session.items.length;
    const pct = Math.round(((session.index + 1) / total) * 100);
    const res = session.results.get(q.id) || null;
    const answered = res !== null;
    const curAns = session.answers.get(q.id);
    const order = session.orders.get(q.id);
    const letterOf = (i) => Q.LETTERS[order.indexOf(i)] || String(order.indexOf(i) + 1);

    const top = LH.el('div', { class: 'qz-p-top' },
      LH.el('button', { class: 'btn btn-secondary', onclick: () => { mode = 'overview'; render(); } }, '← 返回'),
      LH.el('span', { class: 'qz-p-title' }, session.title),
      LH.el('span', { class: 'spacer' }),
      LH.el('span', { class: 'mono qz-p-counter' }, `${session.index + 1} / ${total}`),
      LH.el('button', {
        class: 'mini' + (q.starred ? ' starred' : ''),
        title: '標記星號',
        onclick: async () => {
          const updated = await LH.api.quiz.toggleStar(item.setId, q.id);
          replaceSet(updated);
          const fresh = updated.questions.find((x) => x.id === q.id);
          if (fresh) item.q = fresh;
          render();
        },
      }, q.starred ? '★' : '☆'),
    );
    host.append(top);
    host.append(LH.el('div', { class: 'qz-progress' }, LH.el('div', { class: 'qz-progress-fill', style: `width:${pct}%` })));

    const body = LH.el('div', { class: 'qz-p-body' });
    body.append(LH.el('div', { class: 'qz-p-badges' },
      LH.el('span', { class: `qz-badge qz-type-${q.type}` }, Q.TYPE_LABELS[q.type]),
      LH.el('span', { class: 'qz-badge subtle' }, Q.DIFF_LABELS[q.difficulty] || '中等'),
      q.type === 'multiple' ? LH.el('span', { class: 'hint' }, '可複選，選完請按「送出答案」') : null,
    ));

    body.append(LH.el('div', { class: 'qz-p-stem' }, renderRichText(q.question, q.refs)));

    // answer controls by type
    if (q.type === 'single' || q.type === 'multiple') {
      const isMulti = q.type === 'multiple';
      const selected = isMulti ? new Set(Array.isArray(curAns) ? curAns : []) : curAns;
      const expected = isMulti ? new Set(Array.isArray(q.answer) ? q.answer : []) : new Set([q.answer]);
      const optBox = LH.el('div', { class: 'qz-options' });
      order.forEach((i) => {
        const optText = q.options[i];
        const isPicked = isMulti ? selected.has(i) : selected === i;
        const isRight = expected.has(i);
        let cls = 'qz-opt';
        if (isPicked) cls += ' picked';
        if (answered) {
          if (isRight) cls += ' right';
          else if (isPicked && !isRight) cls += ' wrong';
        }
        optBox.append(LH.el('button', {
          type: 'button',
          class: cls,
          disabled: answered,
          onclick: () => {
            if (isMulti) {
              const next = new Set(Array.isArray(session.answers.get(q.id)) ? session.answers.get(q.id) : []);
              if (next.has(i)) next.delete(i);
              else next.add(i);
              session.answers.set(q.id, [...next].sort((a, b) => a - b));
            } else {
              session.answers.set(q.id, i);
            }
            render();
          },
        },
          LH.el('span', { class: 'qz-opt-key mono' }, isMulti ? (isPicked ? '☑' : '☐') : letterOf(i)),
          LH.el('span', { class: 'qz-opt-letter mono' }, isMulti ? `${letterOf(i)}.` : ''),
          LH.el('span', { class: 'qz-opt-text' }, optText),
          answered && isRight ? LH.el('span', { class: 'qz-opt-mark ok' }, '正解') : null,
          answered && isPicked && !isRight ? LH.el('span', { class: 'qz-opt-mark bad' }, '誤選') : null,
          answered && !isPicked && isRight && isMulti ? LH.el('span', { class: 'qz-opt-mark warn' }, '漏選') : null,
        ));
      });
      body.append(optBox);

      if (!answered) {
        const canSubmit = isMulti ? (Array.isArray(curAns) && curAns.length > 0) : (curAns != null);
        body.append(LH.el('div', { class: 'qz-submit-row' },
          LH.el('button', {
            class: 'btn primary',
            disabled: !canSubmit,
            onclick: () => submitCurrentAnswer(),
          }, '送出答案'),
        ));
      }
    } else if (q.type === 'tf') {
      const tfRow = LH.el('div', { class: 'qz-tf-row' });
      for (const [val, lbl] of [[true, '○ 正確'], [false, '× 錯誤']]) {
        let cls = 'btn qz-tf-btn';
        if (curAns === val) cls += ' picked';
        if (answered) {
          if (q.answer === val) cls += ' right';
          else if (curAns === val) cls += ' wrong';
        }
        tfRow.append(LH.el('button', {
          type: 'button',
          class: cls,
          disabled: answered,
          onclick: () => {
            session.answers.set(q.id, val);
            submitCurrentAnswer();
          },
        }, lbl));
      }
      body.append(tfRow);
    } else {
      // short / case answer
      const ta = LH.el('textarea', {
        class: 'qz-short-area',
        rows: 5,
        placeholder: '先寫下你的答題架構或爭點（選填），再按「顯示參考答案」…',
        disabled: answered,
      });
      ta.value = session.shortDraft.get(q.id) || '';
      ta.addEventListener('input', (e) => session.shortDraft.set(q.id, e.target.value));
      body.append(ta);

      if (!session.revealed.has(q.id) && !answered) {
        body.append(LH.el('div', { class: 'qz-submit-row' },
          LH.el('button', {
            class: 'btn primary',
            onclick: () => { session.revealed.add(q.id); render(); },
          }, '顯示參考答案'),
        ));
      } else {
        body.append(LH.el('div', { class: 'qz-ref-answer' },
          LH.el('div', { class: 'kicker accent' }, '參考擬答'),
          LH.el('div', { class: 'qz-exp-text' }, renderRichText(q.answer || '（無參考答案）', q.refs)),
          q.explanation ? LH.el('div', { class: 'qz-exp-sub' },
            LH.el('div', { class: 'kicker' }, '補充解析'),
            LH.el('div', { class: 'qz-exp-text' }, renderRichText(q.explanation)),
          ) : null,
        ));
        if (!answered) {
          body.append(LH.el('div', { class: 'qz-submit-row' },
            LH.el('button', { class: 'btn primary', onclick: () => markShortResult(true) }, '✓ 我答對了'),
            LH.el('button', { class: 'btn danger', onclick: () => markShortResult(false) }, '× 再練一次（加入錯題）'),
          ));
        }
      }
    }

    // Explanation panel after answering objective questions
    if (answered && q.type !== 'short') {
      const ok = !!res.correct;
      let headline = ok ? '✓ 回答正確！' : '× 回答錯誤';
      if (q.type === 'multiple' && !ok) {
        const parts = [];
        if (res.missed && res.missed.length) parts.push(`漏選 ${res.missed.map(letterOf).sort().join('、')}`);
        if (res.extra && res.extra.length) parts.push(`誤選 ${res.extra.map(letterOf).sort().join('、')}`);
        if (parts.length) headline += `（${parts.join('；')}）`;
      }
      body.append(LH.el('div', { class: `qz-exp-card ${ok ? 'ok' : 'bad'}` },
        LH.el('div', { class: 'qz-exp-head' }, headline),
        LH.el('div', { class: 'qz-exp-ans' }, `正確答案：${Q.formatAnswerText(q, order)}`),
        q.explanation ? LH.el('div', { class: 'qz-exp-text' }, renderRichText(q.explanation, q.refs)) : null,
      ));
    } else if (answered && q.type === 'short') {
      body.append(LH.el('div', { class: `qz-exp-card ${res.correct ? 'ok' : 'bad'}` },
        LH.el('div', { class: 'qz-exp-head' }, res.correct ? '✓ 已標記為答對' : '× 已加入錯題清單'),
      ));
    }

    host.append(body);

    const foot = LH.el('div', { class: 'qz-p-foot' },
      LH.el('button', {
        class: 'btn',
        disabled: session.index === 0,
        onclick: () => { session.index -= 1; render(); },
      }, '← 上一題'),
      LH.el('span', { class: 'spacer' }),
      session.index < total - 1
        ? LH.el('button', {
            class: 'btn primary',
            onclick: () => { session.index += 1; render(); },
          }, '下一題 →')
        : LH.el('button', {
            class: 'btn primary',
            onclick: () => finishSession(),
          }, '完成並查看成績'),
    );
    host.append(foot);
  }

  async function submitCurrentAnswer() {
    const item = session.items[session.index];
    const q = item.q;
    const val = session.answers.get(q.id);
    const res = Q.gradeQuestion(q, val);
    session.results.set(q.id, res);
    if (res.gradable) {
      const updated = await LH.api.quiz.recordAnswer(item.setId, q.id, res.correct);
      replaceSet(updated);
      const fresh = updated && updated.questions.find((x) => x.id === q.id);
      if (fresh) item.q = fresh;
    }
    render();
  }

  async function markShortResult(isCorrect) {
    const item = session.items[session.index];
    const q = item.q;
    session.results.set(q.id, { gradable: true, correct: isCorrect });
    const updated = await LH.api.quiz.recordAnswer(item.setId, q.id, isCorrect);
    replaceSet(updated);
    const fresh = updated && updated.questions.find((x) => x.id === q.id);
    if (fresh) item.q = fresh;
    render();
  }

  async function finishSession() {
    let correct = 0, gradable = 0;
    for (const it of session.items) {
      const r = session.results.get(it.q.id);
      if (r && r.correct != null) {
        gradable += 1;
        if (r.correct) correct += 1;
      }
    }
    if (gradable > 0) {
      const rec = await LH.api.quiz.recordAttempt({
        setId: session.setId,
        mode: session.mode,
        score: correct,
        total: session.items.length,
        gradableTotal: gradable,
      });
      doc.attempts.push(rec);
    }
    mode = 'summary';
    render();
  }

  function renderSummary(host) {
    const wrongItems = [];
    let correct = 0, graded = 0;
    for (const it of session.items) {
      const r = session.results.get(it.q.id);
      if (r && r.correct != null) {
        graded += 1;
        if (r.correct) correct += 1;
        else wrongItems.push(it);
      }
    }
    const pct = graded ? Math.round((correct / graded) * 100) : 0;

    host.append(LH.el('div', { class: 'qz-welcome' },
      LH.el('div', { class: 'kicker accent' }, '測驗完成'),
      LH.el('h2', { class: 'mono qz-score-big' }, graded ? `${pct}%（${correct} / ${graded}）` : '已完成瀏覽'),
      LH.el('p', { class: 'hint' }, `${session.title} · 共 ${session.items.length} 題，錯題 ${wrongItems.length} 題`),
      LH.el('div', { class: 'qz-welcome-btns' },
        wrongItems.length ? LH.el('button', {
          class: 'btn primary',
          onclick: () => startSession(`${session.title} · 錯題重練`, session.setId, 'wrong', wrongItems),
        }, `重練本次錯題（${wrongItems.length}）`) : null,
        LH.el('button', {
          class: 'btn',
          onclick: () => startSession(session.title, session.setId, session.mode, session.items),
        }, '再測一次'),
        LH.el('button', { class: 'btn btn-secondary', onclick: () => { mode = 'overview'; render(); } }, '返回題組'),
      ),
    ));
  }

  async function createEmptySet() {
    const s = await LH.api.quiz.createSet({ title: '新測驗題組', sourceLabel: '手動建立', questions: [] });
    replaceSet(s);
    activeSetId = s.id;
    mode = 'overview';
    render();
  }

  // ---------- NotebookLM prompt + JSON import modal ----------
  function sortedClassNotes() {
    return [...LH.state.notes.classNotes].sort((a, b) => (b.updatedAt > a.updatedAt ? 1 : -1));
  }

  function renderNoteChecklists() {
    const notes = sortedClassNotes();
    const fill = (containerId, setObj, onChange) => {
      const box = document.getElementById(containerId);
      box.innerHTML = '';
      if (!notes.length) {
        box.append(LH.el('div', { class: 'hint' }, '尚無課堂筆記'));
        return;
      }
      for (const n of notes) {
        const lbl = [n.week, n.title || '未命名筆記'].filter(Boolean).join(' · ');
        const cb = LH.el('input', { type: 'checkbox' });
        cb.checked = setObj.has(n.id);
        cb.addEventListener('change', () => {
          if (cb.checked) setObj.add(n.id);
          else setObj.delete(n.id);
          if (onChange) onChange();
        });
        box.append(LH.el('label', { class: 'qz-check-item' },
          cb,
          LH.el('span', { class: 'qz-check-label' }, lbl),
          n.articleIds && n.articleIds.length ? LH.el('span', { class: 'status' }, `${n.articleIds.length}條`) : null,
        ));
      }
    };
    fill('qz-p-notes', promptNoteIds, () => {
      const ids = [];
      for (const nid of promptNoteIds) {
        const n = LH.state.notes.classNotes.find((x) => x.id === nid);
        if (n && n.articleIds) ids.push(...n.articleIds);
      }
      const unique = [...new Set(ids)].map((id) => U.refLabel(id, null));
      if (unique.length) document.getElementById('qz-p-focus').value = unique.join('、');
      refreshPromptPreview();
    });
    fill('qz-i-notes', importNoteIds, null);
  }

  function refreshPromptPreview() {
    const out = document.getElementById('qz-p-output');
    out.value = Q.buildNotebookLMPrompt({
      title: document.getElementById('qz-p-title').value.trim() || '台灣法律測驗',
      counts: {
        single: Number(document.getElementById('qz-p-single').value) || 0,
        multiple: Number(document.getElementById('qz-p-multiple').value) || 0,
        tf: Number(document.getElementById('qz-p-tf').value) || 0,
        short: Number(document.getElementById('qz-p-short').value) || 0,
      },
      difficulty: document.getElementById('qz-p-diff').value,
      lawFocus: document.getElementById('qz-p-focus').value.trim(),
      extraInstructions: document.getElementById('qz-p-extra').value.trim(),
    });
  }

  function refreshImportPreview() {
    const raw = document.getElementById('qz-i-raw').value;
    const summary = document.getElementById('qz-i-summary');
    const warnBox = document.getElementById('qz-i-warnings');
    const errEl = document.getElementById('qz-i-error');
    const btn = document.getElementById('qz-i-submit');
    warnBox.innerHTML = '';
    errEl.textContent = '';

    if (!raw.trim()) {
      lastParsed = null;
      summary.textContent = '貼上 NotebookLM 回傳的 JSON 後會自動解析與檢查格式。';
      btn.disabled = true;
      return;
    }

    const res = Q.parseQuizImport(raw);
    lastParsed = res;
    if (!res.ok) {
      summary.textContent = '尚未解析成功';
      errEl.textContent = res.error;
      btn.disabled = true;
      return;
    }
    const counts = { single: 0, multiple: 0, tf: 0, short: 0 };
    for (const q of res.questions) counts[q.type] = (counts[q.type] || 0) + 1;
    const parts = Object.entries(counts).filter(([, c]) => c > 0).map(([t, c]) => `${Q.TYPE_LABELS[t]} ${c}`);
    summary.textContent = `解析成功：${res.sets.length > 1 ? `${res.sets.length} 份測驗，` : ''}共 ${res.questions.length} 題（${parts.join('、')}）${res.title ? ` · 標題「${res.title}」` : ''}`;
    for (const w of res.warnings) warnBox.append(LH.el('div', { class: 'qz-warn' }, '⚠ ' + w));
    btn.disabled = false;
  }

  function setImportTab(tab) {
    document.querySelectorAll('#qz-imp-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    document.getElementById('qz-imp-tab-prompt').hidden = tab !== 'prompt';
    document.getElementById('qz-imp-tab-import').hidden = tab !== 'import';
    if (tab === 'prompt') refreshPromptPreview();
    else refreshImportPreview();
  }

  function openImportModal(tab = 'prompt', targetSetId = '__new__') {
    const sel = document.getElementById('qz-i-target');
    sel.innerHTML = '<option value="__new__">建立新題組</option>';
    for (const s of sortedSets()) {
      sel.append(LH.el('option', { value: s.id }, `加入：${s.title}（${s.questions.length} 題）`));
    }
    sel.value = targetSetId && findSet(targetSetId) ? targetSetId : '__new__';
    const isNew = sel.value === '__new__';
    document.getElementById('qz-i-title-wrap').hidden = !isNew;
    document.getElementById('qz-i-source-wrap').hidden = !isNew;
    document.getElementById('qz-i-notes-wrap').hidden = !isNew;

    if (LH.state.currentClassNoteId) {
      promptNoteIds = new Set([LH.state.currentClassNoteId]);
      importNoteIds = new Set([LH.state.currentClassNoteId]);
    }
    renderNoteChecklists();
    document.getElementById('qz-p-msg').textContent = '';
    setImportTab(tab);
    document.getElementById('qz-import-modal').hidden = false;
  }

  // ---------- manual question editor ----------
  function renderEditOptions() {
    const type = editCtx.type;
    document.getElementById('qz-ed-opts-wrap').hidden = !(type === 'single' || type === 'multiple');
    document.getElementById('qz-ed-tf-wrap').hidden = type !== 'tf';
    document.getElementById('qz-ed-short-wrap').hidden = type !== 'short';
    document.getElementById('qz-ed-opts-label').textContent = type === 'multiple' ? '選項（可勾選多個正確答案）' : '選項（擇一作為正確答案）';

    const box = document.getElementById('qz-ed-opts');
    box.innerHTML = '';
    if (type !== 'single' && type !== 'multiple') return;

    editCtx.options.forEach((opt, i) => {
      const picker = LH.el('input', { type: type === 'multiple' ? 'checkbox' : 'radio', name: 'qz-ed-ans' });
      picker.checked = !!opt.correct;
      picker.addEventListener('change', () => {
        if (type === 'single') editCtx.options.forEach((o, j) => (o.correct = j === i));
        else opt.correct = picker.checked;
      });
      const inp = LH.el('input', { type: 'text', value: opt.text, placeholder: `選項 ${Q.LETTERS[i] || i + 1}` });
      inp.addEventListener('input', (e) => (opt.text = e.target.value));
      box.append(LH.el('div', { class: 'qz-ed-opt-row' },
        picker,
        LH.el('span', { class: 'mono qz-opt-letter' }, `${Q.LETTERS[i] || i + 1}.`),
        inp,
        LH.el('button', {
          type: 'button',
          class: 'mini danger',
          disabled: editCtx.options.length <= 2,
          onclick: () => { editCtx.options.splice(i, 1); renderEditOptions(); },
        }, '×'),
      ));
    });
  }

  function openQuestionEditor(setId, qId) {
    const s = findSet(setId);
    if (!s) return;
    const existing = qId ? s.questions.find((x) => x.id === qId) : null;
    const type = existing ? existing.type : 'single';
    let options = [
      { text: '', correct: true },
      { text: '', correct: false },
      { text: '', correct: false },
      { text: '', correct: false },
    ];
    if (existing && (type === 'single' || type === 'multiple') && existing.options.length) {
      const ansSet = new Set(Array.isArray(existing.answer) ? existing.answer : [existing.answer]);
      options = existing.options.map((t, i) => ({ text: t, correct: ansSet.has(i) }));
    }
    editCtx = {
      setId,
      qId: existing ? existing.id : null,
      type,
      tfValue: existing && type === 'tf' ? !!existing.answer : true,
      options,
    };
    document.getElementById('qz-ed-heading').textContent = existing ? '編輯題目' : '新增題目';
    document.getElementById('qz-ed-type').value = type;
    document.getElementById('qz-ed-diff').value = existing ? existing.difficulty : 'medium';
    document.getElementById('qz-ed-refs').value = existing && existing.refs ? existing.refs.map((id) => U.refLabel(id, null)).join(', ') : '';
    document.getElementById('qz-ed-stem').value = existing ? existing.question : '';
    document.getElementById('qz-ed-exp').value = existing ? existing.explanation : '';
    document.getElementById('qz-ed-short-ans').value = existing && type === 'short' ? String(existing.answer || '') : '';
    document.getElementById('qz-ed-err').textContent = '';
    document.querySelectorAll('#qz-ed-tf-seg button').forEach((b) => b.classList.toggle('active', (b.dataset.tf === 'true') === editCtx.tfValue));
    renderEditOptions();
    document.getElementById('qz-edit-modal').hidden = false;
  }

  async function saveQuestionEditor() {
    const err = document.getElementById('qz-ed-err');
    const stem = document.getElementById('qz-ed-stem').value.trim();
    if (!stem) { err.textContent = '請輸入題幹'; return; }
    const type = editCtx.type;
    const exp = document.getElementById('qz-ed-exp').value.trim();
    const diff = document.getElementById('qz-ed-diff').value;
    const rawRefs = document.getElementById('qz-ed-refs').value;
    // numbers typed into the 條號 field mean the law being viewed; running text must name its law
    const typed = rawRefs.split(/[,，、;；\s]*[,，、;；][,，、;；\s]*/).map((r) => U.parseRefInput(r.replace('§', ''), LH.state.currentLaw || 'civil')).filter(Boolean);
    const refs = [...new Set([...typed, ...Q.extractInlineRefs(rawRefs + '\n' + stem + '\n' + exp)])];

    let options = [];
    let answer = null;
    if (type === 'single' || type === 'multiple') {
      const cleaned = editCtx.options.map((o) => ({ text: o.text.trim(), correct: !!o.correct })).filter((o) => o.text);
      if (cleaned.length < 2) { err.textContent = '請至少輸入 2 個選項'; return; }
      options = cleaned.map((o) => o.text);
      const picked = cleaned.map((o, i) => (o.correct ? i : -1)).filter((i) => i >= 0);
      if (!picked.length) { err.textContent = '請勾選正確答案'; return; }
      answer = type === 'single' ? picked[0] : picked;
    } else if (type === 'tf') {
      answer = !!editCtx.tfValue;
    } else {
      answer = document.getElementById('qz-ed-short-ans').value.trim();
    }

    const payload = { type, question: stem, options, answer, explanation: exp, difficulty: diff, refs };
    let updated;
    if (editCtx.qId) updated = await LH.api.quiz.updateQuestion(editCtx.setId, editCtx.qId, payload);
    else updated = await LH.api.quiz.addQuestions(editCtx.setId, [payload]);
    replaceSet(updated);
    document.getElementById('qz-edit-modal').hidden = true;
    render();
  }

  function closeModals() {
    document.getElementById('qz-import-modal').hidden = true;
    document.getElementById('qz-edit-modal').hidden = true;
  }

  function onShow() {
    render();
  }

  async function init() {
    const snap = await LH.api.quiz.snapshot();
    doc = snap && Array.isArray(snap.sets) ? snap : { sets: [], attempts: [] };
    const first = sortedSets()[0];
    if (first) activeSetId = first.id;

    // sidebar controls
    document.getElementById('qz-open-import').addEventListener('click', () => openImportModal('prompt'));
    document.getElementById('qz-smart-wrong').addEventListener('click', () => { activeSetId = '__wrong__'; mode = 'overview'; render(); });
    document.getElementById('qz-smart-star').addEventListener('click', () => { activeSetId = '__star__'; mode = 'overview'; render(); });
    document.getElementById('qz-set-search').addEventListener('input', (e) => { setSearch = e.target.value; renderSidebar(); });

    // import modal
    document.getElementById('qz-imp-close').addEventListener('click', () => (document.getElementById('qz-import-modal').hidden = true));
    document.getElementById('qz-import-modal').addEventListener('click', (e) => {
      if (e.target.id === 'qz-import-modal') e.target.hidden = true;
    });
    document.getElementById('qz-imp-open-app').addEventListener('click', () => LH.api.notebook.openWindow());
    document.getElementById('qz-imp-open-nlm').addEventListener('click', () => LH.api.shell.openExternal(NLM_URL));
    document.querySelectorAll('#qz-imp-tabs button').forEach((b) => b.addEventListener('click', () => setImportTab(b.dataset.tab)));
    ['qz-p-title', 'qz-p-single', 'qz-p-multiple', 'qz-p-tf', 'qz-p-short', 'qz-p-diff', 'qz-p-focus', 'qz-p-extra'].forEach((id) => {
      document.getElementById(id).addEventListener('input', refreshPromptPreview);
      document.getElementById(id).addEventListener('change', refreshPromptPreview);
    });
    document.getElementById('qz-p-copy').addEventListener('click', async () => {
      await navigator.clipboard.writeText(document.getElementById('qz-p-output').value);
      document.getElementById('qz-p-msg').textContent = '已複製 Prompt！貼到 NotebookLM 對話框，再把回傳的 JSON 複製回來匯入。';
    });
    document.getElementById('qz-p-next').addEventListener('click', () => {
      const t = document.getElementById('qz-p-title').value.trim();
      if (t && !document.getElementById('qz-i-title').value.trim()) document.getElementById('qz-i-title').value = t;
      setImportTab('import');
    });

    document.getElementById('qz-i-target').addEventListener('change', (e) => {
      const isNew = e.target.value === '__new__';
      document.getElementById('qz-i-title-wrap').hidden = !isNew;
      document.getElementById('qz-i-source-wrap').hidden = !isNew;
      document.getElementById('qz-i-notes-wrap').hidden = !isNew;
    });
    document.getElementById('qz-i-raw').addEventListener('input', refreshImportPreview);
    document.getElementById('qz-i-paste').addEventListener('click', async () => {
      const text = await navigator.clipboard.readText();
      document.getElementById('qz-i-raw').value = text || '';
      refreshImportPreview();
    });
    document.getElementById('qz-i-load-file').addEventListener('click', async () => {
      const r = await LH.api.quiz.openJsonFile();
      if (!r || r.canceled) return;
      document.getElementById('qz-i-raw').value = r.text || '';
      refreshImportPreview();
    });
    document.getElementById('qz-i-submit').addEventListener('click', async () => {
      if (!lastParsed || !lastParsed.ok) return;
      const target = document.getElementById('qz-i-target').value;
      if (target === '__new__') {
        const typed = document.getElementById('qz-i-title').value.trim();
        const many = lastParsed.sets.length > 1; // several sets keep their own titles and are not tied to one note
        const list = lastParsed.sets.map((z) => ({ title: (!many && typed) || z.title || 'NotebookLM 測驗', questions: z.questions }));
        const { added, duplicates } = await LH.api.quiz.importSets(list, {
          sourceLabel: document.getElementById('qz-i-source').value.trim() || 'NotebookLM',
          sourceNoteIds: many ? [] : [...importNoteIds],
        });
        if (!added.length) {
          document.getElementById('qz-i-error').textContent = `這 ${duplicates} 份測驗之前都匯入過了，沒有重複加入。`;
          return;
        }
        added.forEach(replaceSet);
        activeSetId = added[0].id;
      } else {
        const updated = await LH.api.quiz.addQuestions(target, lastParsed.questions);
        replaceSet(updated);
        activeSetId = target;
      }
      document.getElementById('qz-i-raw').value = '';
      document.getElementById('qz-import-modal').hidden = true;
      mode = 'overview';
      render();
    });

    // question editor modal
    document.getElementById('qz-ed-close').addEventListener('click', () => (document.getElementById('qz-edit-modal').hidden = true));
    document.getElementById('qz-ed-cancel').addEventListener('click', () => (document.getElementById('qz-edit-modal').hidden = true));
    document.getElementById('qz-edit-modal').addEventListener('click', (e) => {
      if (e.target.id === 'qz-edit-modal') e.target.hidden = true;
    });
    document.getElementById('qz-ed-type').addEventListener('change', (e) => {
      editCtx.type = e.target.value;
      if (editCtx.type === 'single') {
        const first = editCtx.options.findIndex((o) => o.correct);
        editCtx.options.forEach((o, i) => (o.correct = i === (first >= 0 ? first : 0)));
      }
      renderEditOptions();
    });
    document.getElementById('qz-ed-add-opt').addEventListener('click', () => {
      if (editCtx.options.length >= 10) return;
      editCtx.options.push({ text: '', correct: false });
      renderEditOptions();
    });
    document.querySelectorAll('#qz-ed-tf-seg button').forEach((b) => {
      b.addEventListener('click', () => {
        editCtx.tfValue = b.dataset.tf === 'true';
        document.querySelectorAll('#qz-ed-tf-seg button').forEach((x) => x.classList.toggle('active', x === b));
      });
    });
    document.getElementById('qz-ed-save').addEventListener('click', saveQuestionEditor);

    LH.on('notes:changed', () => {
      if (LH.state.activeView === 'quiz') renderSidebar();
    });

    updateTabBadge();
  }

  LH.quiz = { init, onShow, openImportModal, closeModals };
})();
