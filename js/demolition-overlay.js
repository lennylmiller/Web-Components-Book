/**
 * The countdown painted over one todo row: numerals 3, 2, 1 centred on the
 * row, and the row's own bottom border burning from the Delete button back
 * toward the checkbox as the fuse.
 *
 * Ornament only. The numerals are painted, not written into the page; the
 * announcement that matters goes through #status in todo.html. The canvas is
 * aria-hidden and pointer-events: none, so the Delete button stays clickable
 * for exactly the window in which it needs to be: a second click cancels.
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
import { DURATION, STEPS, at, stepTimes } from './demolition.js';

/** The page colour the burnt border is painted in, so it visibly disappears. */
const pageBackground = () => {
  for (let el = document.body; el; el = el.parentElement) {
    const color = getComputedStyle(el).backgroundColor;
    if (color && color !== 'transparent' && color !== 'rgba(0, 0, 0, 0)') return color;
  }
  return '#fff';
};

/**
 * Run a countdown over `li`. Returns a cancel function, safe to call more than
 * once and after completion.
 *
 *   from, to       x of the fuse's start and end, relative to the row's left
 *                  edge: Delete's left edge and the checkbox's right edge
 *   duration       ms, default DURATION
 *   reducedMotion  paint the numerals as static swaps with no fuse animation
 *   onStep(n)      fires as each numeral appears, n = 3, 2, 1
 *   onDone()       fires once at zero, after the canvas is gone, unless cancelled
 */
export function countdown(li, {
  from, to, duration = DURATION, reducedMotion = false, onStep, onDone,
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

  const start = performance.now();
  const timers = [];
  let frame = 0;
  let finished = false;

  const surface = new CanvasSurface(canvas, () => paint());
  surface.attach();
  const observer = new ResizeObserver(() => surface.schedule());
  observer.observe(li);

  function paint() {
    if (finished) return at(duration, duration);
    // Size from the row, not the canvas: an absolutely positioned replaced
    // element keeps its intrinsic 300x150 even with left and right set. The
    // row's border box is exactly the canvas box, including the border pixel.
    const box = li.getBoundingClientRect();
    const ctx = surface.fit(box.width, box.height);
    const state = at(performance.now() - start, duration);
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
      ctx.arc(head, y, 2.5, 0, Math.PI * 2);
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
    return state;
  }

  function loop() {
    frame = 0;
    const state = paint();
    if (!finished && !state.done) frame = requestAnimationFrame(loop);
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
    cleanup();
    onDone?.();
  }, duration));

  if (reducedMotion) paint();
  else loop();

  return cleanup;
}
