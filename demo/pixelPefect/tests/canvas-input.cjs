const vm = require('node:vm');
const sandbox = require('./editor.cjs')({assert: require('node:assert/strict')});
vm.runInContext(`
  const timers = new Map();
  let time = 0, saves = 0;
  Date.now = () => time;
  setTimeout = (fn, delay) => { timers.set(fn, time + delay); return fn; };
  clearTimeout = id => timers.delete(id);
  function tick(ms) {
    time += ms;
    for (const [fn, when] of timers) if (when <= time) { timers.delete(fn); fn(); }
  }
  projectPersistence = () => saves++;
  const touch = (pointerId, clientX, clientY = 1) => ({pointerId, pointerType:'touch', button:0, clientX, clientY});
  const down = (...args) => canvas.onpointerdown(touch(...args));
  const move = (...args) => canvas.onpointermove(touch(...args));
  const up = (...args) => canvas.onpointerup(touch(...args));
  const tap = n => {
    for (let i = 1; i <= n; i++) down(i, i * 80);
    for (let i = n; i; i--) up(i, i * 80);
  };
  const before = JSON.stringify(state);
  down(1, 1);
  assert.equal($('loupePreview').hidden, false);
  move(1, 22);
  assert.equal(JSON.stringify(state), before, 'stroke is only a preview');
  up(1, 22);
  assert.equal($('loupePreview').hidden, true);
  assert.ok(pixels().slice(0, 4).every(p => p === color));
  assert.equal(history.length, 1);
  assert.equal(saves, 1);
  const painted = JSON.stringify(state);
  tap(2);
  assert.equal(JSON.stringify(state), before);
  assert.equal(future.length, 1);

  down(1, 140, 150); down(2, 210, 150);
  move(1, 105, 150); move(2, 245, 150);
  up(2, 245, 150); move(1, 126, 170); up(1, 126, 170);
  assert.equal($('canvasWrap').style.width, '896px');
  const oldPan = $('canvasWrap').style.transform;
  down(1, 105, 150); down(2, 245, 150);
  move(1, 80, 180); move(2, 220, 180);
  up(2, 220, 180); up(1, 80, 180);
  assert.notEqual($('canvasWrap').style.transform, oldPan);
  assert.equal(JSON.stringify(state), before);
  assert.equal(saves, 2, 'pinching and panning do not save');
  assert.equal(future.length, 1, 'navigation preserves redo');
  down(1, 40); down(2, 110); down(3, 295);
  up(2, 110); up(1, 40); up(3, 295);
  assert.equal(JSON.stringify(state), painted);
  assert.equal($('canvasWrap').style.width, '896px', 'history does not reset zoom');
  $('fit').click();
  assert.equal($('canvasWrap').style.transform, 'translate(0px, 0px)');
  assert.equal($('canvasWrap').style.width, '448px');

  // Invalid chords, cancelled touches and extra fingers midway through a stroke.
  down(1, 50); down(2, 120); move(1, 45); move(2, 125); up(1, 45); up(2, 125);
  assert.notEqual($('canvasWrap').style.width, '448px', 'small pinch must not trigger undo');
  $('fit').click();
  tap(4);
  down(1, 40); down(2, 120); tick(600); up(1, 40); up(2, 120);
  down(1, 40); down(2, 120); canvas.onpointercancel(touch(2, 120)); up(1, 40);
  down(1, 40); move(1, 82); down(2, 120); up(2, 120); up(1, 82);
  for (const cancel of ['onpointercancel', 'onlostpointercapture']) {
    down(1, 40); move(1, 82); canvas[cancel](touch(1, 82)); up(1, 82);
  }
  assert.equal(JSON.stringify(state), painted);
  assert.equal(saves, 3, 'no phantom edit or undo');

  $('loupe').click();
  setTool('fill'); setColor('#ff0088');
  down(1, 70); move(1, 71); tick(500);
  assert.equal($('loupePreview').hidden, true);
  assert.equal(color, '#a9c65b', 'sample the composite');
  assert.equal(tool, 'fill');
  move(1, 115); up(1, 115);
  assert.equal(JSON.stringify(state), painted, 'hold does not fill or paint');
  setColor('#ff0088'); down(1, 70); down(2, 125); tick(600); up(1, 70); up(2, 125);
  assert.equal(color, '#ff0088', 'second finger cancels the long press timer');
  assert.equal(saves, 3);

  setTool('pencil'); $('mirrorX').click(); $('mirrorY').click();
  down(1, 8, 15); up(1, 8, 15);
  for (const x of [1, 62]) for (const y of [2, 61]) assert.equal(pixels()[y * 64 + x], color);
  assert.equal(saves, 4);
  undo();
  assert.equal(JSON.stringify(state), painted, 'four mirrored marks are one edit');
  setMode('map');
  assert.ok($('quickTools').hidden);
  down(1, 45); down(2, 106); move(2, 190); up(1, 45); up(2, 190);
  assert.equal(JSON.stringify(state), painted, 'pinching the map never places a tile');
  setMode('animation');
  assert.ok(!$('quickTools').hidden);
  $('fullscreen').click();
  assert.ok(document.documentElement.classList.contains('focus-mode'), 'embedded fullscreen fallback');
  handleEditorKeydown({key:'Escape', preventDefault(){}});
  assert.ok(!document.documentElement.classList.contains('focus-mode'));
  assert.equal(JSON.stringify(state), painted);
`, sandbox);
console.log('PASS: touch previews, lens, pinch, pan, tap history, cancellation, sampling, mirrored history and fullscreen.');
