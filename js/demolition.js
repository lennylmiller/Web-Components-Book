/**
 * The Delete countdown as data. No DOM, no clock: the caller passes the time
 * since the countdown started and gets back what should be on screen, so this
 * runs under node --test and the overlay module is left holding only the
 * canvas and the timers.
 *
 * The countdown is an undo window: nothing is removed until at(t).done is true.
 */

/** Length of the countdown, in ms. */
export const DURATION = 3000;

/** Numerals painted: 3, 2, 1. */
export const STEPS = 3;

/** Pitches for the three ticks, rising: A4, C#5, E5. */
export const TICK_HZ = [440, 554, 659];

/** Times, in ms from the start, at which each numeral appears: [0, 1000, 2000]. */
export function stepTimes(duration = DURATION, steps = STEPS) {
  const each = duration / steps;
  return Array.from({ length: steps }, (_, i) => i * each);
}

/**
 * The countdown's state at time t (ms since start). Never throws; a negative,
 * NaN or overlong t clamps to the ends.
 *
 *   step   the numeral showing, STEPS down to 1, then 0 when done
 *   phase  0..1 through the current numeral's second
 *   fuse   0..1 of the border burnt away
 *   done   true from t >= duration
 */
export function at(t, duration = DURATION, steps = STEPS) {
  const clamped = Math.min(Math.max(0, Number(t) || 0), duration);
  if (clamped >= duration) return { step: 0, phase: 1, fuse: 1, done: true };
  const each = duration / steps;
  const index = Math.floor(clamped / each);
  return {
    step: steps - index,
    phase: (clamped - index * each) / each,
    fuse: clamped / duration,
    done: false,
  };
}
