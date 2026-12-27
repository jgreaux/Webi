'use strict';

function createPaintStroke(base, start, tool, color, brush, mirrorX, mirrorY) {
  const size = 64, edge = size - 1;
  const pixels = base.slice();
  const ink = tool === 'eraser' ? null : color;
  let last = start;

  function forEachMirror(x, y, visit) {
    if (x < 0 || x > edge || y < 0 || y > edge) return;
    visit(y * size + x);
    if (mirrorX) visit(y * size + (edge - x));
    if (mirrorY) visit((edge - y) * size + x);
    if (mirrorX && mirrorY) visit((edge - y) * size + (edge - x));
  }

  function paint(index) {
    pixels[index] = ink;
  }

  function stamp(x, y) {
    // Reflect the clipped footprint, not just the brush's top-left corner.
    for (let dy = 0; dy < brush; dy++) {
      for (let dx = 0; dx < brush; dx++) forEachMirror(x + dx, y + dy, paint);
    }
  }

  function line([x, y], [tx, ty]) {
    const dx = Math.abs(tx - x), sx = x < tx ? 1 : -1;
    const dy = -Math.abs(ty - y), sy = y < ty ? 1 : -1;
    let error = dx + dy;
    for (;;) {
      stamp(x, y);
      if (x === tx && y === ty) return;
      const twice = 2 * error;
      if (twice >= dy) { error += dy; x += sx; }
      if (twice <= dx) { error += dx; y += sy; }
    }
  }

  function fill(seed) {
    const old = pixels[seed];
    if (old === color) return;
    const stack = [seed];
    while (stack.length) {
      const i = stack.pop();
      if (pixels[i] !== old) continue;
      pixels[i] = color;
      const x = i % size, y = Math.floor(i / size);
      if (x > 0) stack.push(i - 1);
      if (x < edge) stack.push(i + 1);
      if (y > 0) stack.push(i - size);
      if (y < edge) stack.push(i + size);
    }
  }

  function move(point) {
    if (tool === 'fill') return;
    if (tool === 'pencil' || tool === 'eraser') {
      line(last, point);
      last = point;
      return;
    }

    // Replace the previous preview without changing the layer's array reference.
    for (let i = 0; i < base.length; i++) pixels[i] = base[i];
    if (tool === 'line') {
      line(start, point);
    } else if (tool === 'rect') {
      const a = [point[0], start[1]], b = [start[0], point[1]];
      line(start, a);
      line(a, point);
      line(point, b);
      line(b, start);
    }
  }

  if (tool === 'fill') forEachMirror(start[0], start[1], fill);
  else stamp(start[0], start[1]);
  return {pixels, move};
}

if (typeof module !== 'undefined' && module.exports) module.exports = {createPaintStroke};
