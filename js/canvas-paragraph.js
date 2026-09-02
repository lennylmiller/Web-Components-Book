import { CanvasBlock } from './canvas-block.js';

/**
 * <canvas-paragraph>Body text…</canvas-paragraph>
 *
 * A drop-in replacement for a real <p>, painted into a canvas.
 *
 * A paragraph is a harder promise to keep than a heading: its height depends on
 * where the lines break, so any wrapping of our own would have to reproduce the
 * browser's line breaker exactly or the box would come out the wrong size. It
 * doesn't try. The hidden <p> wraps the text at the same width, and this element
 * paints each word where the browser put it — so the line breaks, the height,
 * and any alignment or indentation are the browser's own answers.
 */
class CanvasParagraph extends CanvasBlock {
  get probeTag() {
    return 'p';
  }

  applySemantics() {
    if (!this.hasAttribute('role')) this.setAttribute('role', 'paragraph');
  }
}

customElements.define('canvas-paragraph', CanvasParagraph);

export { CanvasParagraph, CanvasBlock };
