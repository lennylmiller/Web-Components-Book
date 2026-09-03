/**
 * <clippy-agent> — the assistant behind the corner.
 *
 *   <clippy-peel>
 *     <clippy-agent slot="behind" target="#list li" stand="0.78">
 *       <p>What the balloon says.</p>
 *     </clippy-agent>
 *     …
 *   </clippy-peel>
 *
 * Half of him is painted and half is not, and the split is the whole design.
 * The paperclip is ornament: a canvas, aria-hidden, pointer-events none. The
 * balloon is content: a real <dialog> holding the element's own light DOM,
 * with real text and a real button, so it is selectable, translatable,
 * findable and read by a screen reader.
 *
 * The dialog is shown as a popover, not with show(). A non-modal dialog.show()
 * does not enter the top layer; only showModal() and popovers do, and modal
 * would make the page inert. showPopover() puts the balloon above everything
 * without a z-index. A plain popover leaves focus alone, but a <dialog> shown
 * as one still runs the dialog focusing steps (Chrome does, measured), so a
 * volunteered balloon puts focus straight back where it was: a tip appearing
 * while someone types must not pull the caret out of the input. Summoned mode
 * moves focus to the balloon deliberately, because the user asked.
 *
 * The popover is `manual`, not `auto`: an auto popover light-dismisses on any
 * outside pointerdown, so pressing the Help button that opened it would close
 * it and then reopen it on the click. Escape is handled here instead.
 *
 * He is not painted at all while the corner is flat. While it opens his pose
 * is a function of the fold's progress: he comes out head-first, leaning into
 * the flap and straining, and stands up once it is back.
 *
 * Then he walks. Surfaces are the top edges of real block elements inside the
 * peel (`floors`, a selector), read with getBoundingClientRect() and handed to
 * clippy-surfaces.js, which is pure and tested. He leaves the `behind` slot
 * for the peel's `front` layer, falls onto the nearest floor, and follows the
 * planned route to `target` (a selector; the first match that is a surface),
 * standing `stand` of the way along it. The route is played by one frame loop
 * that ends when he arrives; a standing Clippy is a static frame and a timer.
 *
 * He is anchored to a surface identity — the element and a fraction along
 * its top edge — never to pixels. A reflow, a resize or a deleted row
 * relocates him from the anchor, or re-plans from where he is if the element
 * is gone. That is the same shape as a trace surviving a width change.
 *
 * `debug` draws the floors. prefers-reduced-motion skips the fold, the walk
 * and the blink and goes straight to the balloon. `--clippy-height` is how
 * tall he stands (default 54% of the corner).
 *
 * Volunteering. The page reports signals with signal(name, context). The
 * brain (canned by default, `agent.brain` to inject one) turns a signal into
 * a suggestion; the policy (clippy-policy.js, persisted in localStorage)
 * decides whether it may surface; and `agent.busy`, a function the page
 * supplies, says whether the user is mid-action. When it passes, the corner
 * folds and he speaks from behind it — no walk, no focus change — using the
 * text of the <template data-suggestion="id"> in his light DOM. Close records
 * a dismissal and backs that suggestion off; a [data-accept] button in the
 * template records an acceptance and fires `clippy-accept`. A tip nobody
 * touches retires on its own. signal() returns the policy's verdict, so a
 * page can say why he stayed quiet.
 */

import { CanvasSurface, px } from './canvas-surface.js';
import { REST, mix, paintClippy } from './clippy-rig.js';
import { planRoute, surfacesFrom } from './clippy-surfaces.js';
import { createPolicy } from './clippy-policy.js';
import { cannedBrain, fill } from './clippy-brain.js';

const BLINK_EVERY = 5000;
const BLINK_FOR = 120;
const SPEED = 280;        // px per second, walking
const HOP = 140;          // px, how far he can jump across or up
const STRIDE_HZ = 6;      // steps per second, for the bob
const DEFAULT_FLOORS = 'h1, h2, h3, p, li, form';
const DEFAULT_TARGET = 'li, p';
const RETIRE_MS = 15000;  // an untouched tip goes away on its own

/** Standing behind an open corner, leaning in toward the page. */
const STAND = Object.freeze({ ...REST, lean: -0.22 });
/** Shoulder against the flap: tilted hard, squashed, brows down. */
const PUSH = Object.freeze({ lean: -0.80, brow: -0.7, blink: 0, squash: 0.55 });

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

class ClippyAgent extends HTMLElement {
  static observedAttributes = ['debug'];

  #canvas;
  #surface;
  #balloon;
  #close;
  #progress = 0;
  #blink = 0;
  #blinkTimer = 0;
  #invoker = null;

  // Out on the page.
  #mode = 'behind';           // 'behind' | 'front'
  #feet = { x: 0, y: 0 };     // peel-local, front mode
  #pose = { ...REST };
  #bob = 0;
  #anchor = null;             // { element, fraction }
  #moving = false;
  #frame = 0;
  #abort = null;
  #resizer = null;
  #mutations = null;
  #settleFrame = 0;

  // Speaking without being asked.
  #policy;
  #brain = cannedBrain();
  #tip;
  #kind = null;               // 'summoned' | 'volunteered' while open
  #suggestion = null;         // { id, context } while volunteered
  #retire = 0;

  /** Is the user mid-action? The page knows; the default never is. */
  busy = () => false;

  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = `
      /* Nothing painted takes input. The host is transparent to the pointer
         too, so a click in the cut corner lands on the page, not on him. */
      :host { display: block; width: var(--clippy-peel-size, 150px); aspect-ratio: 1; pointer-events: none; }
      canvas { display: block; }
      dialog {
        pointer-events: auto;
        position: fixed; inset: auto; margin: 0; z-index: auto; overflow: visible;
        max-width: min(20rem, calc(100vw - 2rem)); box-sizing: border-box;
        padding: 0.75rem 0.9rem 0.6rem; border: 1px solid #8a8a8a; border-radius: 10px;
        background: var(--clippy-balloon, #fffbe6); color: inherit; font: inherit;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.18);
      }
      dialog::after {
        /* The tail, pointing right at him. */
        content: ''; position: absolute; top: 1.1rem; right: -9px;
        border: 8px solid transparent; border-right: 0;
        border-left-color: var(--clippy-balloon, #fffbe6);
        filter: drop-shadow(1px 0 0 #8a8a8a);
      }
      dialog.flipped::after {
        right: auto; left: -9px;
        border: 8px solid transparent; border-left: 0;
        border-right-color: var(--clippy-balloon, #fffbe6);
        filter: drop-shadow(-1px 0 0 #8a8a8a);
      }
      ::slotted(p) { margin: 0 0 0.6rem; }
      dialog.volunteered slot { display: none; }
      .tip[hidden] { display: none; }
      .tip p { margin: 0 0 0.6rem; }
      footer { display: flex; justify-content: flex-end; gap: 0.5rem; }
      button { font: inherit; padding: 0.2em 0.8em; }
    `;

    this.#canvas = document.createElement('canvas');
    this.#canvas.setAttribute('aria-hidden', 'true');
    this.#surface = new CanvasSurface(this.#canvas, () => this.#paint());

    this.#balloon = document.createElement('dialog');
    this.#balloon.setAttribute('popover', 'manual');
    this.#balloon.setAttribute('aria-label', 'Clippy');
    const footer = document.createElement('footer');
    this.#close = document.createElement('button');
    this.#close.type = 'button';
    this.#close.textContent = 'Close';
    footer.append(this.#close);
    this.#tip = document.createElement('div');
    this.#tip.className = 'tip';
    this.#tip.hidden = true;
    this.#balloon.append(this.#tip, document.createElement('slot'), footer);

    let storage = null;
    try { storage = window.localStorage; } catch { /* no storage: the policy forgets on reload */ }
    this.#policy = createPolicy({ storage });

    this.#close.addEventListener('click', () => {
      if (this.#kind === 'volunteered' && this.#suggestion) this.#policy.dismissed(this.#suggestion.id);
      this.dismiss();
    });
    this.#tip.addEventListener('click', event => {
      const accept = event.target.closest('[data-accept]');
      if (!accept || !this.#suggestion) return;
      const { id, context } = this.#suggestion;
      this.#policy.accepted(id);
      this.dispatchEvent(new CustomEvent('clippy-accept', { bubbles: true, detail: { id, context } }));
      this.dismiss();
    });
    this.#balloon.addEventListener('keydown', event => {
      if (event.key === 'Escape') { event.preventDefault(); this.dismiss(); }
    });

    root.append(style, this.#canvas, this.#balloon);
  }

  connectedCallback() {
    this.#surface.attach();
    const peel = this.peel;
    peel?.addEventListener('peel', this.#onPeel);
    this.#progress = peel ? (peel.size ? Math.min(1, peel.peel / peel.size) : 0) : 1;

    if (peel) {
      // The floor moves: scroll does not (he is in document coordinates), but
      // a resize, a font arriving, or a row appearing or disappearing does.
      this.#resizer ??= new ResizeObserver(() => this.#scheduleSettle());
      this.#resizer.observe(peel);
      this.#mutations ??= new MutationObserver(() => this.#scheduleSettle());
      this.#mutations.observe(peel, { childList: true, subtree: true });
    }

    this.#paint();
    this.#scheduleBlink();
  }

  disconnectedCallback() {
    this.#surface.detach();
    this.peel?.removeEventListener('peel', this.#onPeel);
    this.#resizer?.disconnect();
    this.#mutations?.disconnect();
    clearTimeout(this.#blinkTimer);
    this.#blinkTimer = 0;
    clearTimeout(this.#retire);
    this.#retire = 0;
    removeEventListener('keydown', this.#onKey);
    cancelAnimationFrame(this.#settleFrame);
    this.#settleFrame = 0;
    this.#abort?.();
    this.#unlisten();
    if (this.open) this.#balloon.hidePopover();
  }

  attributeChangedCallback(name) {
    if (name === 'debug' && this.isConnected) this.#scheduleSettle();
  }

  #onPeel = event => {
    this.#progress = event.detail.progress;
    if (this.#mode === 'behind') this.#paint();
  };

  /** The <clippy-peel> this agent is behind, if any. */
  get peel() {
    return this.closest('clippy-peel');
  }

  /** Whether the balloon is showing. */
  get open() {
    try { return this.#balloon.matches(':popover-open'); } catch { return false; }
  }

  /** Where his feet are, in the peel's coordinates, once he is out. */
  get feet() {
    return { ...this.#feet };
  }

  /** The element he is standing on, and how far along it. */
  get anchor() {
    return this.#anchor ? { ...this.#anchor } : null;
  }

  /** Whether he is out on the page rather than behind the corner. */
  get out() {
    return this.#mode === 'front';
  }

  /** 'summoned' or 'volunteered' while the balloon is open, else null. */
  get kind() {
    return this.open ? this.#kind : null;
  }

  /** The speaking policy: budget, backoff and patience, persisted. */
  get policy() {
    return this.#policy;
  }

  /** What turns a signal into a suggestion. Hand in anything with suggest(). */
  get brain() { return this.#brain; }
  set brain(next) {
    if (!next || typeof next.suggest !== 'function') throw new TypeError('a brain has suggest(signal, context)');
    this.#brain = next;
  }

  /**
   * Something happened on the page. Ask the brain for a suggestion, the
   * policy for permission, and speak from the corner if both say yes. The
   * verdict comes back synchronously; the appearance is asynchronous.
   */
  signal(name, context = {}) {
    const suggestion = this.#brain.suggest(name, context);
    if (!suggestion) return { allowed: false, reason: 'no-suggestion' };
    if (this.open || this.#busy_) return { allowed: false, reason: 'open', id: suggestion.id };
    const template = this.querySelector(`template[data-suggestion="${CSS.escape(suggestion.id)}"]`);
    if (!template) return { allowed: false, reason: 'no-text', id: suggestion.id };
    const verdict = this.#policy.consider({ ...suggestion, busy: Boolean(this.busy()) });
    if (verdict.allowed) this.#volunteer(suggestion, template);
    return { ...verdict, id: suggestion.id };
  }


  /** The user asked. Fold the corner, come out, walk over, show the balloon. */
  async summon() {
    if (this.open) return;
    this.#invoker = document.activeElement;
    await this.#run(async () => {
      const peel = this.peel;
      await peel?.openPeel();
      if (!this.isConnected) return;
      if (peel) await this.#comeOut();
      if (!this.isConnected || this.open) return;
      this.#kind = 'summoned';
      this.#suggestion = null;
      this.#balloon.classList.remove('volunteered');
      this.#tip.hidden = true;
      this.#close.textContent = 'Close';
      this.#balloon.showPopover();
      this.#place();
      this.#listen();
      this.#close.focus();
      this.dispatchEvent(new CustomEvent('open', { detail: { kind: 'summoned', id: null } }));
    });
  }

  /**
   * Nobody asked. Fold the corner and speak from behind it: no walk, and
   * focus stays exactly where it was.
   */
  #volunteer(suggestion, template) {
    return this.#run(async () => {
      if (!this.isConnected || this.open) return;
      const peel = this.peel;
      await peel?.openPeel();
      if (!this.isConnected || this.open) return;

      const { id, context } = suggestion;
      this.#kind = 'volunteered';
      this.#suggestion = { id, context };
      const content = template.content.cloneNode(true);
      const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) node.data = fill(node.data, context);
      this.#tip.replaceChildren(content);
      this.#tip.hidden = false;
      this.#balloon.classList.add('volunteered');
      this.#close.textContent = 'No thanks';

      // Nobody asked, so nobody's focus moves. The dialog focusing steps run
      // on showPopover() for a <dialog>; undo them before the next paint.
      const active = document.activeElement;
      this.#balloon.showPopover();
      if (document.activeElement !== active) {
        if (active && active !== document.body) active.focus({ preventScroll: true });
        else this.shadowRoot.activeElement?.blur();
      }
      this.#place();
      this.#listen();
      addEventListener('keydown', this.#onKey);
      this.#policy.shown(id);
      clearTimeout(this.#retire);
      this.#retire = setTimeout(() => { if (this.#kind === 'volunteered') this.dismiss(); }, RETIRE_MS);
      this.dispatchEvent(new CustomEvent('open', { detail: { kind: 'volunteered', id } }));
    });
  }

  /** Escape from anywhere on the page sends a volunteered tip away. */
  #onKey = event => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    if (this.#kind !== 'volunteered' || !this.open) return;
    if (this.#suggestion) this.#policy.dismissed(this.#suggestion.id);
    this.dismiss();
  };

  /** Hide the balloon, go back behind the corner, fold it flat, hand focus back. */
  async dismiss() {
    if (!this.open) return;
    await this.#run(async () => {
      const kind = this.#kind;
      const id = this.#suggestion?.id ?? null;
      this.#unlisten();
      removeEventListener('keydown', this.#onKey);
      clearTimeout(this.#retire);
      this.#retire = 0;
      this.#balloon.hidePopover();
      this.#kind = null;
      this.#suggestion = null;
      this.dispatchEvent(new CustomEvent('close', { detail: { kind, id } }));
      if (kind === 'summoned') {
        const invoker = this.#invoker;
        this.#invoker = null;
        if (invoker?.isConnected) invoker.focus();
      }
      const peel = this.peel;
      if (peel) await this.#goBack();
      await peel?.closePeel();
    });
  }

  toggle() {
    return this.open ? this.dismiss() : this.summon();
  }

  /** Serialise summon/dismiss so a double click cannot interleave them. */
  #run(step) {
    const next = (this.#busy_ ?? Promise.resolve()).then(step).finally(() => {
      if (this.#busy_ === next) this.#busy_ = null;
    });
    this.#busy_ = next;
    return next;
  }
  #busy_ = null;

  #listen() {
    addEventListener('scroll', this.#reposition, { passive: true });
    addEventListener('resize', this.#reposition, { passive: true });
  }

  #unlisten() {
    removeEventListener('scroll', this.#reposition);
    removeEventListener('resize', this.#reposition);
  }

  #reposition = () => { if (this.open) this.#place(); };

  /**
   * A popover is position: fixed in the top layer while he scrolls with the
   * page, so the balloon is placed from his viewport rect each time either
   * moves. To his left by default; to his right when there is no room.
   */
  #place() {
    const me = this.#canvas.getBoundingClientRect();
    const balloon = this.#balloon;
    const w = balloon.offsetWidth;
    const h = balloon.offsetHeight;
    const gap = 14;
    const size = me.width;
    // His edges inside the sprite, for either mode.
    const body = this.#mode === 'front'
      ? { left: me.left + size * 0.40, right: me.left + size * 0.60, top: me.top + size * 0.36 }
      : { left: me.left + size * 0.42, right: me.left + size * 0.80, top: me.top + size * 0.12 };
    let left = body.left - w - gap;
    let flipped = false;
    if (left < 8) { left = body.right + gap; flipped = true; }
    left = clamp(left, 8, Math.max(8, innerWidth - w - 8));
    const top = clamp(body.top, 8, Math.max(8, innerHeight - h - 8));
    balloon.classList.toggle('flipped', flipped);
    balloon.style.left = `${left}px`;
    balloon.style.top = `${top}px`;
  }

  #scheduleBlink() {
    clearTimeout(this.#blinkTimer);
    if (reducedMotion()) return;
    // A timer, not a loop: he does not burn a core standing still.
    this.#blinkTimer = setTimeout(() => {
      this.#blink = 1;
      this.#paint();
      this.#blinkTimer = setTimeout(() => {
        this.#blink = 0;
        this.#paint();
        this.#scheduleBlink();
      }, BLINK_FOR);
    }, BLINK_EVERY + Math.random() * 3000);
  }

  #size() {
    return px(getComputedStyle(this).getPropertyValue('--clippy-peel-size')) || 150;
  }

  #height(size) {
    return px(getComputedStyle(this).getPropertyValue('--clippy-height')) || size * 0.54;
  }

  // ----- the page as a floor -------------------------------------------------

  /**
   * Every surface inside the peel, in the peel's coordinates, plus the target
   * he should end up on. The peel's own bottom edge is the ground, so there is
   * always somewhere to land.
   */
  #floors() {
    const peel = this.peel;
    const pr = peel.getBoundingClientRect();
    const selector = this.getAttribute('floors') || DEFAULT_FLOORS;
    const elements = [...peel.querySelectorAll(selector)]
      .filter(el => !this.contains(el) && el !== this);
    const rects = elements.map((element, id) => {
      const r = element.getBoundingClientRect();
      return { id, element, left: r.left - pr.left, top: r.top - pr.top, width: r.width, height: r.height };
    }).filter(r => r.width > 0 && r.height > 0);
    rects.push({ id: 'ground', element: null, left: 0, top: pr.height, width: pr.width, height: 1 });

    const size = this.#size();
    const surfaces = surfacesFrom(rects, { minWidth: size * 0.3 });

    const wanted = this.getAttribute('target') || DEFAULT_TARGET;
    const targetEl = [...peel.querySelectorAll(wanted)]
      .find(el => surfaces.some(s => s.element === el));
    const target = surfaces.find(s => s.element === targetEl)
      ?? surfaces.find(s => s.id === 'ground');

    if (this.hasAttribute('debug')) peel.showFloors(surfaces);
    else peel.hideFloors();
    return { surfaces, target, peelWidth: pr.width };
  }

  get #stand() {
    const value = parseFloat(this.getAttribute('stand'));
    return Number.isFinite(value) ? clamp(value, 0, 1) : 0.78;
  }

  /** Where his feet are while he is still in the corner, in peel coordinates. */
  #cornerFeet(peelWidth) {
    const size = this.#size();
    return { x: peelWidth - size * 0.30, y: size * 0.64 };
  }

  #enterFront(feet) {
    this.#mode = 'front';
    this.slot = 'front';
    this.style.position = 'absolute';
    this.style.left = '0';
    this.style.top = '0';
    this.#pose = { ...REST };
    this.#feet = feet;
    this.#move();
    this.#paint();
  }

  #leaveFront() {
    this.#mode = 'behind';
    this.slot = 'behind';
    this.style.cssText = '';
    this.#anchor = null;
    this.#paint();
  }

  /** Put the sprite where his feet are. A transform: no layout, no observers woken. */
  #move() {
    const size = this.#size();
    this.style.transform =
      `translate(${this.#feet.x - size / 2}px, ${this.#feet.y - size * 0.9}px)`;
  }

  #anchorTo(target) {
    if (!target?.element) { this.#anchor = null; return; }
    const width = target.right - target.left;
    this.#anchor = {
      element: target.element,
      fraction: width ? clamp((this.#feet.x - target.left) / width, 0, 1) : 0,
    };
  }

  /** Out of the corner and over to the target. */
  async #comeOut() {
    const { surfaces, target, peelWidth } = this.#floors();
    if (!target) return;
    const start = this.#cornerFeet(peelWidth);
    const goal = { on: target.id, x: target.left + this.#stand * (target.right - target.left) };
    this.#enterFront(start);

    if (reducedMotion()) {
      this.#feet = { x: clamp(goal.x, target.left, target.right), y: target.top };
      this.#move();
    } else {
      await this.#play(planRoute(start, goal, surfaces, { hop: HOP }));
    }
    this.#anchorTo(target);
    this.#pose = { ...REST };
    this.#paint();
  }

  /** One leap back to the corner, then behind the sheet again. */
  async #goBack() {
    if (this.#mode !== 'front') return;
    const peelWidth = this.peel.getBoundingClientRect().width;
    const corner = this.#cornerFeet(peelWidth);
    if (!reducedMotion()) {
      await this.#play([{ type: 'leap', to: corner, on: null }]);
    }
    this.#leaveFront();
  }

  // ----- playing a route -----------------------------------------------------

  /**
   * Play the planner's steps in order. One requestAnimationFrame chain for the
   * whole route, ended by arrival or by abort(); nothing ticks afterwards.
   */
  #play(steps) {
    this.#abort?.();
    this.#moving = true;
    return new Promise(resolve => {
      let aborted = false;
      const finish = () => {
        if (!this.#moving) return;
        this.#moving = false;
        this.#abort = null;
        this.#bob = 0;
        resolve();
      };
      this.#abort = () => {
        aborted = true;
        cancelAnimationFrame(this.#frame);
        this.#frame = 0;
        finish();
      };

      let index = 0;
      let step = null;
      let from = null;
      let started = 0;
      let duration = 0;
      let landing = 0;   // ms of squash left after a landing

      const begin = now => {
        step = steps[index];
        from = { ...this.#feet };
        started = now;
        const dx = step.to.x - from.x;
        const dy = step.to.y - from.y;
        const dist = Math.hypot(dx, dy);
        duration = step.type === 'walk'
          ? Math.max(120, (Math.abs(dx) / SPEED) * 1000)
          : step.type === 'fall'
            ? clamp(Math.sqrt(Math.max(dy, 0)) * 45, 180, 600)
            : clamp(220 + dist * 0.6, 260, 700);
      };

      const tick = now => {
        if (aborted) return;
        if (!step && index < steps.length) begin(now);

        if (step) {
          const dt = now - started;
          const t = clamp(dt / duration, 0, 1);
          const dx = step.to.x - from.x;
          const dy = step.to.y - from.y;
          const dir = Math.sign(dx) || 1;

          if (step.type === 'walk') {
            this.#feet = { x: from.x + dx * t, y: from.y };
            const phase = (dt / 1000) * STRIDE_HZ * Math.PI * 2;
            this.#bob = Math.abs(Math.sin(phase)) * 3;
            this.#pose = { ...REST, lean: dir * 0.10 + Math.sin(phase) * 0.09, brow: 0.2 };
          } else if (step.type === 'fall') {
            this.#feet = { x: from.x, y: from.y + dy * t * t };
            this.#pose = { ...REST, brow: 0.8 };
            this.#bob = 0;
          } else {
            // hop, drop, leap: a parabola over a straight line, leaning into it.
            const dist = Math.hypot(dx, dy);
            const rise = 26 + Math.max(0, -dy) * 0.6 + dist * 0.08;
            this.#feet = { x: from.x + dx * t, y: from.y + dy * t - 4 * rise * t * (1 - t) };
            this.#pose = { ...REST, lean: dir * 0.30 * Math.sin(Math.PI * t), brow: 0.6 };
            this.#bob = 0;
          }

          if (t >= 1) {
            this.#feet = { ...step.to };
            landing = step.type === 'walk' ? 0 : 160;
            index++;
            step = null;
          }
        }

        // A landing squashes him, and it fades over the next few frames.
        if (landing > 0) {
          this.#pose = { ...REST, squash: Math.min(0.6, (landing / 160) * 0.6) };
          landing -= 16;
        }

        this.#move();
        this.#paint();

        if (index >= steps.length && landing <= 0) { this.#frame = 0; finish(); return; }
        this.#frame = requestAnimationFrame(tick);
      };
      this.#frame = requestAnimationFrame(tick);
    });
  }

  // ----- the floor moves -----------------------------------------------------

  #scheduleSettle() {
    if (this.#settleFrame) return;
    this.#settleFrame = requestAnimationFrame(() => {
      this.#settleFrame = 0;
      this.#settle();
    });
  }

  /**
   * Re-derive his position from the anchor after anything that may have
   * moved the page under him. If the element is gone, re-plan from where he
   * is; the ground is always there, so he always has somewhere to go.
   */
  #settle() {
    if (this.#mode !== 'front' || this.#moving) return;
    if (this.hasAttribute('debug')) this.#floors();
    else this.peel?.hideFloors();
    const anchor = this.#anchor;
    if (!anchor) return;

    const peel = this.peel;
    const pr = peel.getBoundingClientRect();
    const r = anchor.element.getBoundingClientRect();
    if (anchor.element.isConnected && r.width > 0 && r.height > 0) {
      this.#feet = { x: r.left - pr.left + anchor.fraction * r.width, y: r.top - pr.top };
      this.#move();
      if (this.open) this.#place();
      return;
    }

    // Standing on something that is no longer there.
    this.#anchor = null;
    this.#run(async () => {
      if (this.#mode !== 'front' || !this.isConnected) return;
      const { surfaces, target } = this.#floors();
      if (!target) return;
      const goal = { on: target.id, x: this.#feet.x };
      if (reducedMotion()) {
        this.#feet = { x: clamp(goal.x, target.left, target.right), y: target.top };
        this.#move();
      } else {
        await this.#play(planRoute({ x: this.#feet.x, y: this.#feet.y }, goal, surfaces, { hop: HOP }));
      }
      this.#anchorTo(target);
      this.#pose = { ...REST };
      this.#paint();
      if (this.open) this.#place();
    });
  }

  // ----- paint ---------------------------------------------------------------

  #paint() {
    if (!this.isConnected) return;
    const size = this.#size();
    const ctx = this.#surface.fit(size, size);
    const cs = getComputedStyle(this);
    const read = (name, fallback) => cs.getPropertyValue(name).trim() || fallback;
    const colours = { wire: read('--clippy-wire', '#7f8a94'), browColor: read('--clippy-brow', '#333') };

    if (this.#mode === 'front') {
      // Feet at the bottom middle of the sprite; the sprite is moved to them.
      const pose = { ...this.#pose, blink: this.#blink };
      paintClippy(ctx, { x: size / 2, y: size * 0.9 - this.#bob, height: this.#height(size), pose, ...colours });
      return;
    }

    const t = this.#progress;
    if (t <= 0) return;   // the corner is flat: there is nobody to see

    // The cut is the triangle above the crease, which runs from the top edge
    // to the right edge and sweeps toward the bottom-left as the fold opens.
    // He starts at the corner with his shoulder in the flap and walks the
    // crease down until, fully open, he is standing in the upper-right half
    // of this square. Early on only his head clears the sheet.
    const pose = mix(PUSH, STAND, t);
    pose.blink = this.#blink;
    const x = size * (0.70 + 0.28 * (1 - t));
    const y = size * (0.64 - 0.44 * (1 - t));
    paintClippy(ctx, { x, y, height: this.#height(size), pose, ...colours });
  }
}

customElements.define('clippy-agent', ClippyAgent);

export { ClippyAgent };
