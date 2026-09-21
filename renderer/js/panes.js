// Resizable directory / notes panes via the two gutters in the main grid,
// plus the article-note / class-note split inside the notes pane.
(function () {
  'use strict';
  const LH = window.LH;
  const MIN = 200;
  const MIN_H = 140; // smallest height of either note panel

  function apply(widths) {
    const root = document.documentElement;
    root.style.setProperty('--w-dir', widths.dir + 'px');
    root.style.setProperty('--w-notes', widths.notes + 'px');
  }

  function init() {
    const widths = Object.assign({ dir: 270, notes: 420 }, (LH.state.ui && LH.state.ui.paneWidths) || {});
    apply(widths);
    document.querySelectorAll('.gutter').forEach((g) => {
      g.addEventListener('mousedown', (e) => {
        e.preventDefault();
        const target = g.dataset.target;
        const startX = e.clientX;
        const startW = widths[target];
        const max = Math.floor(window.innerWidth * 0.5);
        g.classList.add('active');
        document.body.style.cursor = 'col-resize';
        const move = (ev) => {
          const dx = ev.clientX - startX;
          const w = target === 'dir' ? startW + dx : startW - dx;
          widths[target] = Math.max(MIN, Math.min(max, w));
          apply(widths);
        };
        const up = () => {
          window.removeEventListener('mousemove', move);
          window.removeEventListener('mouseup', up);
          g.classList.remove('active');
          document.body.style.cursor = '';
          LH.api.ui.set({ paneWidths: { ...widths } });
        };
        window.addEventListener('mousemove', move);
        window.addEventListener('mouseup', up);
      });
    });
    initSplit();
  }

  function initSplit() {
    const g = document.getElementById('notes-split');
    const notes = document.getElementById('notes');
    const root = document.documentElement;
    let split = Number(LH.state.ui && LH.state.ui.notesSplit);
    if (!(split > 0 && split < 1)) split = 0.535;
    root.style.setProperty('--notes-split', split);
    g.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const box = notes.getBoundingClientRect();
      const usable = box.height - g.offsetHeight;
      const lo = Math.min(0.5, MIN_H / usable);
      g.classList.add('active');
      document.body.style.cursor = 'row-resize';
      const move = (ev) => {
        split = Math.max(lo, Math.min(1 - lo, (ev.clientY - box.top - g.offsetHeight / 2) / usable));
        root.style.setProperty('--notes-split', split);
      };
      const up = () => {
        window.removeEventListener('mousemove', move);
        window.removeEventListener('mouseup', up);
        g.classList.remove('active');
        document.body.style.cursor = '';
        LH.api.ui.set({ notesSplit: Math.round(split * 1000) / 1000 });
      };
      window.addEventListener('mousemove', move);
      window.addEventListener('mouseup', up);
    });
    g.addEventListener('dblclick', () => {
      split = 0.535;
      root.style.setProperty('--notes-split', split);
      LH.api.ui.set({ notesSplit: split });
    });
  }

  LH.panes = { init };
})();
