import { CanvasControl, px } from './canvas-control.js';

/**
 * <canvas-input name="text" placeholder="…" required></canvas-input>
 *
 * A single-line text input painted into a canvas. A real <input type="text">
 * sits underneath at opacity 0 and does all the work: focus, typing, IME,
 * paste, autofill, selection, validation, the accessibility tree. This element
 * paints what that input's state is: the value or placeholder, the selection,
 * a blinking caret, and a focus ring.
 *
 * The one thing the browser will not tell us is where its own caret is drawn,
 * so the painted caret is placed by measuring the text before the selection
 * point. That is exact for left-to-right text and an approximation for
 * bidirectional or complex scripts.
 */
class CanvasInput extends CanvasControl {
  static forwarded = [
    ...CanvasControl.forwarded,
    'placeholder', 'autocomplete', 'inputmode', 'maxlength', 'minlength',
    'pattern', 'readonly', 'spellcheck', 'enterkeyhint', 'required',
  ];

  static get observedAttributes() {
    return [...this.forwarded, 'value'];
  }

  #blink = 0;
  #caretOn = true;
  #composing = null;
  #scroll = 0;
  #touched = false;

  buildControl() {
    const input = document.createElement('input');
    input.type = 'text';
    return input;
  }

  get controlCss() {
    return `
      input {
        display: block; width: 100%;
        padding: var(--canvas-input-padding, 0.35em 0.6em);
        border: 1px solid transparent; background: transparent; outline: none;
      }
    `;
  }

  constructor() {
    super();
    const input = this.control;

    // `input` is composed and reaches the page through the host on its own.
    // `change` is not, so it is re-dispatched from the host.
    input.addEventListener('input', () => { this.#sync(); this.#wake(); });
    input.addEventListener('change', event => {
      event.stopPropagation();
      this.#touched = true;   // like :user-invalid: a value the user changed
      this.#sync();
      this.dispatchEvent(new Event('change', { bubbles: true }));
    });

    input.addEventListener('focus', () => {
      document.addEventListener('selectionchange', this.#onSelection);
      this.#startBlink();
      this.repaint();
    });
    input.addEventListener('blur', () => {
      document.removeEventListener('selectionchange', this.#onSelection);
      this.#stopBlink();
      this.repaint();
    });

    for (const type of ['select', 'keyup', 'mouseup', 'scroll']) {
      input.addEventListener(type, () => this.repaint());
    }

    // Implicit submission: an input in a shadow root is not a control of the
    // outer form, so Enter would do nothing. Route it through the host.
    input.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      this.#touched = true;
      this.form?.requestSubmit();
    });

    input.addEventListener('compositionstart', () => {
      this.#composing = { start: input.selectionStart ?? 0, end: input.selectionStart ?? 0 };
    });
    input.addEventListener('compositionupdate', event => {
      if (!this.#composing) return;
      this.#composing.end = this.#composing.start + (event.data?.length ?? 0);
      this.repaint();
    });
    input.addEventListener('compositionend', () => { this.#composing = null; this.repaint(); });

    // Fired at the host when a submit attempt fails validation.
    this.addEventListener('invalid', () => { this.#touched = true; this.repaint(); });
  }

  connectedCallback() {
    super.connectedCallback();
    if (!this.control.value) this.control.value = this.defaultValue;
    this.#nameForAT();
    this.#sync();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    document.removeEventListener('selectionchange', this.#onSelection);
    this.#stopBlink();
  }

  attributeChangedCallback(name, before, after) {
    if (name === 'value' && before !== after && !this.#touched) {
      this.control.value = after ?? '';
      this.#sync();
    }
    if (name === 'required' && before !== after) this.#sync();
    if (name === 'aria-label' && this.isConnected) this.#nameForAT();
    super.attributeChangedCallback(name, before, after);
  }

  get value() { return this.control.value; }
  set value(next) {
    this.control.value = next ?? '';
    this.#sync();
    this.repaint();
  }

  get defaultValue() { return this.getAttribute('value') ?? ''; }
  get selectionStart() { return this.control.selectionStart; }
  get selectionEnd() { return this.control.selectionEnd; }
  setSelectionRange(...args) { this.control.setSelectionRange(...args); this.repaint(); }
  select() { this.control.select(); this.repaint(); }

  formResetCallback() {
    this.control.value = this.defaultValue;
    this.#touched = false;
    this.#scroll = 0;
    this.#sync();
    this.repaint();
  }

  formStateRestoreCallback(state) {
    if (typeof state === 'string') this.value = state;
  }

  /** Push the value into the form and keep validity current. */
  #sync() {
    const input = this.control;
    this.internals.setFormValue(input.value);
    if (input.required && !input.value) {
      this.internals.setValidity(
        { valueMissing: true },
        input.validationMessage || 'Please fill in this field.',
        input,
      );
    } else if (!input.validity.valid) {
      // pattern, minlength, maxlength: the inner input already knows.
      const flags = {};
      for (const key in ValidityState.prototype) {
        if (key !== 'valid' && input.validity[key]) flags[key] = true;
      }
      this.internals.setValidity(flags, input.validationMessage, input);
    } else {
      this.internals.setValidity({});
    }
  }

  /**
   * IDREFs do not cross the shadow boundary, so a <label for> on the host
   * focuses the input but does not name it. Copy the name across.
   */
  #nameForAT() {
    if (this.hasAttribute('aria-label')) return;
    const label = this.labels?.[0]?.textContent.trim();
    if (label) this.control.setAttribute('aria-label', label);
  }

  #onSelection = () => { if (this.focused) this.#wake(); };

  #wake() {
    this.#caretOn = true;
    this.repaint();
    if (this.#blink) this.#startBlink();
  }

  #startBlink() {
    this.#stopBlink();
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    this.#blink = setInterval(() => {
      this.#caretOn = !this.#caretOn;
      this.repaint();
    }, 530);
  }

  #stopBlink() {
    clearInterval(this.#blink);
    this.#blink = 0;
    this.#caretOn = true;
  }

  paint(ctx, { width, height, snap, cs, ink, disabled }) {
    const input = this.control;
    const padL = px(cs.borderLeftWidth) + px(cs.paddingLeft);
    const padR = px(cs.borderRightWidth) + px(cs.paddingRight);
    const padT = px(cs.borderTopWidth) + px(cs.paddingTop);
    const padB = px(cs.borderBottomWidth) + px(cs.paddingBottom);
    const innerW = Math.max(0, width - padL - padR);
    const innerH = Math.max(0, height - padT - padB);
    const focused = this.focused;
    const invalid = this.#touched && !this.internals.validity.valid;

    const radius = px(this.cssVar('--canvas-control-radius', '4px'));
    this.paintBox(ctx, {
      x: 0, y: 0, w: width, h: height, radius, snap,
      fill: this.cssVar('--canvas-control-bg', '#fff'),
      border: invalid
        ? this.cssVar('--canvas-invalid', '#c62828')
        : this.cssVar('--canvas-control-border', '#767676'),
      ring: !this.focusVisible ? null
        : invalid ? this.cssVar('--canvas-invalid', '#c62828')
        : this.cssVar('--canvas-focus', '#2f6feb'),
    });

    if (disabled) ctx.globalAlpha = 0.5;

    const { ascent, height: lineH } = this.lineMetrics(ctx);
    const lineTop = padT + (innerH - lineH) / 2;
    const baseline = lineTop + ascent;

    ctx.save();
    ctx.beginPath();
    ctx.rect(padL, padT, innerW, innerH);
    ctx.clip();

    const text = input.value;
    const start = input.selectionStart ?? text.length;
    const end = input.selectionEnd ?? text.length;
    const focusEnd = input.selectionDirection === 'backward' ? start : end;
    const widthTo = index => ctx.measureText(text.slice(0, index)).width;
    const textWidth = widthTo(text.length);
    const caretX = widthTo(focusEnd);

    // Prefer the engine's own scroll so the invisible native caret and the
    // IME window stay under the painted text. Fall back to our own offset for
    // engines that report 0 while the text overflows.
    let scroll = input.scrollLeft || this.#scroll;
    if (textWidth <= innerW) scroll = 0;
    else if (caretX - scroll > innerW - 1) scroll = caretX - innerW + 1;
    else if (caretX - scroll < 0) scroll = caretX;
    this.#scroll = scroll;
    const x0 = padL - scroll;

    if (!text) {
      ctx.fillStyle = this.cssVar('--canvas-placeholder', '#757575');
      ctx.fillText(input.placeholder || '', x0, baseline);
    } else {
      if (focused && start !== end) {
        const xs = widthTo(start);
        const xe = widthTo(end);
        ctx.fillStyle = this.cssVar('--canvas-selection', '#b4d5fe');
        ctx.fillRect(x0 + xs, lineTop, xe - xs, lineH);
      }
      ctx.fillStyle = ink;
      ctx.fillText(text, x0, baseline);
    }

    if (this.#composing && this.#composing.end > this.#composing.start) {
      const xs = widthTo(this.#composing.start);
      const xe = widthTo(this.#composing.end);
      ctx.save();
      ctx.setLineDash([2, 2]);
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x0 + xs, snap(baseline + 2) + 0.5);
      ctx.lineTo(x0 + xe, snap(baseline + 2) + 0.5);
      ctx.stroke();
      ctx.restore();
    }

    if (focused && this.#caretOn && !input.readOnly && !disabled) {
      ctx.fillStyle = this.cssVar('--canvas-caret', ink);
      ctx.fillRect(snap(x0 + caretX), snap(lineTop), 1, lineH);
    }

    ctx.restore();
    ctx.globalAlpha = 1;
  }
}

customElements.define('canvas-input', CanvasInput);

export { CanvasInput, CanvasControl };
