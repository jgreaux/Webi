'use strict';

// The viewport never grows with the artwork. All three canvas planes share a
// single transform, so hit testing can still use the editor's bounding box.
function createCanvasView(canvas, viewport, wrap) {
  const maxZoom = 32;
  let zoom = null, panX = 0, panY = 0, full = false, savedScroll = 0;
  const aspect = () => canvas.height / canvas.width;
  const fit = () => full
    ? Math.min(maxZoom, viewport.clientWidth / 64, viewport.clientHeight / (64 * aspect()))
    : Math.min(7, viewport.clientWidth / 64);
  const scale = () => zoom ?? fit();

  function grid(width, height) {
    const board = $('checkerboard'), overlay = $('gridOverlay');
    const cell = mode === 'map' ? 64 : 1, cols = canvas.width / cell, rows = canvas.height / cell;
    // Scale the checkerboard exactly like the artwork, including at fractional zoom.
    if (board.width !== cols || board.height !== rows) {
      board.width = cols;
      board.height = rows;
      const bg = board.getContext('2d');
      bg.fillStyle = '#353b33';
      bg.fillRect(0, 0, cols, rows);
      bg.fillStyle = '#2e332d';
      for (let y = 0; y < rows; y++) {
        for (let x = 1 - y % 2; x < cols; x += 2) bg.fillRect(x, y, 1, 1);
      }
    }
    overlay.style.display = showGrid ? 'block' : 'none';
    if (!showGrid) return;
    // Round each boundary independently. Cap the backing store on HiDPI phones.
    const ratio = Math.min(window.devicePixelRatio || 1, 4096 / width);
    const w = Math.round(width * ratio), h = Math.round(height * ratio);
    if (overlay.width === w && overlay.height === h && overlay.dataset.cols === String(cols)) return;
    overlay.width = w;
    overlay.height = h;
    overlay.dataset.cols = String(cols);
    const lines = overlay.getContext('2d');
    lines.fillStyle = '#c1d7a61a';
    for (let x = 1; x < cols; x++) lines.fillRect(Math.round(x * w / cols), 0, 1, h);
    for (let y = 1; y < rows; y++) lines.fillRect(0, Math.round(y * h / rows), w, 1);
  }

  function resize() {
    const fitted = fit();
    if (!fitted) return;
    const z = scale(), w = z * 64, h = w * aspect();
    if (!full) viewport.style.height = fitted * 64 * aspect() + 'px';
    wrap.style.width = w + 'px';
    wrap.style.height = h + 'px';
    // Leave a small margin for reaching the edge pixels, never lose the board.
    function bound(offset, size, space) {
      const limit = Math.max(0, (size - space) / 2) + Math.min(36, space / 6);
      return Math.max(-limit, Math.min(limit, offset));
    }
    panX = bound(panX, w, viewport.clientWidth);
    panY = bound(panY, h, viewport.clientHeight);
    wrap.style.transform = `translate(${panX}px, ${panY}px)`;
    $('zoomLabel').textContent = Math.round(z * 100) + ' %';
    $('zoomIn').disabled = z >= maxZoom;
    $('zoomOut').disabled = z <= Math.min(2, fitted);
    grid(w, h);
  }

  function reset() {
    zoom = null;
    panX = panY = 0;
    resize();
  }

  // Keep the same pixel under the midpoint of the fingers throughout a pinch.
  function anchor(x, y) {
    const r = viewport.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const z = scale(), dx = x - cx - panX, dy = y - cy - panY;
    return (nextX, nextY, factor) => {
      zoom = Math.max(Math.min(2, fit()), Math.min(maxZoom, z * factor));
      panX = nextX - cx - dx * zoom / z;
      panY = nextY - cy - dy * zoom / z;
      resize();
    };
  }

  function step(delta) {
    const r = viewport.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const z = scale(), next = delta > 0 ? Math.floor(z) + 1 : Math.ceil(z) - 1;
    // Include the exact fit between the integer zoom levels.
    const target = (next - fit()) * (z - fit()) < 0 ? fit() : next;
    if (target === fit()) reset();
    else anchor(x, y)(x, y, target / z);
  }

  function focusMode(enabled) {
    if (full === enabled) return;
    if (enabled) savedScroll = window.scrollY;
    full = enabled;
    document.documentElement.classList.toggle('focus-mode', full);
    const title = full ? 'Quitter le plein écran' : 'Plein écran';
    $('fullscreen').title = title;
    $('fullscreen').setAttribute('aria-label', title);
    $('fullscreen').setAttribute('aria-pressed', String(full));
    reset();
    if (!full) window.scrollTo(0, savedScroll);
  }

  function exit() {
    if (!full) return false;
    focusMode(false);
    if (document.fullscreenElement === document.documentElement) document.exitFullscreen().catch(() => {});
    return true;
  }

  $('fullscreen').onclick = () => {
    if (exit()) return;
    focusMode(true);
    // Embedded hosts may reject native fullscreen. The CSS layout works alone.
    if (document.fullscreenEnabled) document.documentElement.requestFullscreen().catch(() => {});
  };
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement) focusMode(false);
    resize();
  });
  $('zoomIn').onclick = () => step(1);
  $('zoomOut').onclick = () => step(-1);
  $('fit').onclick = reset;
  $('grid').onclick = () => {
    showGrid = !showGrid;
    $('grid').classList.toggle('selected', showGrid);
    $('grid').setAttribute('aria-pressed', String(showGrid));
    resize();
  };
  window.addEventListener('resize', resize);
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(resize).observe(viewport);
  return { anchor, reset, resize, exit };
}
