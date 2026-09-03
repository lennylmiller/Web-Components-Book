/**
 * The paperclip: one wire path, two eyes, two brows. No volume, nothing to
 * occlude, so a pose is a handful of numbers and painting one is a page of
 * canvas calls. This is the canvas-block.js analogue: it paints and knows
 * nothing about where it is on the page.
 *
 * Poses are interpolated, not sprite-sheeted. Every animation begins and ends
 * at REST so they compose. Only REST exists in the first slice.
 *
 *   lean   radians, about the feet; negative leans toward the page (left)
 *   brow   -1 (frown) .. 0 .. 1 (raised)
 *   blink  0 (open) .. 1 (shut)
 *   squash 0 .. 1, shorter and wider, for landings
 */

export const REST = Object.freeze({ lean: 0, brow: 0, blink: 0, squash: 0 });

/** Linear blend of two poses. */
export const mix = (a, b, t) => ({
  lean: a.lean + (b.lean - a.lean) * t,
  brow: a.brow + (b.brow - a.brow) * t,
  blink: a.blink + (b.blink - a.blink) * t,
  squash: a.squash + (b.squash - a.squash) * t,
});

/** The wire, in a 1 x 2.2 box with the origin at the top-left. */
function wire(ctx) {
  ctx.beginPath();
  ctx.moveTo(0.34, 1.45);
  ctx.lineTo(0.34, 0.52);
  ctx.arc(0.50, 0.52, 0.16, Math.PI, 0);          // inner top loop
  ctx.lineTo(0.66, 1.60);
  ctx.arc(0.38, 1.60, 0.28, 0, Math.PI);          // bottom loop, out to the left edge
  ctx.lineTo(0.10, 0.42);
  ctx.arc(0.50, 0.42, 0.40, Math.PI, 0);          // outer top loop
  ctx.lineTo(0.90, 1.55);
}

/**
 * Paint one paperclip. `x`, `y` are where his feet are, `height` is his
 * standing height in CSS px. Colours come from the caller so a page can theme
 * him with custom properties the way every other element here is themed.
 */
export function paintClippy(ctx, {
  x, y, height, pose = REST,
  wire: wireColor = '#7f8a94', shine = 'rgba(255,255,255,0.55)',
  eye = '#fff', pupil = '#1a1a1a', browColor = '#333',
}) {
  const unit = height / 2.2;
  const squashY = 1 - pose.squash * 0.18;
  const squashX = 1 + pose.squash * 0.18;

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(pose.lean);
  ctx.scale(unit * squashX, unit * squashY);
  ctx.translate(-0.5, -2.2);

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  wire(ctx);
  ctx.lineWidth = 0.09;
  ctx.strokeStyle = wireColor;
  ctx.stroke();

  // A thin highlight down the same path reads as a rounded wire.
  ctx.save();
  ctx.translate(-0.015, -0.015);
  wire(ctx);
  ctx.lineWidth = 0.025;
  ctx.strokeStyle = shine;
  ctx.stroke();
  ctx.restore();

  // Eyes, inside the outer top loop, under the inner one.
  const open = 1 - pose.blink;
  for (const ex of [0.36, 0.64]) {
    const ey = 0.86;
    ctx.beginPath();
    ctx.ellipse(ex, ey, 0.11, Math.max(0.012, 0.13 * open), 0, 0, Math.PI * 2);
    ctx.fillStyle = eye;
    ctx.fill();
    ctx.lineWidth = 0.02;
    ctx.strokeStyle = pupil;
    ctx.stroke();
    if (open > 0.15) {
      ctx.beginPath();
      ctx.ellipse(ex + 0.015, ey + 0.01, 0.045, 0.055 * open, 0, 0, Math.PI * 2);
      ctx.fillStyle = pupil;
      ctx.fill();
    }
  }

  // Brows carry most of the expression: raised lifts them, a frown tilts them in.
  const lift = -pose.brow * 0.06;
  const tilt = Math.max(0, -pose.brow) * 0.05;
  ctx.lineWidth = 0.035;
  ctx.strokeStyle = browColor;
  for (const [ex, dir] of [[0.36, 1], [0.64, -1]]) {
    ctx.beginPath();
    ctx.moveTo(ex - 0.09, 0.70 + lift + tilt * (dir > 0 ? -1 : 1));
    ctx.lineTo(ex + 0.09, 0.70 + lift + tilt * (dir > 0 ? 1 : -1));
    ctx.stroke();
  }

  ctx.restore();
}
