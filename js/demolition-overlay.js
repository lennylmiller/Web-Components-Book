/**
 * The countdown painted over one todo row, and the blast after it: numerals
 * 3, 2, 1 centred on the row, the row's own bottom border burning from the
 * Delete button back toward the checkbox as the fuse, then three bursts
 * across the row, each a flash, a shockwave ring and a handful of particles
 * under gravity, staggered so it reads as a chain rather than one blast.
 *
 * Ornament only. The numerals are painted, not written into the page; the
 * announcement that matters goes through #status in todo.html. The canvas is
 * aria-hidden and pointer-events: none, so the Delete button stays clickable
 * for exactly the window in which it needs to be: a second click cancels,
 * right up until the smoke clears.
 *
 * The schedule is timers and the painting is requestAnimationFrame, kept
 * apart on purpose. rAF never fires in a background tab, so a countdown driven
 * by frames would freeze at "2" until the user came back. Driven by timers it
 * finishes on time and simply does not draw, which is right: nobody was
 * watching.
 *
 * Not a CanvasBlock effect: the row is wider than the paragraph, and the
 * effects registry cannot paint a one-shot (TODOS.md, "A static overlay costs
 * a permanent 60fps loop"). A separate canvas composed on CanvasSurface
 * sidesteps both.
 */

import { CanvasSurface } from './canvas-surface.js';
import {
  BLAST, DURATION, STEPS, at, burstAt, burstOrigins, particles, stepTimes,
} from './demolition.js';

/** The page colour the burnt border is painted in, so it visibly disappears. */
const pageBackground = () => {
  for (let el = document.body; el; el = el.parentElement) {
    const color = getComputedStyle(el).backgroundColor;
    if (color && color !== 'transparent' && color !== 'rgba(0, 0, 0, 0)') return color;
  }
  return '#fff';
};

const TAU = Math.PI * 2;

/**
 * Run a countdown and blast over `li`. Returns a cancel function, safe to
 * call more than once and after completion.
 *
 *   from, to       x of the fuse's start and end, relative to the row's left
 *                  edge: Delete's left edge and the checkbox's right edge
 *   duration       ms of countdown, default DURATION
 *   blast          ms of explosion after zero, default BLAST
 *   reducedMotion  static numeral swaps, no fuse animation, and no blast:
 *                  the explosion is ornament and goes; the countdown is the
 *                  undo window and stays
 *   random         the random source for the bursts, default Math.random
 *   onStep(n)      fires as each numeral appears, n = 3, 2, 1
 *   onZero(bursts) fires at zero with [{ x, delay }], so the page can sound
 *                  the bangs at the same stagger as the painted bursts
 *   onDone()       fires once when the smoke clears, after the canvas is
 *                  gone, unless cancelled
 */
export function countdown(li, {
  from, to, duration = DURATION, blast = BLAST, reducedMotion = false,
  random = Math.random, onStep, onZero, onDone,
} = {}) {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  // The extra pixel at the bottom sits over the row's border-bottom: the fuse.
  canvas.style.cssText =
    'position:absolute; inset:0 0 -1px 0; pointer-events:none; display:block;';
  li.append(canvas);

  const cs = getComputedStyle(li);
  const family = cs.fontFamily;
  const ink = cs.getPropertyValue('--canvas-danger').trim() || '#c8321e';
  const background = pageBackground();

  // The bursts are drawn once, up front, from the row's width now. Three
  // origins that are inset and spaced, each with its own particles.
  const bursts = burstOrigins(li.getBoundingClientRect().width, random)
    .map(burst => ({ ...burst, parts: particles(random) }));
  const total = reducedMotion ? duration : duration + blast;

  const start = performance.now();
  const timers = [];
  let frame = 0;
  let finished = false;

  const surface = new CanvasSurface(canvas, () => paint());
  surface.attach();
  const observer = new ResizeObserver(() => surface.schedule());
  observer.observe(li);

  function paint() {
    if (finished) return { done: true, over: true };
    // Size from the row, not the canvas: an absolutely positioned replaced
    // element keeps its intrinsic 300x150 even with left and right set. The
    // row's border box is exactly the canvas box, including the border pixel.
    const box = li.getBoundingClientRect();
    const ctx = surface.fit(box.width, box.height);
    const t = performance.now() - start;
    const state = at(t, duration);
    const w = box.width;
    const h = box.height;

    // The fuse: the bottom device row of the canvas is the row's border.
    // Reduced motion burns it in whole steps rather than continuously.
    const burnt = reducedMotion ? Math.floor(state.fuse * STEPS) / STEPS : state.fuse;
    const y = h - 0.5 / surface.dpr;
    const head = from + (to - from) * burnt;
    ctx.lineWidth = 1 / surface.dpr;
    ctx.strokeStyle = background;
    ctx.beginPath();
    ctx.moveTo(surface.snap(from), y);
    ctx.lineTo(surface.snap(head), y);
    ctx.stroke();
    if (!state.done) {
      ctx.save();
      ctx.fillStyle = '#ff7a1a';
      ctx.shadowColor = '#ffb347';
      ctx.shadowBlur = 6;
      ctx.beginPath();
      ctx.arc(head, y, 2.5, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    // The numeral, centred over the row, shrinking and fading through its
    // second. Under reduced motion it just swaps.
    if (state.step > 0) {
      const scale = reducedMotion ? 1 : 1.5 - 0.5 * state.phase;
      const alpha = reducedMotion ? 1 : 1 - state.phase ** 2;
      const size = (h - 1) * 0.85 * scale;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `bold ${size}px ${family}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = ink;
      ctx.fillText(String(state.step), w / 2, (h - 1) / 2);
      ctx.restore();
    }

    if (state.done && !reducedMotion) paintBlast(ctx, t - duration, h);
    return { ...state, over: t >= total };
  }

  // Each burst: a white-out that dies in a frame or two, a ring that grows
  // and thins, and particles that fly sideways and settle on the border.
  // The velocities are biased horizontal because the row is thirty pixels
  // tall and seven hundred wide: a blast that smears along the row reads as
  // a blast, one that leaves it reads as clipping. The row clips the rest.
  function paintBlast(ctx, tb, h) {
    const cy = (h - 1) / 2;
    for (const burst of bursts) {
      const state = burstAt(tb - burst.delay, burst.parts, h);
      if (!state) continue;
      const { x } = burst;

      if (state.flash > 0) {
        const reach = h * 1.5;
        const glow = ctx.createRadialGradient(x, cy, 0, x, cy, reach);
        glow.addColorStop(0, `rgba(255, 244, 214, ${state.flash})`);
        glow.addColorStop(1, 'rgba(255, 244, 214, 0)');
        ctx.fillStyle = glow;
        ctx.fillRect(x - reach, 0, reach * 2, h);
      }

      ctx.strokeStyle = `rgba(255, 122, 26, ${state.ring.alpha})`;
      ctx.lineWidth = state.ring.width;
      ctx.beginPath();
      ctx.arc(x, cy, state.ring.radius, 0, TAU);
      ctx.stroke();

      for (const p of state.particles) {
        ctx.fillStyle = `hsla(${45 - 45 * p.tint}, 100%, ${62 - 22 * p.tint}%, ${p.alpha})`;
        ctx.beginPath();
        ctx.arc(x + p.dx, p.y, p.size, 0, TAU);
        ctx.fill();
      }
    }
  }

  function loop() {
    frame = 0;
    const state = paint();
    if (!finished && !state.over) frame = requestAnimationFrame(loop);
  }

  function cleanup() {
    if (finished) return;
    finished = true;
    for (const timer of timers) clearTimeout(timer);
    cancelAnimationFrame(frame);
    frame = 0;
    surface.detach();
    observer.disconnect();
    canvas.remove();
  }

  // Absolute times from the start, not a chain, so drift does not accumulate.
  stepTimes(duration, STEPS).forEach((time, i) => {
    timers.push(setTimeout(() => {
      if (finished) return;
      onStep?.(STEPS - i);
      if (reducedMotion) surface.schedule();
    }, time));
  });
  timers.push(setTimeout(() => {
    if (finished) return;
    onZero?.(bursts.map(({ x, delay }) => ({ x, delay })));
    if (reducedMotion) surface.schedule();
  }, duration));
  timers.push(setTimeout(() => {
    if (finished) return;
    cleanup();
    onDone?.();
  }, total));

  if (reducedMotion) paint();
  else loop();

  return cleanup;
}
