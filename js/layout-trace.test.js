/**
 * Tests for the layout trace schema.
 *
 *   node --test js/layout-trace.test.js
 *
 * CLAUDE.md has the glob form that runs every test file. It is not repeated
 * here because the glob contains a star-slash, which would close this comment.
 *
 * No dependencies and no config: node --test discovers *.test.js on its own.
 * Everything here is pure data, so none of it needs a DOM. The parts that do
 * need one -- setLayout, the mode guard, the effects -- are covered by
 * compare.html, which asserts a zero-pixel diff between a probed block and a
 * trace-fed one.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { TRACE_VERSION, buildTrace, rehydrate, stepOf, validateTrace } from './layout-trace.js';

/** A style record shaped exactly like the one #styleOf caches (canvas-block.js:326-358). */
const style = (over = {}) => ({
  font: '400 16px Times', color: 'rgb(0, 0, 0)',
  letterSpacing: 'normal', wordSpacing: 'normal', fontSize: 16,
  underline: false, lineThrough: false, overline: false,
  decorationColor: 'rgb(0, 0, 0)', thickness: null, underlineOffset: null,
  // Present on the live object, deliberately excluded from the trace.
  css: 'font-size:16px;', metric: '400 16px Times|normal',
  ...over,
});

const word = (text, x, over = {}) => ({
  text, x, top: 0, width: 10, height: 18, baseline: 14,
  style: over.style ?? style(), run: over.run ?? { localName: 'span' },
});

const line = (words) => ({
  words, top: 0, left: words[0].x, height: 18, baseline: 14,
  width: words.at(-1).x + words.at(-1).width - words[0].x,
  text: words.map(w => w.text).join(' '),
});

const box = (over = {}) => ({
  height: 54, margin: '16px 0px 16px 0px', font: '400 16px Times',
  color: 'rgb(0, 0, 0)', direction: 'ltr',
  css: {}, lines: [],
  ...over,
});

const trace = (over = {}) => {
  const runA = { localName: 'a' };
  const words = [word('hello', 0, { run: runA }), word('world', 20, { run: runA })];
  return buildTrace({
    box: box(), lines: [line(words)], containerWidth: 480,
    tagOf: run => run.localName, ...over,
  });
};

test('buildTrace emits the current version and the declared width', () => {
  const t = trace();
  assert.equal(t.version, TRACE_VERSION);
  assert.equal(t.containerWidth, 480);
  assert.equal(t.source, 'chrome');
});

test('buildTrace carries every box field the paint path reads, and not css', () => {
  const b = stepOf(trace()).box;
  for (const field of ['height', 'margin', 'font', 'color', 'direction']) {
    assert.ok(field in b, `box is missing ${field}`);
  }
  assert.ok(!('css' in b), 'box must not carry the live CSSStyleDeclaration');
  assert.ok(!('lines' in b), 'box must not duplicate lines');
});

test('styles carry the eleven paint fields and exclude the measurement-only two', () => {
  const s = Object.values(trace().styles)[0];
  for (const field of ['font', 'color', 'letterSpacing', 'wordSpacing', 'fontSize',
                       'underline', 'lineThrough', 'overline',
                       'decorationColor', 'thickness', 'underlineOffset']) {
    assert.ok(field in s, `style is missing ${field}`);
  }
  assert.ok(!('css' in s), 'css is only used to build the baseline strut');
  assert.ok(!('metric' in s), 'metric is only a cache key');
});

test('numeric style fields stay numbers and nullable ones stay null', () => {
  const s = Object.values(trace().styles)[0];
  assert.equal(typeof s.fontSize, 'number');
  assert.equal(s.thickness, null);
  assert.equal(s.underlineOffset, null);
  assert.equal(typeof s.underline, 'boolean');
});

test('words carry a runId and no styleId', () => {
  const w = stepOf(trace()).lines[0].words[0];
  assert.ok('runId' in w);
  assert.ok(!('styleId' in w), 'styleId is derivable from the run and must not be duplicated');
});

test('one DOM element interns to one run id', () => {
  const t = trace();
  const [a, b] = stepOf(t).lines[0].words;
  assert.equal(a.runId, b.runId);
  assert.equal(Object.keys(t.runs).length, 1);
});

test('two distinct elements sharing a style intern to two run ids', () => {
  // The case that matters: #decorate compares runs by identity to decide where
  // an underline stops, so two adjacent <code> elements must not merge.
  const shared = style();
  const one = { localName: 'code' };
  const two = { localName: 'code' };
  const words = [word('a', 0, { style: shared, run: one }), word('b', 20, { style: shared, run: two })];
  const t = buildTrace({ box: box(), lines: [line(words)], containerWidth: 480, tagOf: r => r.localName });
  const [x, y] = stepOf(t).lines[0].words;
  assert.notEqual(x.runId, y.runId);
  assert.equal(Object.keys(t.runs).length, 2);
});

test('ids are assigned in reading order, so the same input serializes identically', () => {
  assert.equal(JSON.stringify(trace()), JSON.stringify(trace()));
  assert.deepEqual(Object.keys(trace().runs), ['r0']);
});

test('a freshly built trace validates clean', () => {
  assert.deepEqual(validateTrace(trace()), []);
});

test('validateTrace rejects a version it does not know', () => {
  const t = trace(); t.version = 99;
  assert.match(validateTrace(t).join(' '), /unsupported version 99/);
});

test('validateTrace rejects a non-positive containerWidth', () => {
  const t = trace(); t.containerWidth = 0;
  assert.match(validateTrace(t).join(' '), /containerWidth/);
});

test('validateTrace rejects a dangling runId', () => {
  const t = trace();
  stepOf(t).lines[0].words[0].runId = 'nope';
  assert.match(validateTrace(t).join(' '), /runId "nope" resolves to nothing/);
});

test('validateTrace rejects a missing box height', () => {
  const t = trace();
  delete stepOf(t).box.height;
  assert.match(validateTrace(t).join(' '), /box\.height|missing height/);
});

test('validateTrace rejects a renderStep that names nothing', () => {
  const t = trace(); t.renderStep = 'ghost';
  assert.match(validateTrace(t).join(' '), /renderStep "ghost" names no step/);
});

test('validateTrace rejects a style field that lost its type', () => {
  const t = trace();
  Object.values(t.styles)[0].fontSize = '16px';
  assert.match(validateTrace(t).join(' '), /fontSize is not a number/);
});

test('validateTrace rejects steps that would resize the block mid-scrub', () => {
  // Steps with different heights would resize the canvas and rewrite the host
  // margin partway through a scrub, reflowing the page under the reader.
  const t = trace();
  t.steps.push({ ...t.steps[0], id: 'earlier', box: { ...stepOf(t).box, height: 99 } });
  assert.match(validateTrace(t).join(' '), /box\.height differs from the first step/);
});

test('validateTrace checks every step, not only the rendered one', () => {
  const t = trace();
  t.steps.push({ id: 'earlier', label: 'earlier', box: stepOf(t).box, lines: [] });
  assert.match(validateTrace(t).join(' '), /step "earlier" has no lines/);
});

test('rehydrate restores the shape the paint path expects', () => {
  const live = rehydrate(trace());
  const w = live.lines[0].words[0];
  assert.equal(typeof w.style, 'object');
  assert.equal(w.style.fontSize, 16);
  assert.equal(live.box.height, 54);
  assert.equal(live.box.lines, live.lines);
});

test('rehydrate gives one object per run id, so identity comparison still works', () => {
  const live = rehydrate(trace());
  const [a, b] = live.lines[0].words;
  assert.equal(a.run, b.run, 'same run id must yield the same object');
});

test('rehydrate keeps distinct runs distinct', () => {
  const shared = style();
  const words = [word('a', 0, { style: shared, run: { localName: 'code' } }),
                 word('b', 20, { style: shared, run: { localName: 'code' } })];
  const live = rehydrate(buildTrace({
    box: box(), lines: [line(words)], containerWidth: 480, tagOf: r => r.localName }));
  const [a, b] = live.lines[0].words;
  assert.notEqual(a.run, b.run, 'distinct run ids must yield distinct objects');
  assert.equal(a.style.fontSize, b.style.fontSize);
});

test('rehydrate returns null for a step that does not exist', () => {
  assert.equal(rehydrate(trace(), 'ghost'), null);
});

test('a trace survives a JSON round trip with no numeric drift', () => {
  const t = trace();
  const back = JSON.parse(JSON.stringify(t));
  const [from, to] = [stepOf(t).lines[0].words, stepOf(back).lines[0].words];
  from.forEach((w, i) => {
    for (const field of ['x', 'top', 'width', 'height', 'baseline']) {
      assert.equal(w[field], to[i][field], `${field} drifted on round trip`);
    }
  });
  assert.deepEqual(validateTrace(back), []);
});

test('validateTrace survives garbage without throwing', () => {
  for (const junk of [null, undefined, 42, 'trace', [], {}]) {
    assert.ok(Array.isArray(validateTrace(junk)), `threw or returned non-array for ${JSON.stringify(junk)}`);
    assert.ok(validateTrace(junk).length > 0);
  }
});

// ---------------------------------------------------------------------------
// Hostile traces. A trace is fetched at runtime and may come from an engine
// this code has never seen, so validateTrace is a trust boundary. Every case
// below was found by an adversarial review that ran them, not by reasoning
// about them, and every one validated CLEAN before these checks existed.
// ---------------------------------------------------------------------------

test('a runId from the prototype chain does not resolve', () => {
  // `in` walks the prototype, so runs["toString"] used to validate clean and
  // then throw at paint, because rehydrate builds its Map from Object.entries.
  const t = trace();
  stepOf(t).lines[0].words[0].runId = 'toString';
  assert.match(validateTrace(t).join(' '), /runId "toString" resolves to nothing/);
});

test('a styleId from the prototype chain does not resolve', () => {
  const t = trace();
  Object.values(t.runs)[0].styleId = 'constructor';
  assert.match(validateTrace(t).join(' '), /styleId "constructor" resolves to nothing/);
});

test('rehydrate never receives a trace that validated with an inherited id', () => {
  for (const key of ['toString', 'constructor', 'valueOf', 'hasOwnProperty', '__proto__']) {
    const t = trace();
    stepOf(t).lines[0].words[0].runId = key;
    assert.notEqual(validateTrace(t).length, 0, `${key} slipped through validation`);
  }
});

test('box.margin must be a plain px length list', () => {
  // It is interpolated into a shadow <style> rule, so anything else can close
  // the declaration and append rules to the host page.
  const t = trace();
  stepOf(t).box.margin = '0px; } :host { position: fixed; inset: 0; background: red';
  assert.match(validateTrace(t).join(' '), /box\.margin is not a plain px length list/);
});

test('box.margin accepts the shapes a real margin actually takes', () => {
  for (const margin of ['0px', '16px 0px', '16px 0px 16px', '16px 0px 16px 0px', '-4px 0px']) {
    const t = trace();
    stepOf(t).box.margin = margin;
    assert.deepEqual(validateTrace(t), [], `rejected a legitimate margin: ${margin}`);
  }
});

test('box.height is bounded', () => {
  // Past this a canvas silently loses its backing store: no exception, and
  // every later draw is a no-op against a permanently blank block.
  const t = trace();
  stepOf(t).box.height = 1e9;
  assert.match(validateTrace(t).join(' '), /box\.height exceeds/);
});

test('a negative capHeight is rejected', () => {
  // It reaches ctx.arc() as a radius, which throws inside the animation loop.
  const t = trace();
  stepOf(t).box.capHeight = -50;
  assert.match(validateTrace(t).join(' '), /capHeight is not a non-negative number/);
});

test('a null capHeight is still fine', () => {
  const t = trace();
  stepOf(t).box.capHeight = null;
  assert.deepEqual(validateTrace(t), []);
});

test('fonts must be an array when present', () => {
  const t = trace();
  t.fonts = 'nope';
  assert.match(validateTrace(t).join(' '), /fonts must be an array/);
});

test('box.direction must be ltr or rtl', () => {
  const t = trace();
  stepOf(t).box.direction = 'sideways';
  assert.match(validateTrace(t).join(' '), /direction is not ltr or rtl/);
});

test('box.font and box.color must be non-empty strings', () => {
  for (const field of ['font', 'color']) {
    const t = trace();
    stepOf(t).box[field] = '';
    assert.match(validateTrace(t).join(' '), new RegExp(`box\\.${field} is not a non-empty string`));
  }
});

test('style string fields must actually be strings', () => {
  for (const field of ['font', 'color', 'decorationColor', 'letterSpacing', 'wordSpacing']) {
    const t = trace();
    Object.values(t.styles)[0][field] = 42;
    assert.match(validateTrace(t).join(' '), new RegExp(`${field} is not a string`));
  }
});

test('decoration lengths are bounded', () => {
  // An unbounded thickness fills the whole canvas with decorationColor.
  const t = trace();
  Object.values(t.styles)[0].thickness = 1e6;
  assert.match(validateTrace(t).join(' '), /thickness is out of range/);
});

test('a trace with no renderStep and no step ids does not validate', () => {
  // undefined === undefined would otherwise match an anonymous step.
  const t = trace();
  delete t.renderStep;
  delete t.steps[0].id;
  assert.notEqual(validateTrace(t).length, 0);
});

test('the committed trace still validates clean', async () => {
  // The one that actually ships. If hardening the validator broke real data,
  // this is where it shows up.
  const { readFile } = await import('node:fs/promises');
  const committed = JSON.parse(await readFile(new URL('../traces/paragraph-prose-480.trace.json', import.meta.url), 'utf8'));
  assert.deepEqual(validateTrace(committed), []);
  assert.ok(rehydrate(committed).lines.length > 0);
});
