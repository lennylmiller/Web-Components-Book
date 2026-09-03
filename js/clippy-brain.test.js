import test from 'node:test';
import assert from 'node:assert/strict';
import { cannedBrain, fill } from './clippy-brain.js';

test('a table entry becomes a suggestion named after the signal', () => {
  const brain = cannedBrain({ 'invalid-submit': { confidence: 0.9, value: 0.5 } });
  assert.deepEqual(brain.suggest('invalid-submit', { attempts: 2 }), {
    id: 'invalid-submit', confidence: 0.9, value: 0.5, context: { attempts: 2 },
  });
});

test('an unknown signal, or an entry that declines, is null', () => {
  const brain = cannedBrain({ quiet: () => null });
  assert.equal(brain.suggest('nothing'), null);
  assert.equal(brain.suggest('quiet'), null);
  assert.equal(brain.suggest('toString'), null);
});

test('a function entry sees the context and may rename and enrich', () => {
  const brain = cannedBrain({
    'done-pile': ({ done }) => (done >= 3 ? { id: 'clear', value: done / 10, context: { noun: 'things' } } : null),
  });
  assert.equal(brain.suggest('done-pile', { done: 2 }), null);
  assert.deepEqual(brain.suggest('done-pile', { done: 5 }), {
    id: 'clear', confidence: 1, value: 0.5, context: { done: 5, noun: 'things' },
  });
});

test('confidence and value are clamped to 0..1', () => {
  const brain = cannedBrain({ s: { confidence: 7, value: -1 } });
  const s = brain.suggest('s');
  assert.equal(s.confidence, 1);
  assert.equal(s.value, 0);
});

test('fill substitutes placeholders and leaves unknown ones alone', () => {
  assert.equal(fill('You have {done} done, {name}.', { done: 3 }), 'You have 3 done, {name}.');
});
