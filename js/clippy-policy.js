/**
 * When Clippy is allowed to speak without being asked. Pure data: the clock
 * and the storage are passed in, so this runs under node --test with fakes
 * and in the page with Date.now and localStorage.
 *
 * The original Office Assistant's reputation came from its interruption
 * policy, not its character. This models that as a budget, not a list of
 * rules. Summoned mode never comes through here: the user pressed Help, so
 * there are no gates. Everything volunteered has to pass all of these:
 *
 *   score     confidence × value clears a threshold; confidence alone is not enough
 *   busy      the user is not mid-action (the page decides what that means)
 *   budget    a few unsolicited appearances per session, then silence
 *   backoff   per suggestion: a dismissal doubles its cooldown, a third mutes
 *             it for good, an acceptance shortens it
 *   patience  a global allowance debited by every unsolicited appearance and
 *             every dismissal, regained slowly with time; at zero he is quiet
 *             for the rest of the session
 *
 * Backoff and patience persist. If they reset on reload, the original's
 * reputation has been rebuilt exactly. The session budget does not persist:
 * it is what "session" means.
 */

export const STORAGE_KEY = 'canvas-clippy';
export const VERSION = 1;

export const DEFAULTS = Object.freeze({
  threshold: 0.4,        // confidence × value must reach this
  budget: 3,             // unsolicited appearances per session
  cooldown: 60_000,      // ms after the first dismissal; doubles each time
  strikes: 3,            // dismissals before a suggestion is muted for good
  patience: 3,           // appearances and dismissals each cost one
  regen: 1 / 600_000,    // patience regained per ms: one per ten minutes
});

const isNumber = value => typeof value === 'number' && Number.isFinite(value);

const fresh = (config, now) => ({
  version: VERSION, patience: config.patience, patienceAt: now, suggestions: {},
});

/** Read persisted state back, or start fresh on anything malformed. */
function load(storage, key, config, now) {
  const blank = fresh(config, now);
  if (!storage) return blank;
  let raw;
  try { raw = storage.getItem(key); } catch { return blank; }
  if (typeof raw !== 'string') return blank;
  let parsed;
  try { parsed = JSON.parse(raw); } catch { return blank; }
  if (!parsed || typeof parsed !== 'object' || parsed.version !== VERSION) return blank;
  if (!isNumber(parsed.patience) || !isNumber(parsed.patienceAt)) return blank;
  if (!parsed.suggestions || typeof parsed.suggestions !== 'object') return blank;

  const suggestions = {};
  for (const [id, entry] of Object.entries(parsed.suggestions)) {
    if (!entry || typeof entry !== 'object') continue;
    const { dismissals, accepts, shown, until, muted } = entry;
    if (![dismissals, accepts, shown, until].every(isNumber) || typeof muted !== 'boolean') continue;
    suggestions[id] = { dismissals, accepts, shown, until, muted };
  }
  return {
    version: VERSION,
    patience: Math.min(config.patience, parsed.patience),
    patienceAt: parsed.patienceAt,
    suggestions,
  };
}

function save(storage, key, state) {
  if (!storage) return false;
  try { storage.setItem(key, JSON.stringify(state)); return true; } catch { return false; }
}

/**
 * Make a policy. Options override DEFAULTS. Returns an object whose
 * consider() never mutates, and whose shown(), dismissed() and accepted()
 * record what happened and persist.
 */
export function createPolicy({ clock = () => Date.now(), storage = null, key = STORAGE_KEY, ...options } = {}) {
  const config = { ...DEFAULTS, ...options };
  let state = load(storage, key, config, clock());
  let appearances = 0;
  let quiet = false;

  const persist = () => save(storage, key, state);
  const entry = id => (state.suggestions[id] ??= { dismissals: 0, accepts: 0, shown: 0, until: 0, muted: false });

  const patienceNow = () => {
    const gained = Math.max(0, clock() - state.patienceAt) * config.regen;
    return Math.min(config.patience, state.patience + gained);
  };
  const spend = amount => {
    state.patience = patienceNow() - amount;
    state.patienceAt = clock();
    if (state.patience <= 0) quiet = true;
  };
  const verdict = (allowed, reason, extra = {}) => ({ allowed, reason, ...extra });

  return {
    config,

    /** May this suggestion surface right now? Does not change anything. */
    consider({ id, confidence = 1, value = 1, busy = false } = {}) {
      if (typeof id !== 'string' || !id) return verdict(false, 'no-id');
      const now = clock();
      const known = state.suggestions[id];
      if (known?.muted) return verdict(false, 'muted');
      if (known && known.until > now) return verdict(false, 'backoff', { until: known.until });
      if (quiet || patienceNow() <= 0) return verdict(false, 'annoyed');
      if (appearances >= config.budget) return verdict(false, 'budget');
      if (busy) return verdict(false, 'busy');
      const score = confidence * value;
      if (!(score >= config.threshold)) return verdict(false, 'score', { score });
      return verdict(true, 'ok', { score });
    },

    /** It surfaced. Costs one appearance and one patience. */
    shown(id) {
      appearances++;
      entry(id).shown++;
      spend(1);
      persist();
    },

    /** The user sent it away. Cooldown doubles; the third time mutes it for good. */
    dismissed(id) {
      const e = entry(id);
      e.dismissals++;
      spend(1);
      if (e.dismissals >= config.strikes) e.muted = true;
      else e.until = clock() + config.cooldown * 2 ** (e.dismissals - 1);
      persist();
    },

    /** The user took it up. Backoff eases, and some patience comes back. */
    accepted(id) {
      const e = entry(id);
      e.accepts++;
      e.dismissals = Math.max(0, e.dismissals - 1);
      e.until = clock() + config.cooldown / 2;
      spend(-0.5);
      persist();
    },

    /** Appearances left this session. */
    get budget() { return Math.max(0, config.budget - appearances); },
    /** The patience allowance right now, regeneration included. */
    get patience() { return patienceNow(); },
    /** Quiet for the rest of the session, or until patience regenerates. */
    get quiet() { return quiet || patienceNow() <= 0; },

    /** A copy of everything, for tests and a debug readout. */
    snapshot() {
      return { ...structuredClone(state), patience: patienceNow(), appearances, quiet: this.quiet };
    },

    /** Forget everything, including what was persisted. */
    reset() {
      state = fresh(config, clock());
      appearances = 0;
      quiet = false;
      persist();
    },
  };
}
