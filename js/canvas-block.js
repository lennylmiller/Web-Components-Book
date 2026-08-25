/**
 * CanvasBlock — the shared machinery for block elements that paint their text
 * into a <canvas> instead of letting the browser lay out the glyphs.
 *
 * Nothing about the layout is computed here. The element wraps its own light DOM
 * in a hidden, real element of the tag it stands in for (an <h2>, a <p>) via a
 * <slot>, sets it to the same width, and lets the UA stylesheet and the cascade
 * do the work. Then it reads back what the browser decided:
 *
 *   - the box height, straight off the probe, so the canvas is exactly as tall
 *     as the element it replaces — however many lines that turns out to be;
 *   - the position of every word, from a Range over the light DOM text, so line
 *     breaking, alignment, justification and text-indent are the browser's
 *     answers rather than our approximations of them;
 *   - the computed style of each inline run, so <em>, <a>, <strong> and <code>
 *     paint in their own font, weight and colour;
 *   - the first baseline, from a zero-sized baseline-aligned strut.
 *
 * The light DOM is slotted rather than cloned, so page rules that target the
 * inline elements (`canvas-paragraph a { … }`) apply to them normally.
 *
 * We only paint. That is what keeps a canvas block substitutable for the real
 * tag: it occupies the same space, to the pixel, and the page around it lays
 * out as if the real element were still there.
 *
 * start() and stop() run a per-frame repaint through the effect named by the
 * `effect` attribute. An effect is handed the canvas, never the layout, so an
 * animating block still occupies exactly the space the real tag would.
 */

import { buildTrace, rehydrate, validateTrace } from './layout-trace.js';

const WORD = /\S+/g;
const px = value => {
  const n = parseFloat(value);
  return String(value).endsWith('px') && Number.isFinite(n) ? n : null;
};

export class CanvasBlock extends HTMLElement {
  static observedAttributes = ['effect'];

  /** Used when the element carries no `effect` attribute. */
  static defaultEffect = 'pacman';

  /**
   * How far a block's width may sit from the width a trace was baked at before
   * the trace stops applying. Container widths land on fractional pixels often
   * enough that an exact match would reject traces that are actually fine.
   */
  static WIDTH_TOLERANCE_PX = 0.5;

  /**
   * An effect paints one frame. Return a fillStyle to just recolour the text
   * and let the element draw it; or draw the frame yourself (using info.drawText
   * when you want the normal glyphs) and return nothing. Add your own with
   *   CanvasBlock.effects.myEffect = (ctx, info) => 'rebeccapurple';
   * `info` carries { width, height, lines, box, color, time, drawText, cssVar },
   * where `lines` are the browser's own line boxes, `time` is milliseconds since
   * start(), and cssVar(name, fallback) reads a custom property off the element.
   */
  static effects = {
    /**
     * Pac-Man runs along the text and eats it, line by line in reading order.
     * The text is painted normally, everything behind his mouth is erased, and
     * he is drawn on top — so the "eaten" text is really just the block with a
     * bite taken out of it.
     */
    pacman(ctx, { lines, width, time, box, drawText, cssVar }) {
      if (!lines.length) return;
      const SPEED = Number(cssVar('--pacman-speed', 95));   // px per second
      const PAUSE = 700;                                    // ms of empty board
      const CHOMP = 70;                                     // ms per mouth phase

      // Pac-Man is sized to the capital letters he is eating, and kept inside
      // his own line box so he never spills into the line above or below.
      // Prefer the cap height the trace was measured with. Measuring here reads
      // whichever face the reader actually got, which is not necessarily the one
      // the word positions were computed against.
      const cap = box.capHeight ?? ctx.measureText('H').actualBoundingBoxAscent;
      const centre = line => line.baseline - cap / 2;
      const room = centre(lines[0]) - lines[0].top;
      // A tight line-height can make (height - room) negative on perfectly
      // honest content, and ctx.arc throws on a negative radius.
      const radius = Math.max(0, Math.min(cap * 0.8, room, lines[0].height - room));
      const pad = radius * 1.2;   // run-up before the first letter and past the last

      // He crosses the lines in reading order, so the run is their total width.
      const spans = lines.map(line => line.width + pad * 2);
      const total = spans.reduce((sum, span) => sum + span, 0);
      const travel = (total / SPEED) * 1000;
      const clock = time % (travel + PAUSE);
      const eaten = Math.min(clock / travel, 1) * total;

      let index = 0;
      let consumed = 0;
      while (index < spans.length - 1 && eaten >= consumed + spans[index]) {
        consumed += spans[index];
        index++;
      }
      const line = lines[index];
      const mouthX = line.left - pad + (eaten - consumed);

      // Everything still on the board: the lines above him are gone entirely,
      // and the one he is on is eaten as far as his mouth.
      drawText();
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      if (line.top > 0) ctx.fillRect(0, 0, width, line.top);
      ctx.fillRect(0, line.top, mouthX, line.height);
      ctx.restore();

      const cy = centre(line);
      const gape = Math.abs(Math.sin(clock / CHOMP)) * 0.28 * Math.PI;
      ctx.fillStyle = cssVar('--pacman-color', '#ffcc00');
      ctx.beginPath();
      ctx.moveTo(mouthX, cy);
      ctx.arc(mouthX, cy, radius, gape, Math.PI * 2 - gape);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.arc(mouthX + radius * 0.1, cy - radius * 0.45, radius * 0.13, 0, Math.PI * 2);
      ctx.fillStyle = '#1a1a1a';
      ctx.fill();
    },

    /** A highlight band travelling left to right across the text. */
    shimmer(ctx, { lines, time, color, cssVar }) {
      if (!lines.length) return color;
      const period = 2600;
      const widest = lines.reduce((a, b) => (b.width > a.width ? b : a));
      // Sized against the glyphs, not the canvas: a band scaled to a wide
      // container would swallow a short heading whole and just pulse.
      const band = Math.max(40, widest.width * 0.45);
      const x = widest.left - band + ((time % period) / period) * (widest.width + band * 2);
      const sweep = ctx.createLinearGradient(x - band, 0, x + band, 0);
      sweep.addColorStop(0, color);
      sweep.addColorStop(0.5, cssVar('--heading-highlight', '#2f6feb'));
      sweep.addColorStop(1, color);
      return sweep;
    },
  };

  #probe;
  #slot;
  #canvas;
  #style;
  #ctx;
  #frame = 0;
  #timer = 0;
  #loop = 0;
  #started = 0;
  #playing = false;
  #width = -1;
  #box = null;
  #lines = [];
  #dprQuery;
  #observer;
  #mutations;
  #trace = null;
  #traceState = 'none';
  #hostStyle = null;

  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });

    this.#style = document.createElement('style');
    this.#style.textContent = ':host { display: block; }';

    this.#canvas = document.createElement('canvas');
    this.#canvas.style.cssText = 'display:block; width:100%;';

    root.append(this.#style, this.#canvas);
    this.#ctx = this.#canvas.getContext('2d');
    this.rebuildProbe();
  }

  /** The tag this element stands in for. Subclasses override. */
  get probeTag() {
    return 'div';
  }

  /** Subclasses map themselves onto the accessibility tree here. */
  applySemantics() {}

  /** Whether the animation loop is running. */
  get playing() {
    return this.#playing;
  }

  /**
   * The layout this element is currently painting, for tests and overlays.
   *
   * Live objects, not a copy: `words` still hold the run references #decorate
   * compares by identity, which is the thing a harness most needs to check.
   */
  get layout() {
    return { box: this.#box, lines: this.#lines };
  }

  /** The canvas being painted, so a harness can diff pixels against another. */
  get canvas() {
    return this.#canvas;
  }

  /** Swap in a fresh probe, after the tag this element stands in for changes. */
  rebuildProbe() {
    // A different tag means different UA styles and an entirely different
    // layout, so whatever a trace says about the old one is now fiction.
    this.clearLayout('probe-changed');
    const probe = document.createElement(this.probeTag);
    probe.setAttribute('aria-hidden', 'true');
    // Hidden and out of flow so it costs no layout, but still boxed and still
    // styled by the UA sheet and everything inherited from the page. The light
    // DOM is slotted into it rather than copied, so it is the author's own
    // elements that get laid out — page rules for <a> and <em> included.
    probe.style.cssText =
      'position:absolute; visibility:hidden; top:0; left:0; pointer-events:none;';
    this.#slot = document.createElement('slot');
    probe.append(this.#slot);

    if (this.#probe) this.#probe.replaceWith(probe);
    else this.shadowRoot.prepend(probe);
    this.#probe = probe;
  }

  connectedCallback() {
    this.applySemantics();

    this.#observer ??= new ResizeObserver(([entry]) => {
      // Painting changes our own height, which re-notifies the observer. Only
      // a width change can alter the layout, so ignore everything else and the
      // observer cannot drive itself in a loop.
      if (entry.contentRect.width === this.#width) return;
      // Synchronously, not scheduled: observer callbacks are delivered after
      // layout but before paint, so re-laying out here lands in this frame.
      // Deferring to the next one would show a frame of the old wrapping.
      this.render();
    });
    this.#observer.observe(this);

    // Our own attributes are already handled by attributeChangedCallback, and
    // applySemantics() writes role and aria-level on us — so an unfiltered
    // observer schedules a redundant re-measure on every level change. Ignore
    // mutations that are only our own attributes. Attributes inside the light
    // DOM do change layout, so those are still watched.
    this.#mutations ??= new MutationObserver(records => {
      if (records.every(record => record.type === 'attributes' && record.target === this)) return;
      // The light DOM changed, so a trace of the old content is stale. This is
      // a state change rather than a repaint, which is why the filter above
      // matters: schedule() coalesces renders, it does not coalesce this.
      this.clearLayout('dom-changed');
      this.schedule();
    });
    this.#mutations.observe(this, {
      childList: true, characterData: true, subtree: true, attributes: true,
    });

    this.#watchPixelRatio();
    document.fonts?.ready.then(() => this.schedule());
    document.fonts?.addEventListener('loadingdone', this.#onFonts);

    // Paint synchronously rather than waiting for a frame: rAF never fires in a
    // background tab, and a block that reports the wrong height until the tab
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
    if (before !== after) this.schedule();
  }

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
      try {
        this.#paint(now - this.#started);
      } catch (error) {
        // Without this the chain dies but #playing stays true, and start()
        // returns early forever: the block is frozen mid-frame and its Start
        // button never re-enables.
        console.error('[canvas-block] effect threw, stopping the loop:', error);
        this.stop();
        return;
      }
      this.#loop = requestAnimationFrame(tick);
    };
    this.#loop = requestAnimationFrame(tick);
    this.dispatchEvent(new Event('play'));
  }

  /** Stop the loop and settle back to the plain text. Fires "pause". */
  stop() {
    if (!this.#playing) return;
    this.#playing = false;
    cancelAnimationFrame(this.#loop);
    this.#loop = 0;
    this.#paint(null);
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

  /** Everything the browser decided about one inline run. */
  #styleOf(element, cache) {
    let style = cache.get(element);
    if (style) return style;

    const cs = getComputedStyle(element);
    const font = `${cs.fontStyle} ${cs.fontVariant === 'normal' ? '' : cs.fontVariant} ` +
                 `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const decoration = cs.textDecorationLine;
    style = {
      font: font.replace(/\s+/g, ' '),
      color: cs.color,
      letterSpacing: cs.letterSpacing,
      wordSpacing: cs.wordSpacing,
      fontSize: parseFloat(cs.fontSize),
      // Enough to rebuild this inline box on its own, for the baseline probe.
      css: `font-style:${cs.fontStyle}; font-variant:${cs.fontVariant}; ` +
           `font-weight:${cs.fontWeight}; font-size:${cs.fontSize}; ` +
           `font-family:${cs.fontFamily}; line-height:${cs.lineHeight};`,
      // Two runs share a baseline offset when they share a font and a line
      // height, so the offset is measured once per distinct pair.
      metric: `${font}|${cs.lineHeight}`,
      underline: decoration.includes('underline'),
      lineThrough: decoration.includes('line-through'),
      overline: decoration.includes('overline'),
      decorationColor: cs.textDecorationColor || cs.color,
      // Only honoured when CSS gives a real length; `auto` is not a number the
      // browser will tell us, so it falls back to a font-size rule below.
      thickness: px(cs.textDecorationThickness),
      underlineOffset: px(cs.textUnderlineOffset),
    };
    cache.set(element, style);
    return style;
  }

  /**
   * How far the baseline sits below the top of a run's box. A constant of the
   * font and line-height, so it is measured once per distinct pair, on a copy
   * of the inline box standing on its own.
   *
   * It cannot be measured in the real layout: a baseline-aligned strut is an
   * atomic inline, and putting one at the start of the text stops the leading
   * whitespace collapsing — the probe would indent its own first line, and the
   * measurement would have moved the thing it was measuring.
   */
  #baselineOffset(style, cache) {
    let offset = cache.get(style.metric);
    if (offset != null) return offset;

    const holder = document.createElement('span');
    holder.style.cssText =
      `position:absolute; visibility:hidden; top:0; left:0; white-space:pre; ${style.css}`;
    const text = document.createTextNode('Hx');
    const strut = document.createElement('span');
    strut.style.cssText = 'display:inline-block; width:0; height:0; vertical-align:baseline;';
    holder.append(text, strut);
    this.shadowRoot.append(holder);

    const range = document.createRange();
    range.selectNodeContents(text);
    offset = strut.getBoundingClientRect().top - range.getBoundingClientRect().top;
    holder.remove();

    cache.set(style.metric, offset);
    return offset;
  }

  /**
   * Lay the probe out at our own width and read back the browser's answers: the
   * box, every word and where it sits, which run it belongs to, and where each
   * word's baseline falls.
   */
  #measure(width) {
    const probe = this.#probe;
    probe.style.width = `${width}px`;

    const cs = getComputedStyle(probe);
    const probeRect = probe.getBoundingClientRect();

    // One Range per word, over the light DOM the slot is laying out. All reads,
    // after the write above, so this costs a single layout however many words
    // there are — and it only runs on layout, never per frame.
    const styles = new Map();
    const offsets = new Map();
    const range = document.createRange();
    const walker = document.createTreeWalker(this, NodeFilter.SHOW_TEXT);
    const words = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      // Text sitting directly in the light DOM is styled by the slot's parent,
      // which is the probe — that is where an <h2>'s size and weight come from.
      const run = node.parentElement === this ? this.#slot : node.parentElement;
      const style = this.#styleOf(run, styles);
      const offset = this.#baselineOffset(style, offsets);
      for (const match of node.data.matchAll(WORD)) {
        range.setStart(node, match.index);
        range.setEnd(node, match.index + match[0].length);
        const rect = range.getClientRects()[0];
        if (!rect?.width) continue;
        const top = rect.top - probeRect.top;
        words.push({
          text: match[0], style, run,
          x: rect.left - probeRect.left,
          top,
          // Measured from this run's own box, so a run raised or lowered by
          // vertical-align comes out raised or lowered here too.
          baseline: top + offset,
          width: rect.width,
          height: rect.height,
        });
      }
    }

    return {
      lines: this.#toLines(words, cs.direction === 'rtl'),
      // Live declaration, kept so effects can read custom properties off the
      // element at paint time without re-running getComputedStyle each frame.
      css: cs,
      font: this.#styleOf(this.#slot, styles).font,
      color: cs.color,
      direction: cs.direction,
      // The browser's own answer, for however many lines the text wrapped to.
      height: probeRect.height,
      margin: `${cs.marginTop} ${cs.marginRight} ${cs.marginBottom} ${cs.marginLeft}`,
    };
  }

  /** Group words into the lines the browser put them on. */
  #toLines(words, rtl) {
    const lines = [];
    for (const word of words) {
      const line = lines.at(-1);
      const previous = line?.words.at(-1);
      // Words arrive in reading order, so a line ends where the text stops
      // advancing along the inline axis. Runs of different sizes on one line
      // have different tops, which is why the top is only a backstop.
      const wrapped = !previous ||
        (rtl ? word.x > previous.x : word.x < previous.x) ||
        word.top >= previous.top + previous.height;
      if (wrapped) lines.push({ words: [word] });
      else line.words.push(word);
    }
    for (const line of lines) {
      const tops = line.words.map(word => word.top);
      const bottoms = line.words.map(word => word.top + word.height);
      const lefts = line.words.map(word => word.x);
      const rights = line.words.map(word => word.x + word.width);
      line.top = Math.min(...tops);
      line.height = Math.max(...bottoms) - line.top;
      line.left = Math.min(...lefts);
      line.width = Math.max(...rights) - line.left;
      line.baseline = line.words[0].baseline;
      line.text = line.words.map(word => word.text).join(' ');
    }
    return lines;
  }

  /**
   * Paint from a layout somebody else computed, instead of probing for one.
   *
   * Returns whether the trace was ACCEPTED, not whether it is currently being
   * painted. Those differ, and conflating them is a trap: an element that is
   * not in the document yet has not rendered, so it cannot be painting from
   * anything -- and arming a block before connecting it is the supported way
   * to guarantee the first paint never probes. xray.html does exactly that.
   *
   * A trace can also be accepted and not painting because it was baked at a
   * width this element is not currently at, or depends on a webfont that has
   * not arrived. In both cases the element keeps the trace, paints correctly
   * from the probe meanwhile, and upgrades itself when the condition clears.
   *
   * `traceState` is the answer to "what is it painting from right now".
   */
  setLayout(trace) {
    const problems = validateTrace(trace);
    if (problems.length) {
      this.#trace = null;
      this.#hostStyle = null;
      this.#setTraceState('invalid');
      const shown = problems.slice(0, 5);
      const rest = problems.length - shown.length;
      console.warn('[canvas-block] trace rejected:', shown,
        ...(rest > 0 ? [`(+${rest} more)`] : []));
      if (this.isConnected) this.render();
      return false;
    }

    // Arming a trace acknowledges the light DOM as it stands right now. Without
    // this, mutations made just before the call are still queued and arrive
    // afterwards, and the observer discards the trace that was set in between --
    // so the ordinary "set the content, then arm it" sequence silently fails.
    this.#mutations?.takeRecords();

    this.#trace = trace;
    this.#hostStyle = null;
    this.#setTraceState('none');
    if (this.isConnected) this.render();
    return this.#trace === trace;
  }

  /** Forget the trace and go back to probing. */
  clearLayout(reason = 'cleared') {
    if (!this.#trace) return;
    this.#trace = null;
    this.#hostStyle = null;
    this.#setTraceState(reason);
  }

  /**
   * How the last render went: 'none' (probing, no trace), 'active' (painting
   * from the trace), or why it fell back — 'width-mismatch', 'font-missing',
   * 'invalid', 'dom-changed', 'probe-changed', 'cleared'.
   */
  get traceState() {
    return this.#traceState;
  }

  #setTraceState(state) {
    if (this.#traceState === state) return;
    this.#traceState = state;
    if (state === 'active' || state === 'none') return;
    this.dispatchEvent(new CustomEvent('trace-fallback', { detail: { reason: state } }));
  }

  /**
   * Either the trace's layout or a fresh measurement. Every path that used to
   * call #measure() comes through here, so the fallback rules live in exactly
   * one place rather than being restated at each observer.
   *
   * The trace survives a fallback. A block narrower than the trace was baked
   * for paints from the probe and returns to the trace if it is ever that wide
   * again; only a real content change throws the trace away.
   */
  #layoutFor(width) {
    const trace = this.#trace;
    if (!trace) return this.#measure(width);

    if (Math.abs(width - trace.containerWidth) > CanvasBlock.WIDTH_TOLERANCE_PX) {
      this.#setTraceState('width-mismatch');
      return this.#measure(width);
    }
    if (!this.#fontsReady(trace)) {
      this.#setTraceState('font-missing');
      return this.#measure(width);
    }

    // validateTrace already guaranteed the step exists, so a falsy return was
    // unreachable -- but rehydrate can still throw on a trace that satisfies
    // the validator and not the rehydrator. Degrade to the probe instead of
    // letting it escape through render() and connectedCallback(), which would
    // leave the element with a trace it can never paint and no way back.
    let live;
    try {
      live = rehydrate(trace);
    } catch (error) {
      console.warn('[canvas-block] trace could not be rehydrated:', error);
      live = null;
    }
    if (!live) {
      this.#trace = null;
      this.#setTraceState('invalid');
      return this.#measure(width);
    }

    // cssVar reads custom properties off a live declaration every frame. There
    // is no probe to read them from here, so they come off the host, resolved
    // once rather than per frame.
    this.#hostStyle ??= getComputedStyle(this);
    live.box.css = this.#hostStyle;
    this.#setTraceState('active');
    return live.box;
  }

  /**
   * Whether every webfont the trace was measured against has actually arrived.
   *
   * Deliberately not document.fonts.check(): that answers "are the faces
   * matching this family loaded", and a family with no matching face at all
   * contributes nothing to the answer — so it returns true for a font that
   * 404'd, which is the exact case worth catching. Asking the registered
   * FontFace objects for their own status distinguishes loaded from absent.
   *
   * Families the producing page never registered are system faces. There is
   * nothing to wait for and nothing to check.
   */
  #fontsReady(trace) {
    const fonts = Array.isArray(trace.fonts) ? trace.fonts : [];
    const needed = fonts.filter(font => font && font.registered);
    if (!needed.length) return true;

    const faces = [...(document.fonts ?? [])];
    return needed.every(font => faces.some(face =>
      face.family === font.family &&
      face.weight === font.weight &&
      face.style === font.style &&
      face.status === 'loaded'));
  }

  /**
   * Serialize the layout this element is currently painting.
   *
   * Measured in the real page, at the real width, with the page's own cascade
   * applied — that is the whole reason this lives on the element rather than in
   * a standalone producer. The light DOM is slotted, not cloned, so that page
   * rules like `canvas-paragraph a { … }` reach it; a producer holding its own
   * host outside the document would inherit none of that and bake a trace
   * measured in a style context the figure will never be painted in.
   *
   * Returns null when the element has not measured yet.
   */
  exportTrace({ source = 'chrome', id = 'final', label = 'final layout' } = {}) {
    const box = this.#box;
    if (!box || !this.#lines?.length) return null;
    // Producing is a measurement, and a trace-fed block measured nothing. Round
    // tripping a trace through here would only re-describe its input.
    if (this.#trace) return null;

    return buildTrace({
      box,
      lines: this.#lines,
      containerWidth: this.#width,
      html: this.innerHTML,
      // The Chrome producer has no CSS source to point at: the cascade comes
      // from the page, not from a string this element owns. The Java engine
      // fills this with the subset it was actually given.
      css: null,
      source,
      capHeight: this.#capHeight(box.font),
      fonts: this.#fontsUsed(),
      id,
      label,
      tagOf: run => (run === this.#slot ? '#slot' : run.localName),
    });
  }

  /**
   * Cap height for the block's own font, so an effect does not have to measure
   * it live. `pacman` derives it from ctx.measureText('H') today, which reads
   * whichever face the reader actually got rather than the one the trace was
   * baked against.
   */
  #capHeight(font) {
    const ctx = this.#ctx;
    const before = ctx.font;
    ctx.font = font;
    const ascent = ctx.measureText('H').actualBoundingBoxAscent;
    ctx.font = before;
    return Number.isFinite(ascent) ? ascent : null;
  }

  /**
   * Every font family the trace depends on, with the sizes it is used at, so a
   * consumer can check availability before painting words at coordinates that
   * only hold for those faces.
   *
   * `src` is null for families this page did not register itself: a FontFace
   * does not expose the source it was built from, and system families have no
   * source at all. Whatever registers the webfonts owns that field.
   */
  #fontsUsed() {
    const seen = new Map();
    for (const line of this.#lines) {
      for (const word of line.words) {
        const run = word.run;
        if (seen.has(run)) { seen.get(run).sizes.add(word.style.fontSize); continue; }
        const cs = getComputedStyle(run);
        seen.set(run, {
          family: cs.fontFamily.split(',')[0].trim().replace(/^["']|["']$/g, ''),
          weight: cs.fontWeight,
          style: cs.fontStyle,
          sizes: new Set([word.style.fontSize]),
        });
      }
    }

    const registered = new Map();
    document.fonts?.forEach(face => registered.set(`${face.family}|${face.weight}|${face.style}`, face));

    const faces = new Map();
    for (const { family, weight, style, sizes } of seen.values()) {
      const key = `${family}|${weight}|${style}`;
      const face = faces.get(key) ?? { family, weight, style, src: null, sizesPx: new Set() };
      for (const size of sizes) face.sizesPx.add(size);
      faces.set(key, face);
    }

    return [...faces.values()].map(face => ({
      ...face,
      registered: registered.has(`${face.family}|${face.weight}|${face.style}`),
      sizesPx: [...face.sizesPx].sort((a, b) => a - b),
    }));
  }

  /** Re-measure, resize the bitmap, and repaint. */
  render() {
    if (!this.isConnected) return;

    const width = this.#width = this.getBoundingClientRect().width;
    const box = this.#box = this.#layoutFor(width);
    this.#lines = box.lines;

    this.#style.textContent = `:host { display: block; margin: ${box.margin}; }`;

    const dpr = window.devicePixelRatio || 1;
    this.#canvas.style.height = `${box.height}px`;
    this.#canvas.width = Math.round(width * dpr);
    this.#canvas.height = Math.round(box.height * dpr);
    this.#ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    this.#paint(this.#playing ? performance.now() - this.#started : null);
  }

  #applyRun(style) {
    const ctx = this.#ctx;
    ctx.font = style.font;
    try {
      ctx.letterSpacing = style.letterSpacing;
      ctx.wordSpacing = style.wordSpacing;
    } catch { /* older engines: no spacing control on the 2d context */ }
  }

  /**
   * Underlines and strikes, one rule per stretch of the same element, so the
   * spaces inside a link are underlined and the gap after it is not.
   *
   * This is the one place the browser is not the source of truth: the used
   * thickness and offset of an `auto` decoration are not exposed to script, so
   * they are derived from the font size. Set text-decoration-thickness or
   * text-underline-offset to a length and those are used exactly.
   */
  #decorate(line, fillStyle) {
    const ctx = this.#ctx;
    const dpr = window.devicePixelRatio || 1;
    const snap = value => Math.round(value * dpr) / dpr;
    let run = null;

    const stroke = () => {
      if (!run) return;
      const { style, x0, x1 } = run;
      const thickness = snap(Math.max(1, style.thickness ?? style.fontSize / 16));
      ctx.fillStyle = fillStyle ?? style.decorationColor;
      if (style.underline) {
        ctx.fillRect(x0, snap(line.baseline + (style.underlineOffset ?? Math.max(1, style.fontSize * 0.09))), x1 - x0, thickness);
      }
      if (style.lineThrough) ctx.fillRect(x0, snap(line.baseline - style.fontSize * 0.26), x1 - x0, thickness);
      if (style.overline) ctx.fillRect(x0, snap(line.baseline - style.fontSize * 0.9), x1 - x0, thickness);
      run = null;
    };

    for (const word of line.words) {
      const style = word.style;
      if (!(style.underline || style.lineThrough || style.overline)) { stroke(); continue; }
      if (run && run.element === word.run) run.x1 = word.x + word.width;
      else { stroke(); run = { element: word.run, style, x0: word.x, x1: word.x + word.width }; }
    }
    stroke();
  }

  /**
   * Draw one frame. `time` is milliseconds since start(), or null for the
   * plain, unanimated text. Only the canvas changes — never the layout.
   */
  #paint(time) {
    const box = this.#box;
    if (!box || !box.height) return;

    const ctx = this.#ctx;
    const width = this.#width;

    ctx.setTransform(window.devicePixelRatio || 1, 0, 0, window.devicePixelRatio || 1, 0, 0);
    ctx.direction = box.direction;
    // Words are painted at the exact x the browser gave them, so alignment,
    // justification and indentation need no arithmetic here at all.
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = box.font;
    ctx.clearRect(0, 0, width, box.height);

    const drawText = (fillStyle = null) => {
      for (const line of this.#lines) {
        for (const word of line.words) {
          this.#applyRun(word.style);
          ctx.fillStyle = fillStyle ?? word.style.color;
          ctx.fillText(word.text, word.x, word.baseline);
        }
        this.#decorate(line, fillStyle);
      }
      ctx.font = box.font;
    };

    const effects = this.constructor.effects;
    const effect = effects[this.getAttribute('effect') || this.constructor.defaultEffect];
    if (time === null || !effect) return drawText();

    const fill = effect(ctx, {
      width, height: box.height, lines: this.#lines, box, color: box.color, time, drawText,
      cssVar: (name, fallback) => box.css.getPropertyValue(name).trim() || fallback,
    });
    // An effect that returned a fillStyle only wanted to recolour the text.
    if (fill != null) drawText(fill);
  }
}
