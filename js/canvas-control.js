/**
 * CanvasControl — the shared machinery for form controls that paint themselves
 * into a <canvas> while a real control underneath does everything else.
 *
 * The rule is the same one CanvasBlock keeps: the browser owns the semantics,
 * we only paint. Here that means a real <input> or <button> lives in the shadow
 * root, in normal flow, at opacity 0. It is focusable, it is in the
 * accessibility tree, it receives every click, key, paste, IME composition and
 * autofill, and its box is the box the host takes up. The canvas sits on top
 * with pointer-events: none and draws whatever the control's state is.
 *
 * The host is form-associated, so a plain <form> sees it: FormData carries its
 * value, `required` blocks submission with the browser's own bubble, and
 * form.reset() puts it back. A control inside a shadow root is not a control
 * of the outer form, which is why the subclasses route submission through the
 * host's ElementInternals rather than relying on the inner element.
 *
 * Set a `debug` attribute on any control to see both layers at once: the real
 * control comes up at half opacity with its own caret, so a painted glyph that
 * drifts from its native twin is visible as a double image.
 */

/** The font shorthand for a computed style, as CanvasBlock builds it. */
export const fontOf = cs => (
  `${cs.fontStyle} ${cs.fontVariant === 'normal' ? '' : cs.fontVariant} ` +
  `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
).replace(/\s+/g, ' ').trim();

/** A CSS length in px as a number, or 0. */
export const px = value => parseFloat(value) || 0;

const BASE_CSS = `
  :host { display: inline-block; position: relative; vertical-align: baseline; }
  :host([hidden]) { display: none; }
  canvas {
    position: absolute; inset: 0; width: 100%; height: 100%;
    display: block; pointer-events: none;
  }
  /* The real control: in flow, sized by the UA and the inherited font, invisible. */
  input, button {
    font: inherit; color: inherit; margin: 0; box-sizing: border-box;
    opacity: 0; caret-color: transparent;
  }
  /* debug: the native layer shows through in red, so it can be told from the paint. */
  :host([debug]) input, :host([debug]) button {
    opacity: 1; color: #d00; caret-color: #d00; outline: 1px dashed #d00; outline-offset: -1px;
  }
  :host([debug]) canvas { opacity: 0.5; }
`;

export class CanvasControl extends HTMLElement {
  static formAssociated = true;

  /** Attributes copied verbatim onto the real control. Subclasses extend. */
  static forwarded = ['aria-label', 'title'];

  static get observedAttributes() {
    return this.forwarded;
  }

  #internals;
  #control;
  #canvas;
  #ctx;
  #style;
  #observer;
  #dprQuery;
  #frame = 0;
  #timer = 0;
  #width = 0;
  #height = 0;

  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open', delegatesFocus: true });
    this.#internals = this.attachInternals();

    this.#style = document.createElement('style');
    this.#style.textContent = BASE_CSS + this.controlCss;

    this.#control = this.buildControl();
    this.#canvas = document.createElement('canvas');
    root.append(this.#style, this.#control, this.#canvas);
    this.#ctx = this.#canvas.getContext('2d');
  }

  /** Create the real control. Subclasses must override. */
  buildControl() {
    throw new Error('CanvasControl subclasses must implement buildControl()');
  }

  /** Extra shadow CSS for the real control. Subclasses may override. */
  get controlCss() {
    return '';
  }

  /** Draw one frame. Subclasses override. `info` is what repaint() gathered. */
  paint(ctx, info) {} // eslint-disable-line no-unused-vars

  get internals() { return this.#internals; }
  get control() { return this.#control; }
  get canvas() { return this.#canvas; }
  get ctx() { return this.#ctx; }
  get form() { return this.#internals.form; }
  get labels() { return this.#internals.labels; }
  get validity() { return this.#internals.validity; }
  get validationMessage() { return this.#internals.validationMessage; }
  checkValidity() { return this.#internals.checkValidity(); }
  reportValidity() { return this.#internals.reportValidity(); }

  /** Whether the real control has focus. */
  get focused() {
    return this.shadowRoot.activeElement === this.#control;
  }

  /** Whether the browser would draw a focus ring on the real control. */
  get focusVisible() {
    try { return this.#control.matches(':focus-visible'); } catch { return this.focused; }
  }

  /** A custom property off the host, or the fallback. */
  cssVar(name, fallback) {
    return getComputedStyle(this).getPropertyValue(name).trim() || fallback;
  }

  connectedCallback() {
    for (const name of this.constructor.forwarded) this.#forward(name);

    // Painting never changes the box, so the observer cannot drive itself.
    this.#observer ??= new ResizeObserver(() => this.render());
    this.#observer.observe(this);

    this.#watchPixelRatio();
    document.fonts?.ready.then(() => this.schedule());
    document.fonts?.addEventListener('loadingdone', this.#onFonts);

    // Synchronous, for the same reason CanvasBlock paints synchronously: rAF
    // never fires in a background tab.
    this.render();
  }

  disconnectedCallback() {
    this.#observer?.disconnect();
    this.#dprQuery?.removeEventListener('change', this.#onDpr);
    document.fonts?.removeEventListener('loadingdone', this.#onFonts);
    cancelAnimationFrame(this.#frame);
    clearTimeout(this.#timer);
    this.#frame = this.#timer = 0;
  }

  attributeChangedCallback(name, before, after) {
    if (before === after) return;
    if (this.constructor.forwarded.includes(name)) this.#forward(name);
    this.schedule();
  }

  #forward(name) {
    const value = this.getAttribute(name);
    if (value === null) this.#control.removeAttribute(name);
    else this.#control.setAttribute(name, value);
  }

  /** Disabled by the host's own attribute or by an ancestor <fieldset>. */
  formDisabledCallback(disabled) {
    this.#control.disabled = disabled;
    this.repaint();
  }

  #onFonts = () => this.schedule();
  #onDpr = () => { this.#watchPixelRatio(); this.schedule(); };

  #watchPixelRatio() {
    this.#dprQuery?.removeEventListener('change', this.#onDpr);
    const dpr = window.devicePixelRatio || 1;
    this.#dprQuery = matchMedia(`(resolution: ${dpr}dppx)`);
    this.#dprQuery.addEventListener('change', this.#onDpr);
  }

  /** Coalesce bursts of invalidation into a single re-render. */
  schedule() {
    if (this.#frame || !this.isConnected) return;
    this.#frame = requestAnimationFrame(this.#flush);
    this.#timer = setTimeout(this.#flush, 100);
  }

  #flush = () => {
    cancelAnimationFrame(this.#frame);
    clearTimeout(this.#timer);
    this.#frame = this.#timer = 0;
    this.render();
  };

  /** Re-read the box, resize the bitmap, and repaint. */
  render() {
    if (!this.isConnected) return;
    const rect = this.getBoundingClientRect();
    this.#width = rect.width;
    this.#height = rect.height;
    const dpr = window.devicePixelRatio || 1;
    this.#canvas.width = Math.round(rect.width * dpr);
    this.#canvas.height = Math.round(rect.height * dpr);
    this.repaint();
  }

  /** Redraw at the current size. Cheap: no layout reads beyond computed style. */
  repaint() {
    if (!this.isConnected || !this.#width || !this.#height) return;
    const ctx = this.#ctx;
    const dpr = window.devicePixelRatio || 1;
    const width = this.#width;
    const height = this.#height;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const cs = getComputedStyle(this.#control);
    ctx.font = fontOf(cs);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    try { ctx.letterSpacing = cs.letterSpacing; } catch { /* older engines */ }

    const snap = value => Math.round(value * dpr) / dpr;
    this.paint(ctx, {
      width, height, dpr, snap, cs,
      ink: getComputedStyle(this).color,
      disabled: this.#control.disabled,
    });
  }

  /**
   * Ascent and descent of the current ctx.font, so a subclass can centre a
   * line box the way the UA does and put the baseline where the text sits.
   */
  lineMetrics(ctx) {
    const m = ctx.measureText('Hg');
    const size = px(ctx.font.match(/(\d+(?:\.\d+)?)px/)?.[1]) || 16;
    const ascent = m.fontBoundingBoxAscent ?? m.actualBoundingBoxAscent ?? size * 0.8;
    const descent = m.fontBoundingBoxDescent ?? m.actualBoundingBoxDescent ?? size * 0.2;
    return { ascent, descent, height: ascent + descent };
  }

  /** A rounded rectangle path, with a square fallback for older engines. */
  roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, r);
    else ctx.rect(x, y, w, h);
    ctx.closePath();
  }

  /**
   * The box every control shares: a fill, a one-pixel border, and a focus
   * ring outside it when the browser would show one.
   */
  paintBox(ctx, { x, y, w, h, radius, fill, border, ring, snap }) {
    if (fill) {
      this.roundRect(ctx, x, y, w, h, radius);
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (border) {
      const inset = 0.5;
      this.roundRect(ctx, snap(x) + inset, snap(y) + inset, w - 1, h - 1, radius);
      ctx.strokeStyle = border;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    if (ring) {
      this.roundRect(ctx, x + 1, y + 1, w - 2, h - 2, radius);
      ctx.strokeStyle = ring;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
}
