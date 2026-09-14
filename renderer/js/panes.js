// Resizable directory / notes panes via the two gutters in the main grid.
(function () {
  'use strict';
  const LH = window.LH;
  const MIN = 200;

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
  }

  LH.panes = { init };
})();
