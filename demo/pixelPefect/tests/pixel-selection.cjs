'use strict';

const assert = require('node:assert/strict');
const {rect, contains, place, copy, paste, move} = require('../dist/pixel-selection.js');

const source = Object.freeze({x: 1, y: 1, w: 3, h: 2});
for (const [a, b] of [[[1, 1], [3, 2]], [[1, 2], [3, 1]]]) {
  assert.deepEqual(rect(a, b), source);
  assert.deepEqual(rect(b, a), source);
}
for (const p of [[1, 1], [3, 2], [2, 1]]) assert.ok(contains(source, p));
for (const p of [[0, 1], [4, 1], [1, 0], [1, 3]]) assert.ok(!contains(source, p));
assert.deepEqual(rect([63, 63], [63, 63]), {x: 63, y: 63, w: 1, h: 1});
assert.deepEqual(place(source, 8, 5), {x: 8, y: 5, w: 3, h: 2});
assert.deepEqual(place(source, -9, -1), {x: 0, y: 0, w: 3, h: 2});
const corner = Object.freeze(place(source, 67, 63));
assert.deepEqual(corner, {x: 61, y: 62, w: 3, h: 2});
const full = rect([63, 0], [0, 63]);
assert.deepEqual(place(full, 12, 50), {x: 0, y: 0, w: 64, h: 64});

const at = (x, y) => y * 64 + x;
const base = Array(4096).fill('.');
base.splice(at(1, 1), 3, 'a', null, 'b');
base.splice(at(1, 2), 3, 'c', 'd', 'e');
Object.freeze(base);
const block = Object.freeze(copy(base, source));
Object.freeze(block.pixels);
assert.deepEqual(block, {w: 3, h: 2, pixels: ['a', null, 'b', 'c', 'd', 'e']});
const independent = copy(base, full);
independent.pixels[at(1, 1)] = 'z';
assert.equal(base[at(1, 1)], 'a');

const pasted = base.slice();
pasted.splice(at(61, 62), 3, 'a', '.', 'b');
pasted.splice(at(61, 63), 3, 'c', 'd', 'e');
assert.deepEqual(paste(base, block, corner), pasted, 'Transparent pixels preserve the destination');
const moved = pasted.slice();
moved.fill(null, at(1, 1), at(4, 1)).fill(null, at(1, 2), at(4, 2));
assert.deepEqual(move(base, source, corner), moved, 'Only a move clears the source');

const overlap = base.slice();
overlap.fill(null, at(1, 1), at(4, 1));
overlap.splice(at(1, 2), 4, null, 'a', null, 'b');
overlap.splice(at(2, 3), 3, 'c', 'd', 'e');
assert.deepEqual(move(base, source, place(source, 2, 2)), overlap, 'Clear before overlay, even under transparent pixels');
const stationary = move(base, source, source);
assert.notEqual(stationary, base);
assert.deepEqual(stationary, base);

console.log('PASS: selection bounds, independent copies, transparent paste and overlapping moves.');
