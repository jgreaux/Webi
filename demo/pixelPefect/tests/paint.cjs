'use strict';

const assert = require('node:assert/strict');
const {createPaintStroke} = require('../dist/paint.js');

const color = '#a9c65b', background = '#303b30';
const blank = Object.freeze(Array(4096).fill(null));
const solid = Object.freeze(Array(4096).fill(background));

function marked(base, points, value = color) {
  const pixels = base.slice();
  for (const [x, y] of points) pixels[y * 64 + x] = value;
  return Object.freeze(pixels);
}

const pencil = createPaintStroke(blank, [1, 4], 'pencil', color, 1, false, false);
const copy = pencil.pixels;
assert.notEqual(copy, blank);
assert.deepEqual(copy, marked(blank, [[1, 4]]), 'A tap paints immediately');
pencil.move([4, 4]);
pencil.move([4, 2]);
assert.equal(pencil.pixels, copy);
assert.deepEqual(copy, marked(blank, [[1, 4], [2, 4], [3, 4], [4, 4], [4, 3], [4, 2]]),
  'Freehand segments accumulate and connect from the previous point');

for (const [mirrorX, mirrorY, xs, ys] of [
  [true, false, [3, 4, 59, 60], [7, 8]],
  [false, true, [3, 4], [7, 8, 55, 56]],
  [true, true, [3, 4, 59, 60], [7, 8, 55, 56]],
]) {
  const stroke = createPaintStroke(blank, [3, 7], 'pencil', color, 2, mirrorX, mirrorY);
  const footprint = xs.flatMap(x => ys.map(y => [x, y]));
  assert.deepEqual(stroke.pixels, marked(blank, footprint), 'Each brush pixel reflects independently');
}
const corner = createPaintStroke(blank, [63, 63], 'pencil', color, 4, true, true);
assert.deepEqual(corner.pixels, marked(blank, [[0, 0], [63, 0], [0, 63], [63, 63]]),
  'A brush clipped to one pixel stays one pixel in every corner');
const center = createPaintStroke(blank, [31, 31], 'pencil', color, 2, true, true);
assert.deepEqual(center.pixels, marked(blank, [[31, 31], [31, 32], [32, 31], [32, 32]]),
  'Overlapping footprints do not expand at the center');

const eraser = createPaintStroke(solid, [15, 2], 'eraser', color, 1, false, true);
eraser.move([13, 4]);
assert.deepEqual(eraser.pixels, marked(solid, [
  [15, 2], [14, 3], [13, 4], [15, 61], [14, 60], [13, 59],
], null), 'The eraser clears continuous mirrored diagonals');

const base = marked(blank, [[2, 1], [61, 1]], background);
const line = createPaintStroke(base, [1, 1], 'line', color, 1, true, false);
const preview = line.pixels;
line.move([3, 1]);
assert.equal(preview[64 + 2], color);
line.move([1, 3]);
assert.equal(line.pixels, preview);
assert.deepEqual(preview, marked(base, [[1, 1], [1, 2], [1, 3], [62, 1], [62, 2], [62, 3]]),
  'A new line preview restores underlying artwork on both sides');

const rect = createPaintStroke(blank, [4, 4], 'rect', color, 1, false, true);
const outline = [[2, 2], [3, 2], [4, 2], [2, 3], [4, 3], [2, 4], [3, 4], [4, 4]];
assert.deepEqual(rect.pixels, marked(blank, [[4, 4], [4, 59]]));
rect.move([6, 6]);
rect.move([2, 2]);
assert.deepEqual(rect.pixels, marked(blank, outline.concat(outline.map(([x, y]) => [x, 63 - y]))),
  'Dragging backwards replaces the rectangle preview and leaves both interiors empty');

// The corners have different colors and shapes. Two isolated pixels only touch
// a component diagonally or by wrapping from the end of one row to the next.
const clear = [[0, 0], [1, 0], [2, 0], [63, 63], [62, 63]];
const red = [[63, 0], [63, 1]];
const islands = marked(solid, [...clear, [3, 1]], null);
const regions = marked(marked(islands, [...red, [0, 2]], '#ff0000'), [[0, 63]]);
const fill = createPaintStroke(regions, [0, 0], 'fill', color, 4, true, true);
const expected = marked(regions, [...clear, ...red]);
assert.deepEqual(fill.pixels, expected, 'Each mirrored seed fills only its own connected region');
fill.move([32, 32]);
assert.deepEqual(fill.pixels, expected, 'Dragging never repeats a fill');
assert.deepEqual(createPaintStroke(blank, [63, 0], 'fill', background, 1, true, true).pixels, solid,
  'A single connected area can cover the whole board');
assert.deepEqual(createPaintStroke(blank, [-1, 1], 'fill', color, 1, true, true).pixels, blank,
  'An out-of-bounds seed must not wrap into another row');

console.log('PASS: non-destructive strokes, shape previews, mirrored brushes, clipping and flood fills.');
