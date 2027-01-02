// Quill setup: custom toolbar, the `lawref` citation embed, the `diagram` block embed, helpers.
(function () {
  'use strict';
  const LH = window.LH;
  const Quill = window.Quill;
  const Diagram = window.Diagram;

  const Embed = Quill.import('blots/embed');
  // value: { id, label, para?, item? } — para／item only when a 項／款 is cited.
  // The label is always derived from the rest, so copy/paste and old saved data
  // can never end up with a stale or missing label.
  const refLabelOf = (v) => (v.id && v.id.includes(':') ? LH.U.citeLabel(v, null) : v.label || '');
  const citeOf = (node) => {
    const { id, para, item } = node.dataset;
    return { id, ...(para && { para: Number(para) }), ...(item && { item: Number(item) }) };
  };
  class LawRef extends Embed {
    static create(value) {
      const node = super.create();
      node.dataset.id = value.id || '';
      if (value.para) node.dataset.para = value.para;
      if (value.item) node.dataset.item = value.item;
      node.textContent = refLabelOf(value);
      node.setAttribute('title', value.id || '');
      return node;
    }
    static value(node) {
      const cite = citeOf(node);
      return { ...cite, label: refLabelOf({ ...cite, label: node.dataset.label }) };
    }
    html() {
      const v = LawRef.value(this.domNode);
      const part = (v.para ? ` data-para="${v.para}"` : '') + (v.item ? ` data-item="${v.item}"` : '');
      return `<span class="lawref" data-id="${v.id}"${part}>${v.label}</span>`;
    }
  }
  LawRef.blotName = 'lawref';
  LawRef.tagName = 'SPAN';
  LawRef.className = 'lawref';
  Quill.register(LawRef, true);

  // 法律關係圖: the data lives in data-diagram (JSON); the SVG is always re-derived from it.
  // html() keeps data-diagram so copy/paste inside the app round-trips the diagram.
  const BlockEmbed = Quill.import('blots/block/embed');
  const escAttr = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  class DiagramBlot extends BlockEmbed {
    static create(value) {
      const node = super.create();
      const d = Diagram.normalize(value);
      node.setAttribute('contenteditable', 'false');
      node.dataset.diagram = JSON.stringify(d);
      node.innerHTML = Diagram.toSvg(d) + LH.diagramBlock.TOOLS;
      node.setAttribute('title', '點一下編輯，拖曳可以移動位置');
      return node;
    }
    static value(node) {
      try {
        return Diagram.normalize(JSON.parse(node.dataset.diagram || '{}'));
      } catch (_) {
        return Diagram.normalize(null);
      }
    }
    html() {
      const d = DiagramBlot.value(this.domNode);
      return `<div class="lh-diagram" data-diagram="${escAttr(JSON.stringify(d))}">${Diagram.toSvg(d)}</div>`;
    }
  }
  DiagramBlot.blotName = 'diagram';
  DiagramBlot.tagName = 'DIV';
  DiagramBlot.className = 'lh-diagram';
  Quill.register(DiagramBlot, true);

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
      <span class="sep"></span>
      <button class="ql-diagram" title="插入法律關係圖"><svg viewBox="0 0 18 18" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3"><circle cx="4" cy="5" r="2.4"/><circle cx="14" cy="5" r="2.4"/><rect x="11" y="11.5" width="5.5" height="4"/><path d="M6.6 5h4.6"/><path d="m9.8 3.8 1.4 1.2-1.4 1.2"/><path d="M5.4 7.2 11 12.6" stroke-dasharray="1.6 1.4"/></svg></button>
      <input class="cite-other" type="text" placeholder="引用他條…" title="輸入條號引用其他條文（如 184、15-1、刑277），可加項、款（如 184-I、15-2-I-3），Enter 插入" spellcheck="false">
      <button class="ql-cite" title="引用目前條文，或在條文中點選的項、款（⌘⇧Q）"><span class="sym">§</span><span>引用</span></button>`;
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
            diagram: () => newDiagram(quill),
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
      const cite = LH.U.parseCite(citeInput.value, LH.state.currentLaw);
      if (!cite || !LH.U.citeExists(LH.getArticle(cite.id), cite)) {
        citeInput.classList.add('bad');
        return;
      }
      citeInput.classList.remove('bad');
      citeInput.value = '';
      insertRef(quill, cite);
      quill.focus();
    });
    citeInput.addEventListener('input', () => citeInput.classList.remove('bad'));
    quill.root.addEventListener('focus', () => onFocus && onFocus());
    LH.diagramBlock.attach(quill);
    // clicking a citation chip (or a § inside a diagram) navigates to that article;
    // clicking anywhere else on a diagram opens its editor
    quill.root.addEventListener('click', (e) => {
      const ref = e.target.closest('.lawref[data-id], .dg-ref[data-ref]');
      if (ref) {
        e.preventDefault();
        const cite = ref.dataset.ref ? { id: ref.dataset.ref } : citeOf(ref);
        LH.app.selectArticle(cite.id, { from: 'lawref' });
        LH.article.mark(cite);
        return;
      }
      const dg = e.target.closest('.lh-diagram');
      if (dg && quill.isEnabled()) editDiagram(quill, dg);
    });
    return quill;
  }

  function newDiagram(quill) {
    if (!quill.isEnabled()) return;
    const range = quill.getSelection(true) || { index: quill.getLength() - 1 };
    LH.diagram.open(null, (d) => {
      if (Diagram.isEmpty(d)) return;
      quill.insertEmbed(range.index, 'diagram', d, 'user');
      quill.setSelection(range.index + 1, 0, 'silent');
    });
  }

  function editDiagram(quill, node) {
    const blot = Quill.find(node);
    if (!blot || blot.scroll !== quill.scroll) return;
    LH.diagram.open(DiagramBlot.value(node), (d) => {
      if (!node.isConnected) return; // note switched underneath us
      const index = quill.getIndex(blot);
      // one delta = one undo step; an emptied diagram is simply removed
      const ops = [{ retain: index }, { delete: 1 }];
      if (!Diagram.isEmpty(d)) ops.push({ insert: { diagram: d } });
      quill.updateContents(ops, 'user');
    });
  }

  function insertRef(quill, cite) {
    const range = quill.getSelection(true) || { index: quill.getLength() - 1, length: 0 };
    let index = range.index;
    if (range.length) quill.deleteText(index, range.length, 'user');
    quill.insertEmbed(index, 'lawref', { ...cite, label: refLabelOf(cite) }, 'user');
    quill.insertText(index + 1, ' ', 'user');
    quill.setSelection(index + 2, 0, 'silent');
  }

  function opText(ins) {
    if (typeof ins === 'string') return ins;
    if (ins && ins.lawref) return refLabelOf(ins.lawref);
    if (ins && ins.diagram) return '\n' + Diagram.toText(ins.diagram).join('\n') + '\n';
    return '';
  }
  function plainText(delta) {
    if (!delta || !Array.isArray(delta.ops)) return '';
    return delta.ops.map((op) => opText(op.insert)).join('');
  }

  function opRefs(ins) {
    if (ins && ins.lawref && ins.lawref.id) return [ins.lawref.id];
    if (ins && ins.diagram) return Diagram.refIds(ins.diagram);
    return [];
  }
  // Unique article ids cited inside a delta (lawrefs and diagram edges), in first-seen order.
  function refIds(delta) {
    const out = [];
    for (const op of (delta && delta.ops) || []) for (const id of opRefs(op.insert)) if (!out.includes(id)) out.push(id);
    return out;
  }

  LH.editor = { create, insertRef, plainText, refIds };
})();
