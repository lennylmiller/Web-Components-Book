/**
 * The countdown and blast model, under Node's own runner:
 *
 *   node --test 'js/**\/*.test.js'
 *
 * The boundary tests are the load-bearing ones for the countdown: a numeral
 * that flips one millisecond early or late is invisible by eye and wrong on
 * the tick. For the blast it is the invariants over a seeded random source:
 * a thousand draws that never stack two bursts and never put a particle
 * outside the row, which is exactly the class of bug that ships looking fine.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BLAST, BURSTS, BURST_LIFE, DURATION, STEPS, TICK_HZ,
  at, burstAt, burstOrigins, particles, stepTimes,
} from './demolition.js';

/** mulberry32: a small seeded generator, so a failing draw is reproducible. */
const seeded = seed => () => {
  seed = (seed + 0x6D2B79F5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

test('constants: three seconds, three numerals, three rising ticks, then a blast', () => {
  assert.equal(DURATION, 3000);
  assert.equal(STEPS, 3);
  assert.equal(TICK_HZ.length, STEPS);
  for (let i = 1; i < TICK_HZ.length; i++) assert.ok(TICK_HZ[i] > TICK_HZ[i - 1]);
  assert.ok(BLAST > BURST_LIFE, 'the blast outlasts a single burst');
  assert.equal(BURSTS, 3);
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

test('burstOrigins: a thousand draws are always inset and never stacked', () => {
  const random = seeded(7);
  const width = 736;
  for (let i = 0; i < 1000; i++) {
    const bursts = burstOrigins(width, random);
    assert.equal(bursts.length, BURSTS);
    for (const { x } of bursts) {
      assert.ok(x >= width * 0.12 - 1e-9 && x <= width * 0.88 + 1e-9, `x ${x} outside the inset at draw ${i}`);
    }
    for (let a = 0; a < bursts.length; a++) {
      for (let b = a + 1; b < bursts.length; b++) {
        assert.ok(Math.abs(bursts[a].x - bursts[b].x) >= width * 0.2 - 1e-9, `bursts stacked at draw ${i}`);
      }
    }
  }
});

test('burstOrigins: delays start at zero and climb by the stagger, so it reads as a chain', () => {
  const random = seeded(11);
  for (let i = 0; i < 200; i++) {
    const bursts = burstOrigins(500, random);
    assert.equal(bursts[0].delay, 0);
    for (let k = 1; k < bursts.length; k++) {
      const gap = bursts[k].delay - bursts[k - 1].delay;
      assert.ok(gap >= 40 && gap <= 90, `stagger ${gap} out of range`);
    }
    assert.ok(bursts.at(-1).delay + BURST_LIFE <= BLAST, 'the last burst ends inside the blast');
  }
});

test('burstOrigins: a hostile random source still spaces the bursts', () => {
  // Always the same number: every draw stacks, so the fallback has to work.
  const bursts = burstOrigins(600, () => 0.5);
  assert.equal(bursts.length, BURSTS);
  for (let a = 0; a < bursts.length; a++) {
    for (let b = a + 1; b < bursts.length; b++) {
      assert.ok(Math.abs(bursts[a].x - bursts[b].x) >= 600 * 0.2 - 1e-9);
    }
  }
  assert.deepEqual(burstOrigins(600, () => 0.5, { count: 1 }).map(b => b.x), [300]);
});

test('burstOrigins: the same seed gives the same bursts', () => {
  assert.deepEqual(burstOrigins(700, seeded(3)), burstOrigins(700, seeded(3)));
});

test('particles: sideways, never much lift, and no two draws alike', () => {
  const parts = particles(seeded(5));
  assert.equal(parts.length, 14);
  for (const p of parts) {
    assert.ok(Math.abs(p.vx) >= 60 && Math.abs(p.vx) <= 240);
    assert.ok(p.vy >= -60 && p.vy <= 20);
    assert.ok(p.size >= 1.5 && p.size <= 3.5);
    assert.ok(p.tint >= 0 && p.tint < 1);
  }
  assert.notDeepEqual(particles(seeded(5)), particles(seeded(6)));
});

test('burstAt: null before the burst and after its life', () => {
  const parts = particles(seeded(1));
  assert.equal(burstAt(-1, parts, 36), null);
  assert.equal(burstAt(NaN, parts, 36), null);
  assert.equal(burstAt(BURST_LIFE, parts, 36), null);
  assert.notEqual(burstAt(0, parts, 36), null);
});

test('burstAt: no particle ever leaves the row, at any height a todo row has', () => {
  const random = seeded(9);
  for (let draw = 0; draw < 200; draw++) {
    const parts = particles(random);
    for (const height of [24, 30, 36.4375, 48]) {
      for (let tb = 0; tb < BURST_LIFE; tb += 10) {
        for (const p of burstAt(tb, parts, height).particles) {
          assert.ok(p.y >= 0 && p.y <= height, `particle at y=${p.y} in a ${height}px row at ${tb}ms`);
        }
      }
    }
  }
});

test('burstAt: the flash dies fast, the ring grows and fades, the particles fade to nothing', () => {
  const parts = particles(seeded(2));
  const early = burstAt(0, parts, 36);
  const mid = burstAt(BURST_LIFE / 2, parts, 36);
  const late = burstAt(BURST_LIFE - 1, parts, 36);
  assert.equal(early.flash, 1);
  assert.equal(burstAt(200, parts, 36).flash, 0);
  assert.ok(mid.ring.radius > early.ring.radius && late.ring.radius > mid.ring.radius);
  assert.ok(late.ring.alpha < 0.01);
  assert.ok(late.particles.every(p => p.alpha < 0.01));
  assert.ok(late.particles.every(p => Math.abs(p.dx) > 0), 'particles have moved sideways');
});
