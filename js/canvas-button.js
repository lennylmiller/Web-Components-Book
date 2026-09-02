import { CanvasControl, px } from './canvas-control.js';

/**
 * <canvas-button type="submit">Add</canvas-button>
 *
 * A button painted into a canvas. The light DOM label is slotted into a real
 * <button> underneath, so the real button has its accessible name and its
 * natural size, and Enter, Space, click and focus all work as they always do.
 *
 * `type` is read off the host: `submit` (the default) asks the host's form to
 * submit, `reset` resets it, `button` does nothing beyond firing click. The
 * inner button cannot do this itself because a button in a shadow root is not
 * a control of the form outside it.
 */
class CanvasButton extends CanvasControl {
  static get observedAttributes() {
    return [...this.forwarded, 'type'];
  }

  #mutations;

  buildControl() {
    const button = document.createElement('button');
    button.type = 'button';
    button.append(document.createElement('slot'));
    return button;
  }

  get controlCss() {
    return `
      button {
        display: block; width: 100%;
        padding: var(--canvas-button-padding, 0.35em 1.2em);
        border: 1px solid transparent; background: transparent;
        cursor: pointer; white-space: nowrap; outline: none;
      }
      button:disabled { cursor: default; }
    `;
  }

  constructor() {
    super();
    const button = this.control;

    button.addEventListener('click', () => {
      const form = this.form;
      if (!form) return;
      const type = this.type;
      if (type === 'submit') form.requestSubmit();
      else if (type === 'reset') form.reset();
    });

    // A click aimed at the host itself (a <label for>, or element.click())
    // is handed to the real button. The real button's own click bubbles back
    // through here with a different composedPath()[0], so this cannot loop.
    this.addEventListener('click', event => {
      if (event.composedPath()[0] === this) button.click();
    });

    for (const type of ['pointerenter', 'pointerleave', 'pointerdown', 'pointerup',
                        'pointercancel', 'focusin', 'focusout', 'keydown', 'keyup']) {
      this.addEventListener(type, () => this.repaint());
    }
  }

  connectedCallback() {
    super.connectedCallback();
    this.#mutations ??= new MutationObserver(() => this.schedule());
    this.#mutations.observe(this, { childList: true, characterData: true, subtree: true });
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.#mutations?.disconnect();
  }

  get type() {
    const type = (this.getAttribute('type') || 'submit').toLowerCase();
    return ['submit', 'reset', 'button'].includes(type) ? type : 'submit';
  }

  get label() {
    return this.textContent.replace(/\s+/g, ' ').trim();
  }

  paint(ctx, { width, height, snap, cs, ink, disabled }) {
    const button = this.control;
    const hover = !disabled && button.matches(':hover');
    const active = !disabled && button.matches(':active');

    const radius = px(this.cssVar('--canvas-button-radius', '4px'));
    const fill = active
      ? this.cssVar('--canvas-button-bg-active', '#d0d0d0')
      : hover
        ? this.cssVar('--canvas-button-bg-hover', '#e6e6e6')
        : this.cssVar('--canvas-button-bg', '#efefef');

    this.paintBox(ctx, {
      x: 0, y: 0, w: width, h: height, radius, snap,
      fill,
      border: this.cssVar('--canvas-control-border', '#767676'),
      ring: this.focusVisible ? this.cssVar('--canvas-focus', '#2f6feb') : null,
    });

    if (disabled) ctx.globalAlpha = 0.5;

    const padT = px(cs.borderTopWidth) + px(cs.paddingTop);
    const padB = px(cs.borderBottomWidth) + px(cs.paddingBottom);
    const innerH = Math.max(0, height - padT - padB);
    const { ascent, height: lineH } = this.lineMetrics(ctx);
    const baseline = padT + (innerH - lineH) / 2 + ascent;

    ctx.textAlign = 'center';
    ctx.fillStyle = ink;
    ctx.fillText(this.label, width / 2, baseline + (active ? 0.5 : 0));
    ctx.textAlign = 'left';
    ctx.globalAlpha = 1;
  }
}

customElements.define('canvas-button', CanvasButton);

export { CanvasButton, CanvasControl };
