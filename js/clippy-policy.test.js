/**
 * Tests for the speaking policy.
 *
 *   node --test js/clippy-policy.test.js
 *
 * The clock is a number we advance by hand; the storage is a Map behind
 * getItem/setItem, so "reload" is just a second createPolicy over it.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, STORAGE_KEY, createPolicy } from './clippy-policy.js';

const fakeStorage = (initial = {}) => {
  const map = new Map(Object.entries(initial));
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    map,
  };
};

const world = (options = {}) => {
  const time = { now: 1_000_000 };
  const storage = fakeStorage();
  const make = () => createPolicy({ clock: () => time.now, storage, ...options });
  return { time, storage, policy: make(), make };
};

const good = { id: 'tip', confidence: 0.9, value: 0.8 };

test('a confident, valuable suggestion is allowed', () => {
  const { policy } = world();
  const v = policy.consider(good);
  assert.equal(v.allowed, true);
  assert.equal(v.reason, 'ok');
  assert.ok(Math.abs(v.score - 0.72) < 1e-9);
});

test('score: confidence alone is not enough', () => {
  const { policy } = world();
  const v = policy.consider({ id: 'tip', confidence: 1, value: 0.2 });
  assert.equal(v.allowed, false);
  assert.equal(v.reason, 'score');
});

test('busy: nothing surfaces while the user is mid-action', () => {
  const { policy } = world();
  assert.equal(policy.consider({ ...good, busy: true }).reason, 'busy');
});

test('a missing id is refused', () => {
  const { policy } = world();
  assert.equal(policy.consider({ confidence: 1, value: 1 }).reason, 'no-id');
});

test('budget: the session allows a few appearances, then none', () => {
  const { policy } = world({ patience: 10 });
  assert.equal(policy.budget, DEFAULTS.budget);
  for (let i = 0; i < DEFAULTS.budget; i++) {
    assert.equal(policy.consider({ ...good, id: `t${i}` }).allowed, true);
    policy.shown(`t${i}`);
  }
  assert.equal(policy.budget, 0);
  assert.equal(policy.consider({ ...good, id: 'another' }).reason, 'budget');
});

test('backoff: a dismissal doubles the cooldown, the third mutes for good', () => {
  const { policy, time } = world({ patience: 100, budget: 100 });
  policy.shown('tip');
  policy.dismissed('tip');
  let v = policy.consider(good);
  assert.equal(v.reason, 'backoff');
  assert.equal(v.until, time.now + DEFAULTS.cooldown);

  time.now += DEFAULTS.cooldown + 1;
  assert.equal(policy.consider(good).allowed, true);
  policy.shown('tip');
  policy.dismissed('tip');
  v = policy.consider(good);
  assert.equal(v.reason, 'backoff');
  assert.equal(v.until, time.now + DEFAULTS.cooldown * 2);

  time.now += DEFAULTS.cooldown * 2 + 1;
  policy.shown('tip');
  policy.dismissed('tip');
  assert.equal(policy.consider(good).reason, 'muted');
  time.now += 1e12;
  assert.equal(policy.consider(good).reason, 'muted', 'muted never expires');
});

test('backoff is per suggestion, not global', () => {
  const { policy } = world({ patience: 100 });
  policy.shown('a');
  policy.dismissed('a');
  assert.equal(policy.consider({ ...good, id: 'a' }).reason, 'backoff');
  assert.equal(policy.consider({ ...good, id: 'b' }).allowed, true);
});

test('acceptance shortens the cooldown and forgives a dismissal', () => {
  const { policy, time } = world({ patience: 100, budget: 100 });
  policy.shown('tip');
  policy.dismissed('tip');
  time.now += DEFAULTS.cooldown + 1;
  policy.shown('tip');
  policy.accepted('tip');
  const v = policy.consider(good);
  assert.equal(v.reason, 'backoff');
  assert.equal(v.until, time.now + DEFAULTS.cooldown / 2);
  assert.equal(policy.snapshot().suggestions.tip.dismissals, 0);
});

test('backoff survives a reload; the session budget does not', () => {
  const { policy, make, storage } = world({ patience: 100 });
  policy.shown('tip');
  policy.dismissed('tip');
  assert.ok(storage.map.has(STORAGE_KEY));

  const again = make();
  assert.equal(again.consider(good).reason, 'backoff');
  assert.equal(again.budget, DEFAULTS.budget);
});

test('patience: appearances and dismissals wear it down until he is quiet', () => {
  const { policy } = world({ budget: 100 });
  assert.equal(policy.patience, DEFAULTS.patience);
  policy.shown('a');
  policy.dismissed('a');   // 1 left
  assert.equal(policy.quiet, false);
  policy.shown('b');       // 0: quiet
  assert.equal(policy.quiet, true);
  assert.equal(policy.consider({ ...good, id: 'c' }).reason, 'annoyed');
});

test('patience regenerates with time, but quiet latches for the session', () => {
  const { policy, time, make } = world({ budget: 100 });
  for (const id of ['a', 'b', 'c']) policy.shown(id);
  assert.equal(policy.quiet, true);

  time.now += 30 * 60_000;   // half an hour: three patience back
  assert.equal(policy.patience, DEFAULTS.patience);
  assert.equal(policy.quiet, true, 'this session stays quiet');

  const next = make();       // a reload is a new session
  assert.equal(next.quiet, false);
  assert.equal(next.consider(good).allowed, true);
});

test('patience does not regenerate past its ceiling', () => {
  const { policy, time } = world();
  time.now += 1e9;
  assert.equal(policy.patience, DEFAULTS.patience);
});

test('an acceptance gives a little patience back', () => {
  const { policy } = world({ budget: 100 });
  policy.shown('a');
  policy.accepted('a');
  assert.equal(policy.patience, DEFAULTS.patience - 0.5);
});

test('corrupt or foreign storage is ignored', () => {
  const clock = () => 5;
  for (const raw of ['{not json', '[]', '{"version":99}', '{"version":1,"patience":"x"}',
    JSON.stringify({ version: 1, patience: 1, patienceAt: 0, suggestions: { a: { dismissals: 'no' } } })]) {
    const policy = createPolicy({ clock, storage: fakeStorage({ [STORAGE_KEY]: raw }) });
    assert.equal(policy.consider({ ...good, id: 'a' }).allowed, true, raw);
  }
});

test('a storage that throws costs nothing', () => {
  const storage = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('quota'); } };
  const policy = createPolicy({ clock: () => 0, storage });
  assert.equal(policy.consider(good).allowed, true);
  policy.shown('tip');
  policy.dismissed('tip');
  assert.equal(policy.consider(good).reason, 'backoff');
});

test('no storage means no persistence and no error', () => {
  const policy = createPolicy({ clock: () => 0 });
  policy.shown('tip');
  assert.equal(policy.snapshot().suggestions.tip.shown, 1);
});

test('reset forgets everything, persisted state included', () => {
  const { policy, make } = world();
  policy.shown('tip');
  policy.dismissed('tip');
  policy.reset();
  assert.equal(policy.consider(good).allowed, true);
  assert.equal(policy.budget, DEFAULTS.budget);
  assert.equal(make().consider(good).allowed, true);
});

test('consider never mutates', () => {
  const { policy } = world();
  const before = JSON.stringify(policy.snapshot());
  policy.consider(good);
  policy.consider({ ...good, busy: true });
  assert.equal(JSON.stringify(policy.snapshot()), before);
});
