/**
 * CanvasSurface — the bitmap housekeeping every painted element in this book
 * needs and none of them wants to own: device-pixel-ratio watching, sizing the
 * backing store to the CSS box, and coalescing a burst of invalidation into one
 * repaint with a backstop for hidden tabs, where rAF never fires.
 *
 * CanvasBlock and CanvasControl each carry a private copy of this. TODOS.md
 * said to extract it when a third consumer appeared; the Clippy elements are
 * that consumer. The two bases have not been moved onto it yet — that is a
 * separate change, verified by compare.html, and is listed in TODOS.md.
 *
 * Composed, not inherited: an element holds one and calls fit() before each
 * paint, so the base class of the element is still its own business.
 */

/** The font shorthand for a computed style. */
export const fontOf = cs => (
  `${cs.fontStyle} ${cs.fontVariant === 'normal' ? '' : cs.fontVariant} ` +
  `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
).replace(/\s+/g, ' ').trim();

/** A CSS length in px as a number, or 0. */
export const px = value => parseFloat(value) || 0;

export class CanvasSurface {
  #canvas;
  #ctx;
  #repaint;
  #dprQuery = null;
  #frame = 0;
  #timer = 0;
  #width = 0;
  #height = 0;

  /** @param repaint called after a coalesced invalidation, and when the DPR changes. */
  constructor(canvas, repaint) {
    this.#canvas = canvas;
    this.#ctx = canvas.getContext('2d');
    this.#repaint = repaint;
  }

  get canvas() { return this.#canvas; }
  get ctx() { return this.#ctx; }
  get width() { return this.#width; }
  get height() { return this.#height; }
  get dpr() { return window.devicePixelRatio || 1; }

  /** Round to a device pixel, so a one-pixel rule stays one pixel. */
  snap(value) {
    const dpr = this.dpr;
    return Math.round(value * dpr) / dpr;
  }

  /** Start watching the pixel ratio. Call from connectedCallback. */
  attach() {
    this.#watchPixelRatio();
  }

  /** Stop watching and drop any pending repaint. Call from disconnectedCallback. */
  detach() {
    this.#dprQuery?.removeEventListener('change', this.#onDpr);
    this.#dprQuery = null;
    cancelAnimationFrame(this.#frame);
    clearTimeout(this.#timer);
    this.#frame = this.#timer = 0;
  }

  #onDpr = () => { this.#watchPixelRatio(); this.schedule(); };

  #watchPixelRatio() {
    this.#dprQuery?.removeEventListener('change', this.#onDpr);
    this.#dprQuery = matchMedia(`(resolution: ${this.dpr}dppx)`);
    this.#dprQuery.addEventListener('change', this.#onDpr);
  }

  /** Coalesce bursts of invalidation into a single repaint. */
  schedule() {
    if (this.#frame) return;
    this.#frame = requestAnimationFrame(this.#flush);
    this.#timer = setTimeout(this.#flush, 100);
  }

  #flush = () => {
    cancelAnimationFrame(this.#frame);
    clearTimeout(this.#timer);
    this.#frame = this.#timer = 0;
    this.#repaint();
  };

  /**
   * Size the backing store to a CSS box, set the DPR transform, and clear.
   * Returns the context, ready to draw in CSS pixels. Resizing a canvas
   * resets its state, which is why this also re-applies the transform.
   */
  fit(width, height) {
    const dpr = this.dpr;
    const canvas = this.#canvas;
    const w = Math.max(0, Math.round(width * dpr));
    const h = Math.max(0, Math.round(height * dpr));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    this.#width = width;
    this.#height = height;
    const ctx = this.#ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    return ctx;
  }
}
