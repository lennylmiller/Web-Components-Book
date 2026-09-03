/**
 * Tests for the walkable surfaces and the route planner.
 *
 *   node --test js/clippy-surfaces.test.js
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { floorBelow, planRoute, surfacesFrom } from './clippy-surfaces.js';

const rect = (id, left, top, width, height = 20, extra = {}) =>
  ({ id, left, top, width, height, ...extra });

const types = steps => steps.map(step => step.type);

test('surfacesFrom: keeps the top edge, drops narrow ledges, sorts top to bottom', () => {
  const surfaces = surfacesFrom([
    rect('low', 0, 300, 400),
    rect('thin', 0, 100, 8),
    rect('high', 20, 50, 300, 30, { element: 'el' }),
  ], { minWidth: 20 });
  assert.deepEqual(surfaces, [
    { id: 'high', left: 20, right: 320, top: 50, element: 'el' },
    { id: 'low', left: 0, right: 400, top: 300 },
  ]);
});

test('floorBelow: the nearest surface under the point, none above it', () => {
  const surfaces = surfacesFrom([rect('a', 0, 100, 500), rect('b', 0, 200, 500), rect('c', 600, 50, 100)]);
  assert.equal(floorBelow(surfaces, 250, 120).id, 'b');
  assert.equal(floorBelow(surfaces, 250, 0).id, 'a');
  assert.equal(floorBelow(surfaces, 650, 60), null);
});

test('planRoute: on the goal surface already is one walk', () => {
  const surfaces = surfacesFrom([rect('row', 0, 100, 500)]);
  const steps = planRoute({ x: 50, y: 100, on: 'row' }, { on: 'row', x: 400 }, surfaces);
  assert.deepEqual(steps, [{ type: 'walk', to: { x: 400, y: 100 }, on: 'row' }]);
});

test('planRoute: a gap that clears is a walk, a hop and a walk', () => {
  const surfaces = surfacesFrom([rect('a', 0, 100, 200), rect('b', 240, 100, 200)]);
  const steps = planRoute({ x: 20, y: 100, on: 'a' }, { on: 'b', x: 400 }, surfaces, { hop: 120 });
  assert.deepEqual(types(steps), ['walk', 'hop', 'walk']);
  assert.deepEqual(steps[0].to, { x: 190, y: 100 });   // inset from the edge
  assert.deepEqual(steps[1].to, { x: 250, y: 100 });
  assert.equal(steps[1].on, 'b');
  assert.deepEqual(steps[2].to, { x: 400, y: 100 });
});

test('planRoute: a lower, overlapping surface is a drop', () => {
  const surfaces = surfacesFrom([rect('top', 0, 100, 500), rect('under', 0, 160, 500)]);
  const steps = planRoute({ x: 300, y: 100, on: 'top' }, { on: 'under', x: 300 }, surfaces);
  assert.deepEqual(types(steps), ['drop']);
  assert.deepEqual(steps[0].to, { x: 300, y: 160 });
});

test('planRoute: nothing reachable becomes a leap rather than a dead end', () => {
  const surfaces = surfacesFrom([rect('a', 0, 100, 100), rect('far', 900, 100, 100)]);
  const steps = planRoute({ x: 10, y: 100, on: 'a' }, { on: 'far', x: 950 }, surfaces, { hop: 120 });
  assert.deepEqual(types(steps), ['walk', 'leap']);
  assert.equal(steps.at(-1).on, 'far');
});

test('planRoute: starting in the air falls to the floor first', () => {
  const surfaces = surfacesFrom([rect('row', 0, 200, 500)]);
  const steps = planRoute({ x: 100, y: 20 }, { on: 'row', x: 100 }, surfaces);
  assert.deepEqual(types(steps), ['fall']);
  assert.deepEqual(steps[0].to, { x: 100, y: 200 });
});

test('planRoute: in the air with no floor below leaps straight to the goal', () => {
  const surfaces = surfacesFrom([rect('row', 300, 200, 100)]);
  const steps = planRoute({ x: 10, y: 20 }, { on: 'row', x: 350 }, surfaces);
  assert.deepEqual(types(steps), ['leap']);
});

test('planRoute: a stack of rows is one drop, since a fall can be any height', () => {
  const surfaces = surfacesFrom([
    rect('r1', 0, 100, 700), rect('r2', 0, 140, 700), rect('r3', 0, 180, 700), rect('r4', 0, 220, 700),
  ]);
  const steps = planRoute({ x: 600, y: 100, on: 'r1' }, { on: 'r4', x: 500 }, surfaces, { hop: 60 });
  assert.deepEqual(types(steps), ['walk', 'drop']);
  assert.deepEqual(steps.at(-1).to, { x: 500, y: 220 });
  assert.equal(steps.at(-1).on, 'r4');
});

test('planRoute: climbing is limited by hop, so a tall step is walked around or leapt', () => {
  const surfaces = surfacesFrom([rect('low', 0, 300, 300), rect('high', 320, 100, 300)]);
  const steps = planRoute({ x: 10, y: 300, on: 'low' }, { on: 'high', x: 500 }, surfaces, { hop: 60 });
  assert.deepEqual(types(steps), ['walk', 'leap']);
});

test('planRoute: an unknown goal throws', () => {
  assert.throws(() => planRoute({ x: 0, y: 0 }, { on: 'nope', x: 0 }, []));
});
