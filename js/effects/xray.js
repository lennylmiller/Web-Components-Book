/**
 * xray — draw the layout, not just the text.
 *
 * Registers a `xray` effect on CanvasBlock that paints the words normally and
 * then draws what the layout engine decided on top of them: the block box, one
 * band per line box, the baseline each line sits on, and a rectangle around
 * every word. The point is to make an invisible algorithm's output visible, so
 * a reader can see that a line box is taller than its glyphs and that the
 * baseline is not the bottom of the box.
 *
 * It reads only `lines` and `box`, so it draws a Chrome-probed layout and a
 * layout that arrived as JSON exactly the same way. That is the test: an
 * overlay that cannot tell where its numbers came from.
 *
 * Import this before the element modules. A missing effect name falls through
 * to plain text at canvas-block.js:542 without an error, so an import that
 * lands late produces a page with no overlay and nothing in the console.
 */

import { CanvasBlock } from '../canvas-block.js';

if (!CanvasBlock) {
  throw new Error('xray: CanvasBlock is not available. Import js/canvas-block.js first.');
}

const PALETTE = {
  block: 'rgba(20, 120, 220, 0.85)',
  line: 'rgba(20, 120, 220, 0.09)',
  baseline: 'rgba(220, 40, 90, 0.85)',
  word: 'rgba(20, 120, 220, 0.35)',
};

CanvasBlock.effects.xray = (ctx, { lines, width, box, drawText, cssVar }) => {
  drawText();
  if (!lines.length) return;

  const dpr = window.devicePixelRatio || 1;
  // Snap to device pixels so a one-pixel rule stays one pixel and does not
  // smear across two, which would read as a two-pixel baseline.
  const snap = value => Math.round(value * dpr) / dpr;
  const hair = 1 / dpr;

  ctx.save();

  for (const line of lines) {
    ctx.fillStyle = cssVar('--xray-line', PALETTE.line);
    ctx.fillRect(0, snap(line.top), width, line.height);

    ctx.fillStyle = cssVar('--xray-word', PALETTE.word);
    for (const word of line.words) {
      ctx.fillRect(snap(word.x), snap(word.top), hair, word.height);
      ctx.fillRect(snap(word.x + word.width) - hair, snap(word.top), hair, word.height);
    }

    ctx.fillStyle = cssVar('--xray-baseline', PALETTE.baseline);
    ctx.fillRect(0, snap(line.baseline), width, hair);
  }

  ctx.fillStyle = cssVar('--xray-block', PALETTE.block);
  ctx.fillRect(0, 0, width, hair);
  ctx.fillRect(0, snap(box.height) - hair, width, hair);

  ctx.restore();
};

export { CanvasBlock };
