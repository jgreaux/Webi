'use strict';

function createSelectionTool() {
  const box = $('selectionBox'), bar = $('selectionBar');
  let rect = null, clipboard = null, floating = null, owner = null;
  let previousTool = 'pencil';

  function display() {
    const active = tool === 'select' && mode !== 'map';
    bar.hidden = !active;
    $('quickTools').hidden = mode === 'map' || active;
    box.hidden = !rect;
    if (!active) {
      $('gestureHint').textContent = mode === 'map' ? 'Deux doigts : zoom et déplacement' : 'Appui long : pipette · Pincer : zoom';
      return;
    }
    const placing = !!floating;
    $('selectionSize').textContent = placing ? 'Placez la copie' : rect ? `${rect.w} × ${rect.h} px` : 'Tracez un cadre';
    $('gestureHint').textContent = placing ? 'Touchez ou glissez, puis validez' : rect ? 'Glissez le cadre pour le déplacer' : 'Glissez pour sélectionner';
    $('copySelection').disabled = !rect;
    $('pasteSelection').disabled = !clipboard;
    $('copySelection').hidden = $('pasteSelection').hidden = $('endSelection').hidden = placing;
    $('applyPaste').hidden = $('cancelPaste').hidden = !placing;
    bar.classList.toggle('placing', placing);
    box.classList.toggle('placing', placing);
    if (rect) {
      const pct = n => n * 100 / 64 + '%';
      Object.assign(box.style, {left: pct(rect.x), top: pct(rect.y), width: pct(rect.w), height: pct(rect.h)});
    }
  }

  // A selection belongs to one layer. Only its copied pixels survive a layer,
  // sprite or history change, and the clipboard never crosses project boundaries.
  function sync() {
    const target = tool === 'select' && mode !== 'map' ? current().layers[selectedLayer] : null;
    if (owner !== target) {
      rect = floating = null;
      owner = target;
    }
    if (tool !== 'select') previousTool = tool;
    display();
  }

  function preview() {
    if (floating) return PixelSelection.paste(pixels(), clipboard, rect);
  }

  function begin(start) {
    const from = rect, base = pixels();
    const inside = from && PixelSelection.contains(from, start);
    // Drag by the grabbed pixel. A tap outside a floating copy recenters it.
    const dx = inside ? start[0] - from.x : Math.floor((from?.w ?? 0) / 2);
    const dy = inside ? start[1] - from.y : Math.floor((from?.h ?? 0) / 2);
    let draft;
    function move(p) {
      if (inside || floating) {
        rect = PixelSelection.place(from, p[0] - dx, p[1] - dy);
        if (!floating) draft = PixelSelection.move(base, from, rect);
        renderCanvas(draft);
      } else {
        rect = PixelSelection.rect(start, p);
      }
      display();
    }
    move(start);
    return {
      move,
      finish() { if (draft) commitPixels(draft); },
      cancel() { rect = from; display(); renderCanvas(); }
    };
  }

  function copy() {
    if (!rect || floating) return;
    const block = PixelSelection.copy(pixels(), rect);
    if (!block.pixels.some(Boolean)) return toast('Sélection vide sur ce calque');
    clipboard = {...block, origin: rect};
    display();
    toast('Sélection copiée · ' + rect.w + ' × ' + rect.h + ' px');
  }

  function paste() {
    if (!clipboard || floating || mode === 'map') return;
    if (tool !== 'select') setTool('select');
    floating = {previous: rect};
    const origin = rect || clipboard.origin;
    let x = origin.x;
    if (rect) {
      const right = origin.x + origin.w + 1;
      x = right + clipboard.w <= 64 ? right : origin.x - clipboard.w - 1;
    }
    rect = PixelSelection.place(clipboard, x, origin.y);
    display();
    renderCanvas();
  }

  function applyPaste() {
    if (!floating) return;
    const next = preview();
    floating = null;
    display();
    commitPixels(next);
  }

  function cancelPaste() {
    if (!floating) return false;
    rect = floating.previous;
    floating = null;
    display();
    renderCanvas();
    return true;
  }

  function keydown(e) {
    if (mode === 'map') return false;
    if (e.ctrlKey || e.metaKey) {
      if (e.key.toLowerCase() === 'c' && rect && !floating) copy();
      else if (e.key.toLowerCase() === 'v' && clipboard) paste();
      else return false;
    } else if (tool === 'select' && e.key === 'Escape') {
      if (!cancelPaste()) setTool(previousTool);
    } else if (floating && e.key === 'Enter' && e.target !== $('cancelPaste')) {
      applyPaste();
    } else return false;
    return true;
  }

  $('copySelection').onclick = copy;
  $('pasteSelection').onclick = paste;
  $('endSelection').onclick = () => setTool(previousTool);
  $('applyPaste').onclick = applyPaste;
  $('cancelPaste').onclick = cancelPaste;
  return {begin, preview, sync, keydown, cancelPaste, reset() { clipboard = rect = floating = null; }};
}
