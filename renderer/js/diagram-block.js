// Copying and moving 法律關係圖 blocks inside a note.
// Copy/cut put the block's own HTML on the clipboard, so ⌘V is Quill's normal paste and works
// in any note. Dragging a block moves it within its note, as one undo step.
(function () {
  'use strict';
  const LH = window.LH;
  const Quill = window.Quill;
  const Delta = Quill.import('delta');
  const THRESHOLD = 5; // px of travel before a press counts as a drag, not a click
  const EDGE = 40; // px from the editor's top/bottom where dragging scrolls it

  const TOOLS = '<div class="dg-tools"><button type="button" data-act="copy" title="複製關係圖，到任何筆記按 ⌘V 貼上">複製</button><button type="button" data-act="cut" title="剪下關係圖，到任何筆記按 ⌘V 貼上">剪下</button></div>';

  // ---------- pure delta helpers ----------
  // Where a block may be dropped: before every line, and after the last one.
  function moveDelta(quill, from, slot) {
    const remove = new Delta().retain(from).delete(1);
    const { ops } = quill.getContents(from, 1);
    const insert = new Delta().retain(slot.index);
    // After a last line with text: end that line, and leave a plain empty one below the block.
    if (slot.formats) insert.insert('\n', slot.formats);
    insert.insert(ops[0].insert);
    if (slot.formats) insert.retain(1, Object.fromEntries(Object.keys(slot.formats).map((k) => [k, null])));
    return insert.compose(insert.transform(remove, true));
  }

  function slots(quill) {
    const lines = quill.getLines();
    const out = lines.map((l) => ({ index: quill.getIndex(l), y: l.domNode.getBoundingClientRect().top }));
    const last = lines[lines.length - 1];
    if (last && last.length() > 1) {
      out.push({ index: quill.getLength() - 1, y: last.domNode.getBoundingClientRect().bottom, formats: last.formats() });
    }
    return out;
  }

  // ---------- clipboard ----------
  let tip = null;
  function showTip(node, text) {
    if (tip) tip.remove();
    const r = node.getBoundingClientRect();
    const el = (tip = LH.el('div', { class: 'dg-tip', role: 'status' }, text));
    el.style.right = `${innerWidth - r.right + 8}px`;
    el.style.top = `${Math.max(8, r.top + 38)}px`;
    document.body.append(el);
    setTimeout(() => el.remove(), 1600);
  }

  function toClipboard(blot) {
    const onCopy = (e) => {
      e.preventDefault();
      e.stopImmediatePropagation(); // Quill would copy its text selection instead
      e.clipboardData.setData('text/html', blot.html());
      e.clipboardData.setData('text/plain', window.Diagram.toText(blot.value().diagram).join('\n'));
    };
    document.addEventListener('copy', onCopy, true);
    const ok = document.execCommand('copy');
    document.removeEventListener('copy', onCopy, true);
    return ok;
  }

  function runTool(quill, node, act) {
    const blot = Quill.find(node);
    if (!toClipboard(blot)) return showTip(node, '複製失敗');
    const index = quill.getIndex(blot);
    showTip(node, act === 'cut' ? '已剪下，按 ⌘V 貼上' : '已複製，按 ⌘V 貼上');
    if (act === 'cut' && quill.isEnabled()) {
      quill.updateContents(new Delta().retain(index).delete(1), 'user');
      quill.setSelection(index, 0, 'silent');
    } else if (!quill.hasFocus()) {
      quill.setSelection(index + 1, 0, 'silent'); // so ⌘V right away pastes below
    }
  }

  // ---------- drag to move ----------
  function startDrag(quill, node, down) {
    const root = quill.root;
    let mark = null;
    let timer = 0;
    let y = down.clientY;

    const nearest = () => slots(quill).reduce((a, b) => (Math.abs(b.y - y) < Math.abs(a.y - y) ? b : a));
    const update = () => {
      const box = root.getBoundingClientRect();
      if (y < box.top + EDGE) root.scrollTop -= 12;
      else if (y > box.bottom - EDGE) root.scrollTop += 12;
      mark.style.left = `${box.left + 16}px`;
      mark.style.width = `${box.width - 32}px`;
      mark.style.top = `${Math.min(box.bottom, Math.max(box.top, nearest().y)) - 1}px`;
    };
    const onMove = (e) => {
      y = e.clientY;
      if (mark) return update();
      if (Math.hypot(e.clientX - down.clientX, y - down.clientY) < THRESHOLD) return;
      mark = LH.el('div', { class: 'dg-drop' });
      document.body.append(mark);
      document.body.classList.add('dg-moving');
      timer = setInterval(update, 30); // keeps scrolling while the pointer rests at an edge
      update();
    };
    const end = (e) => {
      removeEventListener('pointermove', onMove, true);
      removeEventListener('pointerup', end, true);
      removeEventListener('pointercancel', end, true);
      removeEventListener('keydown', onKey, true);
      if (!mark) return; // a plain click
      clearInterval(timer);
      mark.remove();
      document.body.classList.remove('dg-moving');
      // the click that follows this pointerup must not open the editor
      const swallow = (c) => { c.preventDefault(); c.stopPropagation(); };
      addEventListener('click', swallow, true);
      setTimeout(() => removeEventListener('click', swallow, true), 0);
      if (e.type !== 'pointerup' || !node.isConnected) return;
      y = e.clientY; // where it was released, not where the last move event was
      const slot = nearest();
      const from = quill.getIndex(Quill.find(node));
      if (slot.index === from || (slot.index === from + 1 && !slot.formats)) return;
      quill.updateContents(moveDelta(quill, from, slot), 'user');
    };
    const onKey = (e) => {
      if (e.key !== 'Escape' || !mark) return;
      e.preventDefault();
      e.stopPropagation();
      end(e);
    };
    addEventListener('pointermove', onMove, true);
    addEventListener('pointerup', end, true);
    addEventListener('pointercancel', end, true);
    addEventListener('keydown', onKey, true);
  }

  function attach(quill) {
    const root = quill.root;
    // keep the text cursor where it is, and don't start selecting text from a diagram
    root.addEventListener('mousedown', (e) => {
      if (e.button === 0 && e.target.closest('.lh-diagram')) e.preventDefault();
    });
    root.addEventListener('pointerdown', (e) => {
      const node = e.target.closest('.lh-diagram');
      if (e.button === 0 && node && !e.target.closest('.dg-tools') && quill.isEnabled()) startDrag(quill, node, e);
    });
    // capture: runs before the editor's "click a diagram to edit it"
    root.addEventListener('click', (e) => {
      const tools = e.target.closest('.dg-tools');
      if (!tools) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const btn = e.target.closest('[data-act]');
      if (btn) runTool(quill, tools.closest('.lh-diagram'), btn.dataset.act);
    }, true);
  }

  LH.diagramBlock = { attach, TOOLS };
})();
