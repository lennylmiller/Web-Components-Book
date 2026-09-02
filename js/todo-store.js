/**
 * The todo list as data. No DOM, no localStorage import: the storage is passed
 * in, so this runs under node --test with a fake and in the page with the real
 * thing. Every function returns a new array and leaves its input alone, which
 * lets todo.html tell "nothing changed" from "something changed" by identity.
 */

export const STORAGE_KEY = 'canvas-todos';

const isTodo = item =>
  item !== null && typeof item === 'object' &&
  typeof item.id === 'string' && item.id.length > 0 &&
  typeof item.text === 'string' &&
  typeof item.done === 'boolean';

/**
 * Read the list back. Anything that is not an array of well-formed todos is
 * dropped rather than thrown: a corrupt entry should cost the reader that
 * entry, not the page.
 */
export function load(storage, key = STORAGE_KEY) {
  let raw;
  try { raw = storage.getItem(key); } catch { return []; }
  if (typeof raw !== 'string') return [];
  let parsed;
  try { parsed = JSON.parse(raw); } catch { return []; }
  if (!Array.isArray(parsed)) return [];
  return parsed.filter(isTodo).map(({ id, text, done }) => ({ id, text, done }));
}

/** Write the list. False when the storage refuses (quota, private mode). */
export function save(storage, todos, key = STORAGE_KEY) {
  try {
    storage.setItem(key, JSON.stringify(todos));
    return true;
  } catch {
    return false;
  }
}

/**
 * Append a todo. The text is trimmed; blank text returns the SAME array, so a
 * caller can `if (next === todos) return;` instead of comparing contents.
 */
export function add(todos, text, id = () => crypto.randomUUID()) {
  const trimmed = typeof text === 'string' ? text.trim() : '';
  if (!trimmed) return todos;
  return [...todos, { id: id(), text: trimmed, done: false }];
}

/** Flip one todo's done flag. An unknown id returns the same array. */
export function toggle(todos, id) {
  if (!todos.some(todo => todo.id === id)) return todos;
  return todos.map(todo => (todo.id === id ? { ...todo, done: !todo.done } : todo));
}

/** Drop one todo. An unknown id returns the same array. */
export function remove(todos, id) {
  if (!todos.some(todo => todo.id === id)) return todos;
  return todos.filter(todo => todo.id !== id);
}
