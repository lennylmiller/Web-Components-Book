# TODOS

Grouped by area, priority first. Completed items move to the bottom.

## Layout traces

### Unregistered font families are waved through
**Priority:** P1
The committed trace declares `"family": "Times"` with `"registered": false`, and
`#fontsReady` only checks families the page registered itself. On Linux or
Windows the reader gets Liberation Serif or Times New Roman, every word paints
at the x computed for Times, and `traceState` cheerfully reports `active`. The
result is overlapping and gapped text that looks almost right, with nothing in
the console. This is the most likely real-world failure in the trace system and
it is unfalsifiable from inside the page.
Possible fix: measure a known string against the trace's own `width` for word 0
and refuse the trace when they disagree beyond a tolerance.

### Registered webfonts will never match, and deadlock
**Priority:** P1
`#fontsReady` compares `font.weight` (from `getComputedStyle`, so `"400"`) with
`FontFace.weight` (a descriptor, so `"normal"` or `"100 900"`). They almost never
compare equal, so a trace declaring real webfonts pins at `font-missing`
permanently. Nothing calls `face.load()`, and the only re-check trigger is
`loadingdone`, which never fires because nothing requested the font. On an
element with no light DOM that means permanently blank.

### A word split across two line boxes loses everything but its first fragment
**Priority:** P2
`#measure` takes `range.getClientRects()[0]`. A hyphenated word, a URL broken at
a slash, anything under `word-break: break-all`, and every line of CJK text (the
`\S+` word regex makes an unspaced run one "word") is painted whole at the first
fragment's origin. A zero-width first rect silently drops the word from the
layout and from any exported trace. No error, no warning, no validation failure.

### A trace-fed element is invisible to assistive technology
**Priority:** P2
`xray.html`'s element has `role="paragraph"` and no text content at all. Screen
readers get an empty paragraph, and the text cannot be selected, searched or
translated. The trace already carries `input.html` and nothing consumes it.
Either re-inject it, or set an `aria-label` from the line text.

### Multi-step traces are unreachable
**Priority:** P3
`validateTrace` enforces cross-step invariants for a scrubber that does not
exist: `#layoutFor` calls `rehydrate(trace)` with no step id, and `buildTrace`
emits exactly one step. Untested and unreachable, and it makes the validator
look more thorough than it is. Either build the scrubber or drop the multi-step
support until it is needed.

### `line.text` is fabricated and wrong
**Priority:** P3
`#toLines` joins words with single spaces across runs, so it does not reproduce
the original text. Nothing reads it today, but in a no-light-DOM trace it is the
only textual representation that exists, which makes it the natural source for
the accessibility fix above. Fix it or drop it from the schema.

## Decorations

### Underlines break wherever a nested inline sits inside a decorated one
**Priority:** P2
`text-decoration-line` propagates visually but is not inherited as a computed
value, so `#styleOf` reports `underline: false` for the `<em>` in
`<a>an <em>emphatic</em> link</a>`. `#decorate` strokes and drops the stretch,
drawing the underline in three pieces where the browser draws one. The trace
preserves this faithfully, so the pixel diff cannot see it.

### RTL underlines collapse to zero width
**Priority:** P3
`#decorate` extends a stretch with `run.x1 = word.x + word.width`, but RTL words
arrive with decreasing x, so `x1 < x0` and `fillRect` gets a negative width.
`direction` is honored at paint, so RTL is nominally supported; its decorations
are not.

## Effects

### A static overlay costs a permanent 60fps loop
**Priority:** P2
`#paint` runs effects only when `time !== null`, so there is no way to render one
static effect frame: `stop()` paints with `null` and erases the overlay.
`xray.html` therefore calls `start()` and never stops, burning a core to display
an unchanging picture. Needs a `paintOnce()` entry point, or a flag letting a
time-independent effect run from a static paint.
The Delete countdown on `todo.html` (`js/demolition-overlay.js`) is the second
feature to route around the registry for this reason: it wanted a one-shot paint
over the whole row and could not have one, so it is a separate canvas composed
on `CanvasSurface`.

## Clippy

### The brain is a table
**Priority:** P3
Every slice in `CLIPPY.md` is built. The brain is `cannedBrain(table)`, which
is the design's default, and the interface is one method so a model can be
handed in; nothing does yet, and nothing should without a way to run it
without a network. The balloon is positioned from his viewport rect on scroll
and resize; CSS anchor positioning would do that for free once it is
everywhere.

### The policy cannot tell a dismissal from an accident
**Priority:** P3
Escape anywhere on the page dismisses a volunteered tip and counts as a
dismissal, so someone pressing Escape for another reason backs the suggestion
off. A tip that retires untouched costs an appearance but no dismissal, which
is right; Escape probably should sit between the two.

### The walk is a route player, not a rig with idles
**Priority:** P3
Walking, hopping, falling and landing are poses computed per frame from the
step being played. There is no idle escalation, no set pieces and no
probabilistic exits; the blink is a timer. The route also does not re-plan
mid-step if the floor moves under him while he is moving; it settles once he
arrives.

### He walks through the painted controls
**Priority:** P3
He stands on a row's top edge and is taller than a row, so his body crosses
the row above, including the input. Cosmetic, and `--clippy-height` can make
him shorter, but a walker that steps around controls would be better.

## Form controls

### `CanvasBlock` and `CanvasControl` have not moved onto `canvas-surface.js`
**Priority:** P3
DPR watching, `schedule()` with the hidden-tab backstop, bitmap sizing and the
font shorthand builder are duplicated between `js/canvas-block.js` and
`js/canvas-control.js`. The third consumer arrived (the Clippy elements) and
the shared code was extracted to `js/canvas-surface.js`, but the two bases
still carry their own copies. Moving them is a separate change: it touches
every painted element and must be verified by `compare.html`'s pixel diff.

### Only the controls the todo list needed exist
**Priority:** P3
No password, number or date input, no `<select>`, no `<textarea>`, no
`indeterminate` checkbox, no RTL caret placement, no painted autofill tint or
selected-text colour, and no `xray` overlay for controls. Each is a known
shape; none is started.

## Tooling

### The trace-drift CI check does not exist
**Priority:** P3
Committed traces are generated from a live browser and their numbers are
machine-specific. Nothing detects a trace drifting from what the current
producer would emit. Scoped out of Approach A deliberately; it needs headless
Chrome plus a pinned font environment.

## Completed

### Trace gate hardened against hostile input
**Completed:** v0.1.0.0 (2026-08-24)
Prototype-chain ids, CSS injection via `box.margin`, unbounded `box.height`,
unvalidated `capHeight`, and a non-array `fonts` all validated clean and then
threw or misbehaved at paint. 15 tests added.

### compare.html could not fail
**Completed:** v0.1.0.0 (2026-08-24)
The trace-fed twin had identical light DOM, so it could probe its way to a zero
pixel diff. The twin is emptied now, and the page carries a FAIL-by-default DOM
sentinel.

### xray.html rendered nothing on a phone
**Completed:** v0.1.0.0 (2026-08-24)
`max-width: 100%` shrank the figure below the trace's baked width; the probe
fallback had no light DOM to measure.
