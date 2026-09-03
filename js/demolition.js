/**
 * The Delete countdown and the explosion after it, as data. No DOM, no clock,
 * no Math.random: the caller passes the time since the countdown started and
 * a random source, and gets back what should be on screen. That is what lets
 * node --test pin the things that ship looking fine and then fail in front of
 * a reader: three bursts stacked on one pixel, a particle leaving the row.
 *
 * The countdown is an undo window: nothing is removed until the blast ends.
 */

/** Length of the countdown, in ms. */
export const DURATION = 3000;

/** Numerals painted: 3, 2, 1. */
export const STEPS = 3;

/** Pitches for the three ticks, rising: A4, C#5, E5. */
export const TICK_HZ = [440, 554, 659];

/**
 * Length of the blast after zero, in ms. The item goes when it ends. Long
 * enough for the last burst (two staggers of up to 90 ms) to live its full
 * BURST_LIFE: 180 + 550, with a little air.
 */
export const BLAST = 760;

/** Bursts across the row. */
export const BURSTS = 3;

/** One burst's life, in ms, from its own delay. */
export const BURST_LIFE = 550;

/** Gravity on the particles, in px/s². */
export const GRAVITY = 420;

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

/**
 * Where the bursts go, and when. `count` random x positions across `width`,
 * inset from both ends so the containment reads as containment and not as
 * clipping, and never closer than `spacing` to each other so three draws
 * cannot stack into one blast. Delays climb in draw order by a random
 * stagger, so the chain runs in a random spatial order too.
 *
 * Fractions are of `width`. Draws are rejected until they space out; if the
 * random source is unlucky sixty-four times, they fall back to an even spread
 * with only as much jitter as keeps the spacing.
 */
export function burstOrigins(width, random = Math.random, {
  count = BURSTS, inset = 0.12, spacing = 0.2, stagger = [40, 90],
} = {}) {
  const lo = width * inset;
  const hi = width * (1 - inset);
  const gap = width * spacing;
  const spaced = xs => xs.every((x, i) => xs.every((y, j) => i === j || Math.abs(x - y) >= gap));

  let xs = null;
  for (let attempt = 0; attempt < 64 && !xs; attempt++) {
    const draw = Array.from({ length: count }, () => lo + random() * (hi - lo));
    if (spaced(draw)) xs = draw;
  }
  if (!xs) {
    if (count === 1) {
      xs = [(lo + hi) / 2];
    } else {
      // Jitter of up to (step - gap) keeps neighbours `gap` apart; clamping
      // the ends back inside the inset only moves them toward the middle,
      // by less than the slack, so the spacing survives that too.
      const step = (hi - lo) / (count - 1);
      const jitter = Math.max(0, step - gap);
      xs = Array.from({ length: count }, (_, i) =>
        Math.min(hi, Math.max(lo, lo + i * step + (random() - 0.5) * jitter)));
    }
  }

  let delay = 0;
  return xs.map(x => {
    const burst = { x, delay };
    delay += stagger[0] + random() * (stagger[1] - stagger[0]);
    return burst;
  });
}

/**
 * One burst's particles at birth. Velocities are biased hard to the
 * horizontal on purpose: the row is thirty pixels tall and seven hundred
 * wide, a terrible aspect ratio for an explosion, and a blast that smears
 * sideways along a row reads as a blast where one that leaves the row
 * reads as clipping.
 *
 *   vx, vy  px/s; vy negative is up
 *   size    px
 *   tint    0..1, yellow to red
 */
export function particles(random = Math.random, {
  count = 14, speed = [60, 240], lift = [-60, 20],
} = {}) {
  return Array.from({ length: count }, () => ({
    vx: (random() < 0.5 ? -1 : 1) * (speed[0] + random() * (speed[1] - speed[0])),
    vy: lift[0] + random() * (lift[1] - lift[0]),
    size: 1.5 + random() * 2,
    tint: random(),
  }));
}

/**
 * One burst at local time tb (ms since its own delay), in a row `height` px
 * tall. Null before it starts and after it ends. Particles start at the
 * row's vertical centre and never leave the row: gravity pulls them to the
 * border and they rest there, and the lift is too small to reach the top.
 *
 *   flash      0..1, the initial white-out
 *   ring       the shockwave: radius, alpha, width
 *   particles  [{ dx, y, alpha, size, tint }], dx relative to the burst's x
 */
export function burstAt(tb, parts, height, { life = BURST_LIFE, gravity = GRAVITY } = {}) {
  if (!(tb >= 0) || tb >= life) return null;
  const s = tb / 1000;
  const progress = tb / life;
  const eased = 1 - (1 - progress) ** 3;
  const floor = Math.max(0, height - 1.5);
  return {
    flash: Math.max(0, 1 - tb / 120),
    ring: { radius: 6 + height * 2.5 * eased, alpha: 1 - progress, width: 0.5 + 3 * (1 - progress) },
    particles: parts.map(p => {
      const y = height / 2 + p.vy * s + 0.5 * gravity * s * s;
      return {
        dx: p.vx * s,
        y: Math.min(floor, Math.max(0, y)),
        alpha: 1 - progress ** 2,
        size: p.size * (1 - progress * 0.5),
        tint: p.tint,
      };
    }),
  };
}
