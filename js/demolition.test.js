/**
 * The countdown model, under Node's own runner:
 *
 *   node --test 'js/**\/*.test.js'
 *
 * The boundary tests are the load-bearing ones: a numeral that flips one
 * millisecond early or late is invisible by eye and wrong on the tick.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { DURATION, STEPS, TICK_HZ, at, stepTimes } from './demolition.js';

test('constants: three seconds, three numerals, three rising ticks', () => {
  assert.equal(DURATION, 3000);
  assert.equal(STEPS, 3);
  assert.equal(TICK_HZ.length, STEPS);
  for (let i = 1; i < TICK_HZ.length; i++) assert.ok(TICK_HZ[i] > TICK_HZ[i - 1]);
});

test('stepTimes: one numeral per second from zero', () => {
  assert.deepEqual(stepTimes(), [0, 1000, 2000]);
  assert.deepEqual(stepTimes(1000, 4), [0, 250, 500, 750]);
});

test('at: the start shows 3 with nothing burnt', () => {
  assert.deepEqual(at(0), { step: 3, phase: 0, fuse: 0, done: false });
});

test('at: numerals flip exactly on the second', () => {
  assert.equal(at(999).step, 3);
  assert.equal(at(1000).step, 2);
  assert.equal(at(1999).step, 2);
  assert.equal(at(2000).step, 1);
  assert.equal(at(2999).step, 1);
  assert.equal(at(1000).phase, 0);
  assert.ok(Math.abs(at(1500).phase - 0.5) < 1e-9);
});

test('at: done at the duration and stays done', () => {
  assert.deepEqual(at(3000), { step: 0, phase: 1, fuse: 1, done: true });
  assert.deepEqual(at(99999), at(3000));
});

test('at: bad input clamps instead of throwing', () => {
  assert.deepEqual(at(-5), at(0));
  assert.deepEqual(at(NaN), at(0));
  assert.deepEqual(at(undefined), at(0));
});

test('at: the fuse only ever burns forward', () => {
  let last = -1;
  for (let t = 0; t <= DURATION; t += 10) {
    const { fuse } = at(t);
    assert.ok(fuse >= last, `fuse went backwards at ${t}ms`);
    assert.ok(fuse >= 0 && fuse <= 1);
    last = fuse;
  }
});

test('at: honours a custom duration and step count', () => {
  assert.equal(at(0, 2000, 2).step, 2);
  assert.equal(at(1000, 2000, 2).step, 1);
  assert.ok(at(2000, 2000, 2).done);
});
