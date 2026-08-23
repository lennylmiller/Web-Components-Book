/**
 * <canvas-heading level="2">Heading 2</canvas-heading>
 *
 * A drop-in replacement for a real <h1>-<h6> that paints its text into a
 * <canvas> instead of letting the browser lay out the glyphs.
 *
 * The point is that nothing here is hard-coded. The element builds a hidden,
 * real heading of the same level inside its shadow root, lets the UA stylesheet
 * and the inherited cascade style it, and then copies what the browser decided:
 * font, colour, margins, and the height of one line box. That measured box is
 * what the canvas is sized to, so the canvas occupies exactly the space the
 * heading it replaces would have occupied.
 *
 * The light-DOM text is left in place (it is never slotted, so it never paints)
 * so the accessibility tree and copy/paste still see a heading with real text.
 *
 * Because the glyphs are ours to paint, the heading can also animate. start()
 * and stop() run a per-frame repaint through the effect named by the `effect`
 * attribute. Effects only choose how the text is filled — they never move the
 * box — so an animating heading still occupies exactly the space a real <h2>
 * would, and the page never reflows.
 */

// An empty heading still has a line box; give the probe something to measure.
const EMPTY_LINE_PROBE = 'Hxg';

class CanvasHeading extends HTMLElement {
  static observedAttributes = ['level', 'effect'];

  /**
   * Effects return a fillStyle for the text. Add your own:
   *   CanvasHeading.effects.myEffect = (ctx, info) => 'rebeccapurple';
   * `info` carries { width, height, textWidth, textLeft, color, highlight, time,
   * box }: the canvas box, the extent of the painted glyphs within it, the
   * resolved CSS colours, and milliseconds since start().
   */
  static effects = {
    /** A highlight band travelling left to right across the text. */
    shimmer(ctx, { textWidth, textLeft, color, highlight, time }) {
      const period = 2600;
      // Sized against the glyphs, not the canvas: a band scaled to a wide
      // container would swallow a short heading whole and just pulse.
      const band = Math.max(40, textWidth * 0.45);
      const x = textLeft - band + ((time % period) / period) * (textWidth + band * 2);
      const sweep = ctx.createLinearGradient(x - band, 0, x + band, 0);
      sweep.addColorStop(0, color);
      sweep.addColorStop(0.5, highlight);
      sweep.addColorStop(1, color);
      return sweep;
    },
  };

  #probe;
  #canvas;
  #style;
  #ctx;
  #frame = 0;
  #timer = 0;
  #loop = 0;
  #started = 0;
  #playing = false;
  #width = -1;
  #textWidth = 0;
  #box = null;
  #lines = [''];
  #dprQuery;

  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });

    this.#style = document.createElement('style');
    this.#style.textContent = ':host { display: block; }';

    // The reference heading. Absolutely positioned and hidden so it costs no
    // layout, but still styled by the UA sheet and the inherited cascade.
    this.#probe = document.createElement(this.#tagName);
    this.#probe.setAttribute('aria-hidden', 'true');
    this.#probe.style.cssText =
      'position:absolute; visibility:hidden; white-space:pre; ' +
      'width:auto; top:0; left:0; pointer-events:none;';

    this.#canvas = document.createElement('canvas');
    this.#canvas.style.cssText = 'display:block; width:100%;';

    root.append(this.#style, this.#probe, this.#canvas);
    this.#ctx = this.#canvas.getContext('2d');
  }

  get #tagName() {
    const level = Math.min(6, Math.max(1, Number(this.getAttribute('level')) || 2));
    return `h${level}`;
  }

  get #text() {
    // CSS white-space: normal — collapse runs of whitespace to a single space.
    return (this.textContent || '').replace(/\s+/g, ' ').trim();
  }

  /** Whether the animation loop is running. */
  get playing() {
    return this.#playing;
  }

  connectedCallback() {
    if (!this.hasAttribute('role')) this.setAttribute('role', 'heading');
    this.setAttribute('aria-level', this.#tagName.slice(1));

    this.#observer ??= new ResizeObserver(([entry]) => {
      // Painting changes our own height, which re-notifies the observer. Only
      // a width change can alter the layout, so ignore everything else and the
      // observer cannot drive itself in a loop.
      if (entry.contentRect.width !== this.#width) this.schedule();
    });
    this.#observer.observe(this);

    this.#mutations ??= new MutationObserver(() => this.schedule());
    this.#mutations.observe(this, { childList: true, characterData: true, subtree: true });

    this.#watchPixelRatio();
    document.fonts?.ready.then(() => this.schedule());
    document.fonts?.addEventListener('loadingdone', this.#onFonts);

    // Paint synchronously rather than waiting for a frame: rAF never fires in a
    // background tab, and a heading that reports the wrong height until the tab
    // is looked at would reflow the page under the reader.
    this.render();
  }

  disconnectedCallback() {
    this.stop();
    this.#observer?.disconnect();
    this.#mutations?.disconnect();
    this.#dprQuery?.removeEventListener('change', this.#onDpr);
    document.fonts?.removeEventListener('loadingdone', this.#onFonts);
    cancelAnimationFrame(this.#frame);
    clearTimeout(this.#timer);
    this.#frame = this.#timer = 0;
  }

  attributeChangedCallback(name, before, after) {
    if (before === after) return;
    if (name === 'level') {
      const replacement = document.createElement(this.#tagName);
      replacement.style.cssText = this.#probe.style.cssText;
      replacement.setAttribute('aria-hidden', 'true');
      this.#probe.replaceWith(replacement);
      this.#probe = replacement;
      this.setAttribute('aria-level', this.#tagName.slice(1));
    }
    this.schedule();
  }

  #observer;
  #mutations;
  #onFonts = () => this.schedule();
  #onDpr = () => { this.#watchPixelRatio(); this.schedule(); };

  #watchPixelRatio() {
    this.#dprQuery?.removeEventListener('change', this.#onDpr);
    const dpr = window.devicePixelRatio || 1;
    this.#dprQuery = matchMedia(`(resolution: ${dpr}dppx)`);
    this.#dprQuery.addEventListener('change', this.#onDpr);
  }

  /** Start the animation loop. Fires a "play" event. */
  start() {
    if (this.#playing || !this.isConnected) return;
    this.#playing = true;
    this.#started = performance.now();
    const tick = now => {
      if (!this.#playing) return;
      this.#paintText(now - this.#started);
      this.#loop = requestAnimationFrame(tick);
    };
    this.#loop = requestAnimationFrame(tick);
    this.dispatchEvent(new Event('play'));
  }

  /** Stop the loop and settle back to the plain heading. Fires "pause". */
  stop() {
    if (!this.#playing) return;
    this.#playing = false;
    cancelAnimationFrame(this.#loop);
    this.#loop = 0;
    this.#paintText(null);
    this.dispatchEvent(new Event('pause'));
  }

  /** Coalesce bursts of invalidation into a single re-layout. */
  schedule() {
    if (this.#frame || !this.isConnected) return;
    this.#frame = requestAnimationFrame(this.#flush);
    // Backstop for hidden tabs, where the frame callback never arrives.
    this.#timer = setTimeout(this.#flush, 100);
  }

  #flush = () => {
    cancelAnimationFrame(this.#frame);
    clearTimeout(this.#timer);
    this.#frame = this.#timer = 0;
    this.render();
  };

  /** Everything the browser decided about the heading we are standing in for. */
  #measure() {
    const cs = getComputedStyle(this.#probe);

    // A zero-sized inline-block aligned to the baseline sits exactly on it, so
    // the browser hands us the first baseline instead of us reconstructing it
    // from font metrics. Canvas rounds its fontBoundingBox values to whole
    // pixels, which is off by up to half a pixel; this is not.
    const strut = document.createElement('span');
    strut.style.cssText = 'display:inline-block; width:0; height:0; vertical-align:baseline;';
    this.#probe.appendChild(strut);
    const probeRect = this.#probe.getBoundingClientRect();
    const baseline = strut.getBoundingClientRect().top - probeRect.top;
    strut.remove();

    return {
      font: `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`,
      color: cs.color,
      highlight: cs.getPropertyValue('--heading-highlight').trim() || '#2f6feb',
      textAlign: cs.textAlign === 'justify' ? 'start' : cs.textAlign,
      direction: cs.direction,
      letterSpacing: cs.letterSpacing,
      wordSpacing: cs.wordSpacing,
      margin: `${cs.marginTop} ${cs.marginRight} ${cs.marginBottom} ${cs.marginLeft}`,
      // line-height: normal computes to the literal string "normal", so take the
      // one true number from the probe's own single-line content box instead.
      lineHeight: probeRect.height,
      baseline,
    };
  }

  /** Greedy line breaking at the available width, the way an inline box wraps. */
  #wrap(text, maxWidth) {
    const words = text.split(' ');
    const lines = [];
    let line = '';
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (line && this.#ctx.measureText(candidate).width > maxWidth) {
        lines.push(line);
        line = word;
      } else {
        line = candidate;
      }
    }
    if (line) lines.push(line);
    return lines.length ? lines : [''];
  }

  /** Re-measure, resize the bitmap, and repaint. */
  render() {
    if (!this.isConnected) return;

    const text = this.#text;
    this.#probe.textContent = text || EMPTY_LINE_PROBE;

    const box = this.#box = this.#measure();
    this.#style.textContent = `:host { display: block; margin: ${box.margin}; }`;

    // Line breaking needs the real font, and the bitmap resize below wipes it.
    this.#applyTextState(box);
    const width = this.#width = this.getBoundingClientRect().width;
    const lines = this.#lines = this.#wrap(text, width);
    const height = box.lineHeight * lines.length;
    // Only changes with the text, font, or width, so measure it here rather
    // than once a frame.
    this.#textWidth = Math.max(...lines.map(line => this.#ctx.measureText(line).width));

    const dpr = window.devicePixelRatio || 1;
    this.#canvas.style.height = `${height}px`;
    this.#canvas.width = Math.round(width * dpr);
    this.#canvas.height = Math.round(height * dpr);
    this.#ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    this.#paintText(this.#playing ? performance.now() - this.#started : null);
  }

  #applyTextState(box) {
    const ctx = this.#ctx;
    ctx.font = box.font;
    ctx.direction = box.direction;
    ctx.textAlign = box.textAlign;
    ctx.textBaseline = 'alphabetic';
    try {
      ctx.letterSpacing = box.letterSpacing;
      ctx.wordSpacing = box.wordSpacing;
    } catch { /* older engines: no spacing control on the 2d context */ }
  }

  /**
   * Draw the glyphs. `time` is milliseconds since start(), or null for the
   * plain, unanimated heading. Only the fill changes — never the layout.
   */
  #paintText(time) {
    const box = this.#box;
    if (!box) return;

    const ctx = this.#ctx;
    const width = this.#width;
    const height = box.lineHeight * this.#lines.length;

    this.#applyTextState(box);
    ctx.clearRect(0, 0, width, height);

    const x = { center: width / 2, right: width, end: width }[box.textAlign] ?? 0;
    const textLeft = { center: (width - this.#textWidth) / 2,
                       right: width - this.#textWidth,
                       end: width - this.#textWidth }[box.textAlign] ?? 0;

    const effect = CanvasHeading.effects[this.getAttribute('effect') || 'shimmer'];
    ctx.fillStyle = time === null || !effect
      ? box.color
      : effect(ctx, { width, height, textWidth: this.#textWidth, textLeft,
                      color: box.color, highlight: box.highlight, time, box });
    this.#lines.forEach((line, i) => {
      ctx.fillText(line, x, box.baseline + i * box.lineHeight);
    });
  }
}

customElements.define('canvas-heading', CanvasHeading);

export { CanvasHeading };
