/**
 * <clippy-peel> — the top-right corner of the page folds back.
 *
 *   <clippy-peel>
 *     <clippy-agent slot="behind">…</clippy-agent>
 *     …the page…
 *   </clippy-peel>
 *
 * Two moving parts, one number. A clip-path on the content wrapper cuts the
 * corner off, and a canvas over the cut paints the folded flap. Both read the
 * fold size from `--clippy-peel` on this element, through clippy-geometry.js,
 * so they cannot drift apart. Whatever is in the `behind` slot sits at the
 * corner at z-index -1, under the content: the fold reveals it.
 *
 * The content is painted on its own sheet of paper (`--clippy-paper`, white by
 * default). It has to be: text has no background, and whatever is behind the
 * page would show between the letters with the corner flat.
 *
 * Every frame of the fold fires a `peel` event with { peel, size, progress },
 * so the thing behind the corner can move with it.
 *
 * There is a `front` slot too, a layer over the content and the flap that
 * covers the whole element and takes no input. That is where he walks once
 * he is out. showFloors() draws the surfaces he can stand on into it, for a
 * `debug` attribute on the agent, the way xray draws line boxes.
 *
 * The peel is part of the content column, not fixed to the viewport. It
 * scrolls with the page, and the clip and the flap share a coordinate space by
 * construction. Anchoring the flap to the viewport while clipping document
 * content desyncs them the moment the page scrolls.
 *
 * Every canvas here is pointer-events: none and aria-hidden: the flap is
 * ornament. Nothing in this element takes input.
 *
 * `--clippy-peel-size` is how far the fold goes when open (default 150px).
 */

import { CanvasSurface, px } from './canvas-surface.js';
import { PEEL_VAR, clipPathFromVar, peelGeometry } from './clippy-geometry.js';

const SHADOW = 24;     // room around the flap for its drop shadow
const OPEN_MS = 700;   // the corner gives slowly, then goes
const CLOSE_MS = 380;  // and drops back

// Opening starts slow, as if the sheet resists, then gives way: an ease-in-out.
// Closing is a fall, so it only accelerates.
const easeInOut = t => (t < 0.5 ? 4 * t ** 3 : 1 - ((-2 * t + 2) ** 3) / 2);
const easeIn = t => t ** 3;

class ClippyPeel extends HTMLElement {
  #content;
  #canvas;
  #surface;
  #front;
  #floors = null;
  #loop = 0;
  #settle = null;

  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = `
      :host {
        display: block; position: relative; isolation: isolate;
        ${PEEL_VAR}: 0px; --clippy-peel-size: 150px;
      }
      .behind { position: absolute; top: 0; right: 0; z-index: -1; }
      .content { clip-path: ${clipPathFromVar()}; background: var(--clippy-paper, #fff); }
      canvas.flap {
        position: absolute; top: 0; right: 0; display: block;
        pointer-events: none; z-index: 1;
      }
      .front { position: absolute; inset: 0; z-index: 2; pointer-events: none; }
      .front canvas { position: absolute; inset: 0; display: block; }
    `;
    const behind = document.createElement('div');
    behind.className = 'behind';
    const behindSlot = document.createElement('slot');
    behindSlot.name = 'behind';
    behind.append(behindSlot);

    this.#content = document.createElement('div');
    this.#content.className = 'content';
    this.#content.append(document.createElement('slot'));

    this.#canvas = document.createElement('canvas');
    this.#canvas.className = 'flap';
    this.#canvas.setAttribute('aria-hidden', 'true');
    this.#surface = new CanvasSurface(this.#canvas, () => this.#paint());

    this.#front = document.createElement('div');
    this.#front.className = 'front';
    const frontSlot = document.createElement('slot');
    frontSlot.name = 'front';
    this.#front.append(frontSlot);

    root.append(style, behind, this.#content, this.#canvas, this.#front);
  }

  /**
   * Draw the walkable surfaces, in this element's own coordinates, over the
   * page. Debug only: this is the one canvas here that is as big as the page,
   * and it exists only while something asks for it.
   */
  showFloors(surfaces) {
    if (!this.#floors) {
      const canvas = document.createElement('canvas');
      canvas.setAttribute('aria-hidden', 'true');
      this.#front.prepend(canvas);
      this.#floors = new CanvasSurface(canvas, () => {});
    }
    const { width, height } = this.getBoundingClientRect();
    const ctx = this.#floors.fit(width, height);
    const hair = 1 / this.#floors.dpr;
    const snap = value => this.#floors.snap(value);
    ctx.fillStyle = 'rgba(220, 40, 90, 0.85)';
    for (const s of surfaces) {
      ctx.fillRect(snap(s.left), snap(s.top), s.right - s.left, hair * 2);
      ctx.fillRect(snap(s.left), snap(s.top), hair, 6);
      ctx.fillRect(snap(s.right) - hair, snap(s.top), hair, 6);
    }
  }

  hideFloors() {
    if (!this.#floors) return;
    this.#floors.canvas.remove();
    this.#floors = null;
  }

  connectedCallback() {
    this.#surface.attach();
    this.#paint();
  }

  disconnectedCallback() {
    this.#surface.detach();
    this.#stopLoop();
  }

  /** The fold size when open, from `--clippy-peel-size`. */
  get size() {
    return px(getComputedStyle(this).getPropertyValue('--clippy-peel-size')) || 150;
  }

  /** How far the corner is folded right now, in px. */
  get peel() {
    return px(getComputedStyle(this).getPropertyValue(PEEL_VAR));
  }

  /** Whether the fold is at its open size. */
  get open() {
    return this.peel >= this.size - 0.5;
  }

  /** Fold the corner back. Resolves when the fold has settled. */
  openPeel() {
    return this.#animateTo(this.size, easeInOut, OPEN_MS);
  }

  /** Lay the corner flat again. */
  closePeel() {
    return this.#animateTo(0, easeIn, CLOSE_MS);
  }

  /** Set the fold directly, for a page that wants to drive it itself. */
  set peel(value) {
    this.#stopLoop();
    this.#set(value);
  }

  #set(value) {
    this.style.setProperty(PEEL_VAR, `${Math.max(0, value)}px`);
    this.#paint();
    const size = this.size;
    const peel = Math.min(size, this.peel);
    this.dispatchEvent(new CustomEvent('peel', {
      detail: { peel, size, progress: size ? peel / size : 0 },
    }));
  }

  #stopLoop() {
    cancelAnimationFrame(this.#loop);
    this.#loop = 0;
    this.#settle?.();
    this.#settle = null;
  }

  #animateTo(target, ease, duration) {
    this.#stopLoop();
    const from = this.peel;
    if (from === target || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.#set(target);
      return Promise.resolve();
    }
    return new Promise(resolve => {
      this.#settle = resolve;
      const started = performance.now();
      const tick = now => {
        const t = Math.min(1, (now - started) / duration);
        this.#set(from + (target - from) * ease(t));
        if (t < 1) { this.#loop = requestAnimationFrame(tick); return; }
        // The loop ends here. A settled fold is one static frame, not a
        // running animation, so nothing keeps ticking once it lands.
        this.#loop = 0;
        this.#settle = null;
        resolve();
      };
      this.#loop = requestAnimationFrame(tick);
    });
  }

  #paint() {
    if (!this.isConnected) return;
    const side = this.size + SHADOW;
    const ctx = this.#surface.fit(side, side);
    const { peel, fold, flap } = peelGeometry(this.peel, side);
    if (peel <= 0) return;

    const cs = getComputedStyle(this);
    const paper = cs.getPropertyValue('--clippy-paper').trim() || '#fff';
    const paperShade = cs.getPropertyValue('--clippy-paper-shade').trim() || '#e2e2e2';

    // The back of the sheet: blank paper, lit along the crease and falling off
    // toward the loose corner, with its shadow thrown down onto the page.
    const [[fx0, fy0], [fx1, fy1]] = fold;
    const [cx, cy] = flap[2];
    const shade = ctx.createLinearGradient((fx0 + fx1) / 2, (fy0 + fy1) / 2, cx, cy);
    shade.addColorStop(0, paper);
    shade.addColorStop(1, paperShade);

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.28)';
    ctx.shadowBlur = 12;
    ctx.shadowOffsetX = -4;
    ctx.shadowOffsetY = 6;
    ctx.beginPath();
    ctx.moveTo(flap[0][0], flap[0][1]);
    ctx.lineTo(flap[1][0], flap[1][1]);
    ctx.lineTo(flap[2][0], flap[2][1]);
    ctx.closePath();
    ctx.fillStyle = shade;
    ctx.fill();
    ctx.restore();

    // The crease itself.
    ctx.beginPath();
    ctx.moveTo(fx0, fy0);
    ctx.lineTo(fx1, fy1);
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.14)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

customElements.define('clippy-peel', ClippyPeel);

export { ClippyPeel };
