/**
 * Tests for the todo store.
 *
 *   node --test js/todo-store.test.js
 *
 * Pure data, so no DOM. The storage is a Map behind getItem/setItem; the id
 * generator is injected so the ids are predictable.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { STORAGE_KEY, add, load, remove, save, toggle } from './todo-store.js';

const fakeStorage = (initial = {}) => {
  const map = new Map(Object.entries(initial));
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    map,
  };
};

const ids = () => { let n = 0; return () => `id-${++n}`; };

const fixture = () => [
  { id: 'a', text: 'write the store', done: false },
  { id: 'b', text: 'test it', done: true },
];

test('load: empty storage gives an empty list', () => {
  assert.deepEqual(load(fakeStorage()), []);
});

test('load: garbage JSON gives an empty list', () => {
  assert.deepEqual(load(fakeStorage({ [STORAGE_KEY]: '{not json' })), []);
});

test('load: a non-array gives an empty list', () => {
  assert.deepEqual(load(fakeStorage({ [STORAGE_KEY]: '{"id":"a"}' })), []);
});

test('load: malformed items are dropped, well-formed ones kept', () => {
  const stored = JSON.stringify([
    { id: 'a', text: 'ok', done: false },
    { id: 'b', text: 'no done flag' },
    { id: '', text: 'empty id', done: false },
    { id: 'c', text: 42, done: true },
    null,
    'string',
    { id: 'd', text: 'extra field', done: true, colour: 'red' },
  ]);
  assert.deepEqual(load(fakeStorage({ [STORAGE_KEY]: stored })), [
    { id: 'a', text: 'ok', done: false },
    { id: 'd', text: 'extra field', done: true },
  ]);
});

test('load: a storage that throws gives an empty list', () => {
  const storage = { getItem() { throw new Error('denied'); } };
  assert.deepEqual(load(storage), []);
});

test('save then load round-trips', () => {
  const storage = fakeStorage();
  assert.equal(save(storage, fixture()), true);
  assert.deepEqual(load(storage), fixture());
});

test('save: a custom key is honoured by both sides', () => {
  const storage = fakeStorage();
  save(storage, fixture(), 'other');
  assert.deepEqual(load(storage), []);
  assert.deepEqual(load(storage, 'other'), fixture());
});

test('save: returns false when setItem throws', () => {
  const storage = { setItem() { throw new Error('quota'); } };
  assert.equal(save(storage, fixture()), false);
});

test('add: appends a trimmed todo with the injected id', () => {
  const next = add([], '  buy milk  ', ids());
  assert.deepEqual(next, [{ id: 'id-1', text: 'buy milk', done: false }]);
});

test('add: blank text returns the same array', () => {
  const todos = fixture();
  assert.equal(add(todos, '   ', ids()), todos);
  assert.equal(add(todos, '', ids()), todos);
  assert.equal(add(todos, null, ids()), todos);
});

test('add: does not mutate its input', () => {
  const todos = fixture();
  const snapshot = JSON.stringify(todos);
  add(todos, 'more', ids());
  assert.equal(JSON.stringify(todos), snapshot);
});

test('add: uses crypto.randomUUID by default', () => {
  const [todo] = add([], 'x');
  assert.match(todo.id, /^[0-9a-f-]{36}$/);
});

test('toggle: flips only the target and keeps order', () => {
  const next = toggle(fixture(), 'a');
  assert.deepEqual(next, [
    { id: 'a', text: 'write the store', done: true },
    { id: 'b', text: 'test it', done: true },
  ]);
  assert.deepEqual(toggle(next, 'b')[1], { id: 'b', text: 'test it', done: false });
});

test('toggle: unknown id returns the same array', () => {
  const todos = fixture();
  assert.equal(toggle(todos, 'zzz'), todos);
});

test('toggle: does not mutate its input', () => {
  const todos = fixture();
  toggle(todos, 'a');
  assert.equal(todos[0].done, false);
});

test('remove: drops the target and keeps the rest', () => {
  assert.deepEqual(remove(fixture(), 'a'), [{ id: 'b', text: 'test it', done: true }]);
});

test('remove: unknown id returns the same array', () => {
  const todos = fixture();
  assert.equal(remove(todos, 'zzz'), todos);
});

test('remove: does not mutate its input', () => {
  const todos = fixture();
  remove(todos, 'a');
  assert.equal(todos.length, 2);
});
