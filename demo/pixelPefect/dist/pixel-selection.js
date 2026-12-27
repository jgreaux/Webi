(function (root) {
  'use strict';

  const SIZE = 64;

  function rect([x0, y0], [x1, y1]) {
    return {
      x: Math.min(x0, x1), y: Math.min(y0, y1),
      w: Math.abs(x1 - x0) + 1, h: Math.abs(y1 - y0) + 1
    };
  }

  function contains({x, y, w, h}, [px, py]) {
    return px >= x && px < x + w && py >= y && py < y + h;
  }

  function place({w, h}, x, y) {
    return {
      x: Math.max(0, Math.min(x, SIZE - w)),
      y: Math.max(0, Math.min(y, SIZE - h)),
      w, h
    };
  }

  function copy(base, {x, y, w, h}) {
    const pixels = [];
    for (let row = 0; row < h; row++) {
      const start = (y + row) * SIZE + x;
      for (let col = 0; col < w; col++) pixels.push(base[start + col]);
    }
    return {w, h, pixels};
  }

  function overlay(result, {w, h, pixels}, {x, y}) {
    for (let row = 0; row < h && y + row < SIZE; row++) {
      const start = (y + row) * SIZE + x;
      for (let col = 0; col < w && x + col < SIZE; col++) {
        const pixel = pixels[row * w + col];
        if (pixel !== null) result[start + col] = pixel;
      }
    }
    return result;
  }

  function paste(base, block, dest) {
    return overlay(base.slice(), block, dest);
  }

  function move(base, source, dest) {
    // Read from the original layer so overlapping moves never smear pixels.
    const block = copy(base, source);
    const result = base.slice();
    const {x, y, w, h} = source;
    for (let row = 0; row < h; row++) {
      const start = (y + row) * SIZE + x;
      result.fill(null, start, start + w);
    }
    return overlay(result, block, dest);
  }

  const PixelSelection = {rect, contains, place, copy, paste, move};
  if (typeof module !== 'undefined' && module.exports) module.exports = PixelSelection;
  else root.PixelSelection = PixelSelection;
})(globalThis);
