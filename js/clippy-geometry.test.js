/**
 * Tests for the peel geometry.
 *
 *   node --test js/clippy-geometry.test.js
 *
 * The one that matters is "the clip and the flap share a fold": the seam
 * between the page's clip-path and the painted flap is the place this design
 * is most likely to be wrong, and this is where it is pinned.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PEEL_VAR, clipPathFor, clipPathFromVar, clipVertices, peelGeometry, reflect,
} from './clippy-geometry.js';

const near = (a, b, message) => assert.ok(Math.abs(a - b) < 1e-9, message ?? `${a} != ${b}`);
const nearPoint = ([ax, ay], [bx, by], message) => { near(ax, bx, message); near(ay, by, message); };

test('a flat page: nothing is cut and the fold sits on the corner', () => {
  const g = peelGeometry(0, 160);
  assert.deepEqual(g.fold, [[160, 0], [160, 0]]);
  assert.deepEqual(g.cut, [[160, 0], [160, 0], [160, 0]]);
  const v = clipVertices(g.clipPath, 700, 900);
  assert.deepEqual(v, [[0, 0], [700, 0], [700, 0], [700, 900], [0, 900]]);
});

test('the clip and the flap share a fold', () => {
  const side = 164;
  const width = 736;
  for (const peel of [1, 37.5, 100, 140]) {
    const g = peelGeometry(peel, side);
    const v = clipVertices(g.clipPath, width, 1200);
    // Vertices 1 and 2 of the clip are the crease, in page coordinates. The
    // canvas is anchored to the page's top-right corner, so shifting them by
    // (width - side) must land exactly on the fold the flap is painted from.
    const shift = width - side;
    nearPoint([v[1][0] - shift, v[1][1]], g.fold[0], `fold start at peel ${peel}`);
    nearPoint([v[2][0] - shift, v[2][1]], g.fold[1], `fold end at peel ${peel}`);
    // The fold is also an edge of both triangles.
    assert.deepEqual(g.cut.slice(0, 1).concat(g.cut.slice(2)), g.fold);
    assert.deepEqual(g.flap.slice(0, 2), g.fold);
  }
});

test('the flap is the cut corner mirrored across the fold', () => {
  const g = peelGeometry(90, 120);
  const corner = g.cut[1];
  nearPoint(reflect(corner, g.fold), g.flap[2]);
});

test('the CSS form reads the same number the canvas does', () => {
  for (const peel of [0, 12, 88.25]) {
    const css = clipPathFromVar().replaceAll(`var(${PEEL_VAR})`, `${peel}px`);
    assert.equal(css, clipPathFor(peel));
    assert.equal(peelGeometry(peel, 200).clipPath, clipPathFor(peel));
  }
});

test('the fold is clamped to the canvas', () => {
  assert.equal(peelGeometry(-5, 100).peel, 0);
  assert.equal(peelGeometry(500, 100).peel, 100);
  assert.equal(peelGeometry('nonsense', 100).peel, 0);
});

test('clipVertices refuses a polygon it cannot read', () => {
  assert.throws(() => clipVertices('polygon(0 0, 1em 0)', 10, 10));
  assert.throws(() => clipVertices('circle(50%)', 10, 10));
});
