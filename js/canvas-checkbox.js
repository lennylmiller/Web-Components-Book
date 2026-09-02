import { CanvasControl, px } from './canvas-control.js';

/**
 * <canvas-checkbox name="done" checked></canvas-checkbox>
 *
 * A checkbox painted into a canvas. A real <input type="checkbox"> underneath
 * owns the checked state, Space, click, focus and the accessibility tree; the
 * canvas paints a box and a tick.
 *
 * Like the native one it contributes nothing to FormData while unchecked and
 * its `value` (default "on") while checked.
 */
class CanvasCheckbox extends CanvasControl {
  static forwarded = [...CanvasControl.forwarded, 'required'];

  static get observedAttributes() {
    return [...this.forwarded, 'checked', 'value'];
  }

  buildControl() {
    const input = document.createElement('input');
    input.type = 'checkbox';
    return input;
  }

  get controlCss() {
    return `
      :host { vertical-align: middle; line-height: 0; }
      input {
        display: block; appearance: none; -webkit-appearance: none;
        width: var(--canvas-checkbox-size, 1.1em);
        height: var(--canvas-checkbox-size, 1.1em);
        padding: 0; border: 0; background: transparent; outline: none;
        cursor: pointer;
      }
      input:disabled { cursor: default; }
    `;
  }

  constructor() {
    super();
    const input = this.control;

    // `input` is composed and passes through; `change` is not.
    input.addEventListener('change', event => {
      event.stopPropagation();
      this.#sync();
      this.repaint();
      this.dispatchEvent(new Event('change', { bubbles: true }));
    });

    // A click aimed at the host (a <label for>) toggles the real checkbox.
    // The real checkbox's own click has a different composedPath()[0].
    this.addEventListener('click', event => {
      if (event.composedPath()[0] === this) input.click();
    });

    for (const type of ['pointerenter', 'pointerleave', 'pointerdown', 'pointerup',
                        'pointercancel', 'focusin', 'focusout', 'keydown', 'keyup']) {
      this.addEventListener(type, () => this.repaint());
    }
  }

  connectedCallback() {
    super.connectedCallback();
    this.control.checked = this.hasAttribute('checked');
    this.#sync();
  }

  attributeChangedCallback(name, before, after) {
    if (name === 'checked' && before !== after) {
      this.control.checked = after !== null;
      this.#sync();
    }
    if ((name === 'value' || name === 'required') && before !== after) this.#sync();
    super.attributeChangedCallback(name, before, after);
  }

  get checked() { return this.control.checked; }
  set checked(next) {
    this.control.checked = Boolean(next);
    this.#sync();
    this.repaint();
  }

  get defaultChecked() { return this.hasAttribute('checked'); }
  get value() { return this.getAttribute('value') ?? 'on'; }
  set value(next) { this.setAttribute('value', next); }

  formResetCallback() {
    this.control.checked = this.defaultChecked;
    this.#sync();
    this.repaint();
  }

  formStateRestoreCallback(state) {
    this.checked = state === this.value;
  }

  #sync() {
    const checked = this.control.checked;
    this.internals.setFormValue(checked ? this.value : null);
    if (this.control.required && !checked) {
      this.internals.setValidity(
        { valueMissing: true },
        this.control.validationMessage || 'Please tick this box if you want to proceed.',
        this.control,
      );
    } else {
      this.internals.setValidity({});
    }
  }

  paint(ctx, { width, height, snap, disabled }) {
    const size = Math.min(width, height);
    const x = (width - size) / 2;
    const y = (height - size) / 2;
    const checked = this.control.checked;
    const hover = !disabled && this.control.matches(':hover');
    const accent = this.cssVar('--canvas-accent', '#2f6feb');

    const radius = px(this.cssVar('--canvas-checkbox-radius', '3px'));
    this.paintBox(ctx, {
      x, y, w: size, h: size, radius, snap,
      fill: checked ? accent : hover
        ? this.cssVar('--canvas-control-bg-hover', '#f4f4f4')
        : this.cssVar('--canvas-control-bg', '#fff'),
      border: checked ? accent : this.cssVar('--canvas-control-border', '#767676'),
      ring: this.focusVisible ? this.cssVar('--canvas-focus', '#2f6feb') : null,
    });

    if (disabled) ctx.globalAlpha = 0.5;

    if (checked) {
      ctx.strokeStyle = this.cssVar('--canvas-tick', '#fff');
      ctx.lineWidth = Math.max(1.5, size * 0.14);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(x + size * 0.25, y + size * 0.55);
      ctx.lineTo(x + size * 0.43, y + size * 0.72);
      ctx.lineTo(x + size * 0.76, y + size * 0.32);
      ctx.stroke();
    }

    ctx.globalAlpha = 1;
  }
}

customElements.define('canvas-checkbox', CanvasCheckbox);

export { CanvasCheckbox, CanvasControl };
