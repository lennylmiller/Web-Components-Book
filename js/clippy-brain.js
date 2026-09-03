/**
 * The thing that turns a signal from the page into a suggestion. Canned by
 * default, behind an interface small enough that a model could be handed in
 * later without this repo growing a package.json: anything with
 * suggest(signal, context) returning { id, confidence, value, context } or
 * null will do.
 *
 * The words themselves do not live here. A suggestion's id names a
 * <template data-suggestion="…"> in the agent's light DOM, so the text is
 * page-authored HTML: real, findable, translatable. fill() substitutes
 * {placeholders} from the context into it.
 */

/**
 * A brain from a table of signal → suggestion. An entry may be a function of
 * the context, returning a suggestion or null to stay quiet.
 */
export function cannedBrain(table = {}) {
  return {
    suggest(signal, context = {}) {
      const entry = Object.hasOwn(table, signal) ? table[signal] : null;
      const s = typeof entry === 'function' ? entry(context) : entry;
      if (!s) return null;
      return {
        id: typeof s.id === 'string' && s.id ? s.id : signal,
        confidence: clamp01(s.confidence ?? 1),
        value: clamp01(s.value ?? 1),
        context: { ...context, ...(s.context ?? {}) },
      };
    },
  };
}

const clamp01 = value => Math.min(1, Math.max(0, Number(value) || 0));

/** Replace {key} in text with context[key]; an unknown key is left as is. */
export function fill(text, context = {}) {
  return String(text).replace(/\{(\w+)\}/g, (match, key) =>
    (Object.hasOwn(context, key) ? String(context[key]) : match));
}
