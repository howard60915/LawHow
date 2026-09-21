// Quill setup: custom toolbar, the `lawref` citation embed, helpers.
(function () {
  'use strict';
  const LH = window.LH;
  const Quill = window.Quill;

  const Embed = Quill.import('blots/embed');
  // The label is always derived from the id, so copy/paste and old saved data
  // can never end up with a stale or missing label.
  const refLabelOf = (v) => (v.id && v.id.includes(':') ? LH.U.refLabel(v.id, null) : v.label || '');
  class LawRef extends Embed {
    static create(value) {
      const node = super.create();
      node.dataset.id = value.id || '';
      node.textContent = refLabelOf(value);
      node.setAttribute('title', value.id || '');
      return node;
    }
    static value(node) {
      const id = node.dataset.id;
      return { id, label: refLabelOf({ id, label: node.dataset.label }) };
    }
    html() {
      const v = LawRef.value(this.domNode);
      return `<span class="lawref" data-id="${v.id}">${v.label}</span>`;
    }
  }
  LawRef.blotName = 'lawref';
  LawRef.tagName = 'SPAN';
  LawRef.className = 'lawref';
  Quill.register(LawRef, true);

  // Fonts are class-based (ql-font-*); the families live in styles.css and the HTML export CSS.
  const Font = Quill.import('formats/font');
  Font.whitelist = ['ming', 'kai'];
  Quill.register(Font, true);

  const SWATCHES = ['#5980a6', '#416180', '#c0392b', '#d9a441', '#2e8b57', '#7a7a7d', '#1d1f20', ''];
  const HIGHLIGHTS = ['#d6ebff', '#f3d36b', '#e8a5b8', '#c8ecc8', '#ffe0b2', ''];

  function toolbarHtml() {
    const opts = (list) => list.map((c) => `<option value="${c}"></option>`).join('');
    return `
      <span class="ql-formats"><select class="ql-header" title="段落樣式"><option value="1"></option><option value="2"></option><option value="3"></option><option value="4"></option><option selected></option></select><select class="ql-font" title="字型"><option selected></option><option value="ming"></option><option value="kai"></option></select><select class="ql-size" title="字級"><option value="small"></option><option selected></option><option value="large"></option><option value="huge"></option></select></span>
      <span class="sep"></span>
      <span class="ql-formats"><button class="ql-bold" title="粗體 ⌘B"></button><button class="ql-italic" title="斜體 ⌘I"></button><button class="ql-underline" title="底線 ⌘U"></button><button class="ql-strike" title="刪除線"></button></span>
      <span class="ql-formats"><select class="ql-color" title="文字顏色">${opts(SWATCHES)}</select><select class="ql-background" title="螢光標記">${opts(HIGHLIGHTS)}</select></span>
      <span class="sep"></span>
      <span class="ql-formats"><button class="ql-list" value="ordered" title="編號清單"></button><button class="ql-list" value="bullet" title="項目清單"></button><button class="ql-blockquote" title="引用區塊"></button><button class="ql-indent" value="-1" title="減少縮排"></button><button class="ql-indent" value="+1" title="增加縮排"></button><select class="ql-align" title="對齊"><option selected></option><option value="center"></option><option value="right"></option></select><button class="ql-link" title="連結"></button><button class="ql-clean" title="清除格式"></button></span>
      <input class="cite-other" type="text" placeholder="引用他條…" title="輸入條號引用其他條文（如 184、15-1、刑277），Enter 插入" spellcheck="false">
      <button class="ql-cite" title="引用目前條文（⌘⇧Q）"><span class="sym">§</span><span>引用</span></button>`;
  }

  function create(editorEl, toolbarEl, { placeholder, onChange, onCite, onFocus }) {
    toolbarEl.innerHTML = toolbarHtml();
    const quill = new Quill(editorEl, {
      theme: 'snow',
      placeholder: placeholder || '在此輸入筆記…',
      modules: {
        toolbar: {
          container: toolbarEl,
          handlers: {
            cite: () => onCite && onCite(),
          },
        },
        history: { userOnly: true },
      },
    });
    quill.on('text-change', (_d, _o, source) => {
      if (source === 'user' && onChange) onChange();
    });
    const citeInput = toolbarEl.querySelector('.cite-other');
    citeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        citeInput.value = '';
        citeInput.classList.remove('bad');
        quill.focus();
        return;
      }
      if (e.key !== 'Enter') return;
      e.preventDefault();
      if (!quill.isEnabled()) return;
      const id = LH.U.parseRefInput(citeInput.value, LH.state.currentLaw);
      if (!id || !LH.getArticle(id)) {
        citeInput.classList.add('bad');
        return;
      }
      citeInput.classList.remove('bad');
      citeInput.value = '';
      insertRef(quill, id, LH.U.refLabel(id, null));
      quill.focus();
    });
    citeInput.addEventListener('input', () => citeInput.classList.remove('bad'));
    quill.root.addEventListener('focus', () => onFocus && onFocus());
    // clicking a citation chip navigates to that article
    quill.root.addEventListener('click', (e) => {
      const ref = e.target.closest('.lawref');
      if (ref && ref.dataset.id) {
        e.preventDefault();
        LH.app.selectArticle(ref.dataset.id, { from: 'lawref' });
      }
    });
    return quill;
  }

  function insertRef(quill, id, label) {
    const range = quill.getSelection(true) || { index: quill.getLength() - 1, length: 0 };
    let index = range.index;
    if (range.length) quill.deleteText(index, range.length, 'user');
    quill.insertEmbed(index, 'lawref', { id, label }, 'user');
    quill.insertText(index + 1, ' ', 'user');
    quill.setSelection(index + 2, 0, 'silent');
  }

  function plainText(delta) {
    if (!delta || !Array.isArray(delta.ops)) return '';
    return delta.ops
      .map((op) => (typeof op.insert === 'string' ? op.insert : op.insert && op.insert.lawref ? refLabelOf(op.insert.lawref) : ''))
      .join('');
  }

  // Unique lawref ids inside a delta, in first-seen order.
  function refIds(delta) {
    const out = [];
    const seen = new Set();
    for (const op of (delta && delta.ops) || []) {
      const r = op.insert && op.insert.lawref;
      if (r && r.id && !seen.has(r.id)) {
        seen.add(r.id);
        out.push(r.id);
      }
    }
    return out;
  }

  LH.editor = { create, insertRef, plainText, refIds };
})();
