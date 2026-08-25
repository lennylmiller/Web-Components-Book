/**
 * A layout trace is everything a CanvasBlock needs to paint a block, as data.
 *
 * The element normally answers "where does every word go?" by building a hidden
 * probe, letting the browser lay it out, and reading the answers back. A trace
 * is those same answers, frozen. Nothing in here computes layout; it only
 * describes one that already happened, so a trace produced by some other engine
 * in some other language paints through exactly the same code path.
 *
 * Two things in a live measurement are object references rather than data, and
 * both are interned here:
 *
 *   - the run itself, a DOM element compared by identity to decide where an
 *     underline starts and stops, becomes a `runId` into `runs`;
 *   - the per-run style record becomes a `styleId` on that run's entry.
 *
 * A word carries only its `runId`. It does not carry a `styleId`, because it
 * cannot differ from its run's: #styleOf caches by element, so a run's style is
 * a pure function of the run. Measured on the sample paragraph, `styles` had
 * exactly the cardinality of `runs` and every word's style was its run's — so a
 * per-word styleId was about 9% of the file describing something already known.
 *
 * Ids are assigned in first-seen reading order, so the same input produces the
 * same trace byte for byte and a committed trace diffs cleanly.
 */

export const TRACE_VERSION = 1;

/**
 * The fields of a run's style that the paint path reads. Deliberately not all
 * of them: `css` and `metric`, built inside #styleOf, exist only to build
 * the baseline strut, and a trace already carries every baseline as an absolute
 * number, so nothing downstream can ask for them.
 *
 * `fontSize`, `thickness` and `underlineOffset` are numbers, not CSS strings —
 * #decorate does arithmetic on them. `thickness` and `underlineOffset` are
 * null when the CSS was `auto`.
 */
const STYLE_FIELDS = [
  'font', 'color', 'letterSpacing', 'wordSpacing', 'fontSize',
  'underline', 'lineThrough', 'overline',
  'decorationColor', 'thickness', 'underlineOffset',
];

/** The fields of #measure()'s return that live on a step's box. */
const BOX_FIELDS = ['height', 'margin', 'font', 'color', 'direction'];

/**
 * Line and word geometry. Named once so that buildTrace, validateTrace and
 * rehydrate cannot drift apart: adding a field in one and forgetting it in
 * another fails silently, because the trace still validates and only shows up
 * as moved glyphs in compare.html's pixel diff.
 */
const LINE_FIELDS = ['top', 'left', 'width', 'height', 'baseline', 'text'];
const WORD_FIELDS = ['text', 'x', 'top', 'width', 'height', 'baseline'];
const LINE_NUMERIC = ['top', 'left', 'width', 'height', 'baseline'];
const WORD_NUMERIC = ['x', 'top', 'width', 'height', 'baseline'];

const NUMBER_STYLE_FIELDS = ['fontSize'];
const NULLABLE_NUMBER_STYLE_FIELDS = ['thickness', 'underlineOffset'];
const BOOLEAN_STYLE_FIELDS = ['underline', 'lineThrough', 'overline'];

const pick = (source, fields) => {
  const out = {};
  for (const field of fields) out[field] = source[field];
  return out;
};

/**
 * Serialize one measured layout.
 *
 * `box` and `lines` are exactly what #measure() and #toLines() produced, so the
 * caller hands over live objects and gets back something JSON.stringify accepts.
 * `tagOf` names a run for the reader's benefit: it is never used to rehydrate,
 * only to make a trace legible when you open it.
 */
export function buildTrace({
  box,
  lines,
  containerWidth,
  html = null,
  css = null,
  source = 'chrome',
  capHeight = null,
  fonts = [],
  id = 'final',
  label = 'final layout',
  tagOf = run => run?.localName ?? '#unknown',
}) {
  const styleIds = new Map();
  const runIds = new Map();
  const styles = {};
  const runs = {};

  const internStyle = style => {
    let id = styleIds.get(style);
    if (id) return id;
    id = `s${styleIds.size}`;
    styleIds.set(style, id);
    styles[id] = pick(style, STYLE_FIELDS);
    return id;
  };

  // A run's style is a pure function of the run — #styleOf caches by element —
  // so the run's styleId is settled the first time we see it.
  const internRun = (run, styleId) => {
    let id = runIds.get(run);
    if (id) return id;
    id = `r${runIds.size}`;
    runIds.set(run, id);
    runs[id] = { tag: tagOf(run), styleId };
    return id;
  };

  const tracedLines = lines.map(line => ({
    ...pick(line, LINE_FIELDS),
    words: line.words.map(word => ({
      ...pick(word, WORD_FIELDS),
      runId: internRun(word.run, internStyle(word.style)),
    })),
  }));

  return {
    version: TRACE_VERSION,
    source,
    containerWidth,
    input: { html, css },
    fonts,
    styles,
    runs,
    renderStep: id,
    steps: [{
      id,
      label,
      box: { ...pick(box, BOX_FIELDS), capHeight },
      lines: tracedLines,
    }],
  };
}

/** The step a trace paints, or undefined if `renderStep` names nothing. */
export function stepOf(trace, id = trace?.renderStep) {
  return trace?.steps?.find(step => step.id === id);
}

/**
 * Structural check. Returns a list of problems, empty when the trace is sound.
 *
 * Every step is checked, not only the rendered one, so a trace cannot be
 * accepted now and fail later when a scrubber moves off the first step. The
 * cross-step box check is not fussiness: the canvas is sized from box.height
 * and the host margin is written from box.margin, so steps that disagree would
 * resize the element mid-scrub and reflow the page under the reader.
 */
export function validateTrace(trace) {
  const problems = [];
  const fail = message => problems.push(message);

  if (!trace || typeof trace !== 'object') return ['trace is not an object'];
  if (trace.version !== TRACE_VERSION) {
    fail(`unsupported version ${trace.version} (expected ${TRACE_VERSION})`);
  }
  if (!Number.isFinite(trace.containerWidth) || trace.containerWidth <= 0) {
    fail(`containerWidth is not a positive number: ${trace.containerWidth}`);
  }
  if (!trace.styles || typeof trace.styles !== 'object') fail('styles map missing');
  if (!trace.runs || typeof trace.runs !== 'object') fail('runs map missing');
  if (!Array.isArray(trace.steps) || trace.steps.length === 0) {
    return [...problems, 'steps is missing or empty'];
  }
  if (!stepOf(trace)) fail(`renderStep "${trace.renderStep}" names no step`);

  for (const [id, style] of Object.entries(trace.styles ?? {})) {
    for (const field of STYLE_FIELDS) {
      if (!(field in style)) fail(`styles.${id} missing ${field}`);
    }
    for (const field of NUMBER_STYLE_FIELDS) {
      if (!Number.isFinite(style[field])) fail(`styles.${id}.${field} is not a number`);
    }
    for (const field of NULLABLE_NUMBER_STYLE_FIELDS) {
      if (style[field] !== null && !Number.isFinite(style[field])) {
        fail(`styles.${id}.${field} is neither a number nor null`);
      }
    }
    for (const field of BOOLEAN_STYLE_FIELDS) {
      if (typeof style[field] !== 'boolean') fail(`styles.${id}.${field} is not a boolean`);
    }
  }

  for (const [id, run] of Object.entries(trace.runs ?? {})) {
    if (!(run.styleId in (trace.styles ?? {}))) {
      fail(`runs.${id}.styleId "${run.styleId}" resolves to nothing`);
    }
  }

  const first = trace.steps[0];
  for (const step of trace.steps) {
    const where = `step "${step.id}"`;
    if (!step.box) { fail(`${where} has no box`); continue; }
    for (const field of BOX_FIELDS) {
      if (step.box[field] === undefined) fail(`${where} box missing ${field}`);
    }
    if (!Number.isFinite(step.box.height) || step.box.height <= 0) {
      fail(`${where} box.height is not a positive number: ${step.box.height}`);
    }
    if (step !== first) {
      // Steps that resize the block would reflow the page mid-scrub.
      if (step.box.height !== first.box.height) fail(`${where} box.height differs from the first step`);
      if (step.box.margin !== first.box.margin) fail(`${where} box.margin differs from the first step`);
    }
    if (!Array.isArray(step.lines) || step.lines.length === 0) {
      fail(`${where} has no lines`);
      continue;
    }
    step.lines.forEach((line, i) => {
      for (const field of LINE_NUMERIC) {
        if (!Number.isFinite(line[field])) fail(`${where} line ${i} ${field} is not a number`);
      }
      if (!Array.isArray(line.words) || line.words.length === 0) {
        fail(`${where} line ${i} has no words`);
        return;
      }
      line.words.forEach((word, j) => {
        const at = `${where} line ${i} word ${j}`;
        if (typeof word.text !== 'string' || !word.text) fail(`${at} has no text`);
        for (const field of WORD_NUMERIC) {
          if (!Number.isFinite(word[field])) fail(`${at} ${field} is not a number`);
        }
        if (!(word.runId in (trace.runs ?? {}))) fail(`${at} runId "${word.runId}" resolves to nothing`);
      });
    });
  }

  return problems;
}

/**
 * Turn a trace back into the shape #measure() and #toLines() produce, so the
 * paint path cannot tell a trace-fed block from a probed one.
 *
 * The one subtlety is run identity. #decorate walks a line and extends the
 * current decoration stretch while `run.element === word.run`, so two adjacent
 * links that happen to share a style must still compare unequal. Handing back
 * one stable object per run id — not one per word, and not one per style —
 * reproduces exactly that: equal ids give the same object, distinct ids give
 * distinct objects.
 *
 * Returns null if the step does not exist. Does not touch the DOM; the caller
 * supplies anything live the box still needs.
 */
export function rehydrate(trace, stepId = trace?.renderStep) {
  const step = stepOf(trace, stepId);
  if (!step) return null;

  const styles = new Map(Object.entries(trace.styles).map(([id, style]) => [id, { ...style }]));
  const runs = new Map(Object.entries(trace.runs).map(
    ([id, run]) => [id, { tag: run.tag, style: styles.get(run.styleId) }]));

  const lines = step.lines.map(line => ({
    ...pick(line, LINE_FIELDS),
    words: line.words.map(word => ({
      ...pick(word, WORD_FIELDS),
      style: runs.get(word.runId).style,
      run: runs.get(word.runId),
    })),
  }));

  return { box: { ...step.box, lines }, lines };
}
