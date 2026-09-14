// Quill setup: custom toolbar, the `lawref` citation embed, helpers.
(function () {
  'use strict';
  const LH = window.LH;
  const Quill = window.Quill;

  const Embed = Quill.import('blots/embed');
  class LawRef extends Embed {
    static create(value) {
      const node = super.create();
      node.dataset.id = value.id;
      node.dataset.label = value.label;
      node.textContent = value.label;
      node.setAttribute('title', value.id);
      return node;
    }
    static value(node) {
      return { id: node.dataset.id, label: node.dataset.label };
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

  const SWATCHES = ['#5980a6', '#416180', '#c0392b', '#d9a441', '#2e8b57', '#7a7a7d', '#1d1f20', ''];
  const HIGHLIGHTS = ['#d6ebff', '#f3d36b', '#e8a5b8', '#c8ecc8', '#ffe0b2', ''];

  function toolbarHtml() {
    const opts = (list) => list.map((c) => `<option value="${c}"></option>`).join('');
    return `
      <span class="ql-formats"><select class="ql-header"><option value="2"></option><option value="3"></option><option selected></option></select></span>
      <span class="sep"></span>
      <span class="ql-formats"><button class="ql-bold" title="粗體 ⌘B"></button><button class="ql-italic" title="斜體 ⌘I"></button><button class="ql-underline" title="底線 ⌘U"></button></span>
      <span class="ql-formats"><select class="ql-color" title="文字顏色">${opts(SWATCHES)}</select><select class="ql-background" title="螢光標記">${opts(HIGHLIGHTS)}</select></span>
      <span class="sep"></span>
      <span class="ql-formats"><button class="ql-list" value="ordered" title="編號清單"></button><button class="ql-list" value="bullet" title="項目清單"></button><button class="ql-link" title="連結"></button><button class="ql-clean" title="清除格式"></button></span>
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
      .map((op) => (typeof op.insert === 'string' ? op.insert : op.insert && op.insert.lawref ? op.insert.lawref.label : ''))
      .join('');
  }

  LH.editor = { create, insertRef, plainText };
})();
