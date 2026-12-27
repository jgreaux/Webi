'use strict';

// One contact edits a provisional layer. Once a second finger joins, the entire
// sequence belongs to navigation until every contact has been lifted.
function createCanvasInput(canvas, viewport, view) {
  const fingers = new Map();
  const lens = $('loupePreview'), lensContext = $('loupeView').getContext('2d');
  const tapTime = 320, holdTime = 480, jitter = 8;
  let single = null, gesture = null, mousePan = null;
  let loupe = window.matchMedia?.('(any-pointer: coarse)').matches ?? true;
  $('loupe').setAttribute('aria-pressed', String(loupe));

  function point(e) {
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return single?.last ?? [0, 0];
    const index = (distance, size, cells) => Math.max(0, Math.min(cells - 1, Math.floor(distance * cells / size)));
    return [index(e.clientX - r.left, r.width, canvas.width), index(e.clientY - r.top, r.height, canvas.height)];
  }

  function aim(e, [x, y]) {
    $('coords').textContent = `X : ${x}   Y : ${y}`;
    if (!single || !loupe || mode === 'map') return;
    // Nine source pixels per side. CSS magnifies the result without smoothing.
    lensContext.clearRect(0, 0, 9, 9);
    lensContext.drawImage($('checkerboard'), 4 - x, 4 - y);
    lensContext.drawImage(canvas, 4 - x, 4 - y);
    lens.hidden = false;
    const left = Math.max(6, Math.min(window.innerWidth - 116, e.clientX - 55));
    const top = e.clientY >= 152 ? e.clientY - 146 : e.clientY + 36;
    lens.style.transform = `translate(${left}px, ${Math.min(top, window.innerHeight - 116)}px)`;
  }

  $('loupe').onclick = () => {
    loupe = !loupe;
    $('loupe').setAttribute('aria-pressed', String(loupe));
    lens.hidden = true;
  };

  function pick(p) {
    const sample = composite(current()).getContext('2d').getImageData(...p, 1, 1).data;
    if (!sample[3]) return toast('Pixel transparent');
    setColor('#' + Array.from(sample.slice(0, 3), n => n.toString(16).padStart(2, '0')).join(''));
    toast('Couleur prélevée · ' + color.toUpperCase());
  }

  function endSingle(commit) {
    if (!single) return;
    clearTimeout(single.timer);
    const action = single.action;
    single = null;
    lens.hidden = true;
    if (action) commit ? action.finish() : action.cancel();
  }

  function pair() {
    const [a, b] = fingers.values();
    return {x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y))};
  }

  function addFinger(e) {
    const x = e.clientX, y = e.clientY;
    fingers.set(e.pointerId, {x, y, x0: x, y0: y, time: Date.now()});
    if (fingers.size === 1) return;
    if (gesture) {
      gesture.count++;
      if (gesture.count !== fingers.size) gesture.tap = false;
      return;
    }
    const first = fingers.values().next().value;
    const p = pair();
    gesture = {
      count: 2, time: first.time, distance: p.distance, transform: view.anchor(p.x, p.y),
      tap: !first.moved && !single?.action && !single?.picked,
      moving: false
    };
    endSingle(false);
  }

  function down(e) {
    if (e.pointerType === 'mouse' && (e.button === 1 || (e.button === 0 && e.altKey))) {
      if (single || fingers.size) return;
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      mousePan = {id: e.pointerId, transform: view.anchor(e.clientX, e.clientY)};
      canvas.style.cursor = 'grabbing';
      return;
    }
    if (e.button !== 0 || mousePan) return;
    const touch = e.pointerType === 'touch';
    if (single && (!touch || single.type !== 'touch')) return;
    if (!touch && fingers.size) return;
    canvas.setPointerCapture(e.pointerId);
    if (touch) addFinger(e);
    if (gesture || e.target === viewport) return;

    const p = point(e);
    single = {id: e.pointerId, type: e.pointerType, start: p, last: p, x: e.clientX, y: e.clientY};
    if (touch && mode !== 'map' && tool !== 'select') {
      single.timer = setTimeout(() => {
        single.picked = true;
        pick(single.start);
      }, holdTime);
    }
    // Delay the first touch mark so holding, tapping with multiple fingers and
    // pinching never flash a fill or overwrite the color being sampled.
    if (!touch && (mode === 'map' || tool !== 'picker')) single.action = beginStroke(p);
    aim(e, p);
  }

  function trackFinger(e) {
    const f = fingers.get(e.pointerId);
    f.x = e.clientX;
    f.y = e.clientY;
    if (Math.hypot(f.x - f.x0, f.y - f.y0) > jitter) f.moved = true;
    if (!gesture) return;
    const pinch = gesture.count === 2 && fingers.size === 2 && Math.abs(pair().distance - gesture.distance) > jitter;
    if (!f.moved && !pinch) return;
    gesture.tap = false;
    gesture.moving = true;
  }

  function move(e) {
    if (mousePan) {
      if (e.pointerId === mousePan.id) mousePan.transform(e.clientX, e.clientY, 1);
      return;
    }
    if (fingers.has(e.pointerId)) trackFinger(e);
    if (gesture) {
      if (gesture.moving && gesture.count === 2 && fingers.size === 2) {
        const p = pair();
        gesture.transform(p.x, p.y, p.distance / gesture.distance);
      }
      return;
    }
    if (!single || e.pointerId !== single.id) {
      if (!single && e.pointerType === 'mouse') aim(e, point(e));
      return;
    }
    if (single.picked) return;
    const p = point(e);
    if (!single.action && Math.hypot(e.clientX - single.x, e.clientY - single.y) < 4) return;
    clearTimeout(single.timer);
    if (mode === 'map' || tool !== 'picker') {
      single.action ??= beginStroke(single.start);
      if (p[0] !== single.last[0] || p[1] !== single.last[1]) single.action.move(p);
    }
    single.last = p;
    aim(e, p);
  }

  function up(e, cancelled) {
    if (mousePan?.id === e.pointerId) {
      mousePan = null;
      canvas.style.cursor = '';
      return;
    }
    if (fingers.has(e.pointerId)) {
      if (!cancelled) trackFinger(e);
      fingers.delete(e.pointerId);
      if (gesture) {
        if (cancelled) gesture.tap = false;
        if (!fingers.size) {
          const {tap, time, count} = gesture;
          gesture = null;
          if (tap && Date.now() - time <= tapTime) {
            if (count === 2) undo();
            if (count === 3) redo();
          }
        }
        return;
      }
    }
    if (single?.id !== e.pointerId) return;
    if (!cancelled && !single.picked) {
      move(e);
      if (mode !== 'map' && tool === 'picker') pick(single.last);
      else single.action ??= beginStroke(single.start);
    }
    endSingle(!cancelled);
  }

  function finish(commit = true) {
    fingers.clear();
    gesture = mousePan = null;
    canvas.style.cursor = '';
    endSingle(commit);
  }

  // Some embedded browsers still pan on touch events despite touch-action: none.
  for (const type of ['touchstart', 'touchmove']) {
    viewport.addEventListener(type, e => { if (e.cancelable) e.preventDefault(); }, {passive: false});
  }
  canvas.oncontextmenu = e => { if (single || gesture || e.pointerType === 'touch') e.preventDefault(); };
  viewport.onpointerdown = e => { if (e.target === viewport) down(e); };
  canvas.onpointerdown = down;
  canvas.onpointermove = move;
  canvas.onpointerup = e => up(e, false);
  canvas.onpointercancel = canvas.onlostpointercapture = e => up(e, true);
  document.addEventListener('pointerdown', e => {
    if ((single || gesture || mousePan) && !viewport.contains(e.target)) finish(false);
  }, true);
  window.addEventListener('blur', () => finish(false));
  return {finish};
}
