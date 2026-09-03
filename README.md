# Web Components Book

A book of working demos about custom elements, built as plain files you can
open and read. Every page is hand-written HTML, CSS and ES modules. There is no
package.json, no dependencies, no build step and nothing to install.

The running theme: a paragraph does not have to be laid out by the browser that
draws it. `<canvas-paragraph>` and `<canvas-heading>` paint their text into a
`<canvas>` word by word, and they can export that layout as JSON or accept one
from somewhere else.

## Run it

Serve the repo over HTTP and open a page. ES modules do not load over
`file://`, so double-clicking an HTML file gives you a blank page and a CORS
error in the console.

```bash
python3 -m http.server 8931
# then open http://127.0.0.1:8931/
```

Any static server works. There is nothing to compile first.

## The pages

| Page | What it shows |
|------|---------------|
| `index.html` | The canvas demo. A heading and a paragraph painted into canvas, with Start/Stop driving the `pacman` effect. |
| `xray.html` | A paragraph with no light DOM at all. Three lines and 39 words come entirely from `traces/paragraph-prose-480.trace.json`, with the `xray` overlay drawing the line boxes, baselines and word bounds on top. |
| `compare.html` | The test harness. It diffs a canvas block against a real `<p>` pixel by pixel, then diffs a trace-fed block against a probe-measured twin. Watch the console for `VERDICT EXACT MATCH` and `VERDICT LOSSLESS ROUND TRIP`. |
| `hello-element.html` | `<my-element>`, a component that reads the landmark it was dropped into and introduces itself accordingly. The plainest custom element in the book. |
| `todo.html` | A todo list where every control is painted: `<canvas-input>`, `<canvas-button>`, `<canvas-checkbox>`, and a `<canvas-paragraph>` per item. A real form, `required`, `FormData`, and localStorage. Delete is a painted 3-2-1 countdown you can cancel, then three explosions across the row: the countdown is the undo window and the blast is the receipt. Ends with an honest account of what canvas can and cannot do for a form. |
| `todo-clippy.html` | The same list with Clippy behind the top-right corner. Press Help and the corner folds back, he pushes his way out, walks down the page on the tops of real elements to the first todo row, and a balloon appears. The paperclip and the flap are painted; the balloon is a real `<dialog>` in the top layer. |
| `documents.html` | UML views of `index.html` and the modules it loads: a dependency graph, the class diagram, and sequence and state diagrams for load, Start/Stop and re-layout. The one page that fetches something from outside the repo (Mermaid, to render the diagrams). |

## The elements

```html
<canvas-heading level="2" effect="pacman">Heading 2</canvas-heading>

<canvas-paragraph effect="pacman">
  Inline runs keep their own style, so <strong>this is bold</strong> and
  <a href="#anchor">this is a link</a>.
</canvas-paragraph>
```

Both extend `CanvasBlock` (`js/canvas-block.js`), which does the measuring and
painting. `<canvas-heading>` adds a `level` attribute (1 to 6, default 2) and
sets `role="heading"` plus `aria-level` to match.

The light DOM inside the element is never displayed. It is measured by a hidden
probe of the equivalent real tag, so the block occupies exactly the space a
real `<p>` or `<h2>` would, and page CSS still reaches the inline runs.

**Methods:** `start()`, `stop()`, `setLayout(trace)`, `clearLayout(reason)`,
`exportTrace(options)`, `rebuildProbe()`, `schedule()`, `render()`.
`schedule()` coalesces a burst of invalidation into one re-layout, so call it
rather than `render()` when several things change at once.

**Getters:** `playing`, `layout`, `canvas`, `traceState`, `probeTag`.

**Events:** `play` and `pause` when the animation loop starts or stops, and
`trace-fallback` (with `detail.reason`) when a trace stops being used.

**Subclassing.** Extend `CanvasBlock`, give it a `probeTag` getter naming the
real tag to measure against, and override `applySemantics()` to set whatever
ARIA the tag needs. That is the whole of what `<canvas-heading>` adds.

**Imports.** Importing an element module defines its element as a side effect.
Each one also re-exports its class and the base, so you can reach them without
a second import: `js/canvas-heading.js` gives `{ CanvasHeading, CanvasBlock }`,
`js/canvas-paragraph.js` gives `{ CanvasParagraph, CanvasBlock }`, and
`js/effects/xray.js` registers the `xray` effect and re-exports `{ CanvasBlock }`.

## Effects

An effect paints one frame. Name it with the `effect` attribute:

```html
<canvas-paragraph effect="shimmer">…</canvas-paragraph>
```

`pacman` (the default) and `shimmer` are built in. `xray` ships separately in
`js/effects/xray.js`, so import it before the element modules to register it:

```html
<script src="js/effects/xray.js" type="module"></script>
```

A missing effect name falls through to plain text with nothing in the console,
which is what a late import looks like.

Add your own by writing into the registry. Return a fillStyle to just recolour
the text, or draw the frame yourself and return nothing:

```js
import { CanvasBlock } from './js/canvas-block.js';

CanvasBlock.effects.myEffect = (ctx, info) => 'rebeccapurple';
```

`info` carries `{ width, height, lines, box, color, time, drawText, cssVar }`,
where `lines` are the browser's own line boxes, `time` is milliseconds since
`start()`, and `cssVar(name, fallback)` reads a custom property off the element.

Effects read these custom properties: `--pacman-speed`, `--pacman-color`,
`--heading-highlight`, `--xray-block`, `--xray-line`, `--xray-baseline`,
`--xray-word`.

## Form controls

`todo.html` asks whether the same idea makes a usable form. It does, on one
condition: the canvas only paints.

```html
<form>
  <canvas-input name="text" placeholder="What needs doing?" required></canvas-input>
  <canvas-checkbox name="done" checked></canvas-checkbox>
  <canvas-button type="submit">Add</canvas-button>
</form>
```

Each one extends `CanvasControl` (`js/canvas-control.js`). A real `<input>`,
`<input type="checkbox">` or `<button>` lives in the shadow root, in normal
flow, at opacity zero. It has focus, it is in the accessibility tree, and it
receives every click, key, paste, IME composition and autofill. Its box is the
box the host takes up. The canvas sits on top with `pointer-events: none` and
paints the control's state: value or placeholder, selection, a blinking caret,
a tick, hover and focus rings.

The hosts are form-associated (`ElementInternals`), so a plain `<form>` sees
them as its own controls: `new FormData(form)` carries their values,
`required` blocks submission with the browser's own bubble, `form.reset()`
restores defaults, a disabled `<fieldset>` disables them, and `<label for>`
focuses them. A control in a shadow root is not a control of the outer form,
so Enter in a `<canvas-input>` and a click on a `submit` `<canvas-button>` are
routed through the host's `form.requestSubmit()`.

Put a `debug` attribute on any control to see the native layer under the
painted one, the way `xray` shows a paragraph's layout: the paint goes half
transparent and the real control shows through in red with a dashed outline.
`todo.html` has a checkbox that does this for every control on the page.
Inspect a control and you will find that real `<input>` in the shadow root;
the canvas has `pointer-events: none`, so a right-click lands on it too.

**`<canvas-input>`** forwards `placeholder`, `autocomplete`, `inputmode`,
`maxlength`, `minlength`, `pattern`, `readonly`, `spellcheck`, `enterkeyhint`
and `required` to the real input. Properties: `value`, `defaultValue`,
`selectionStart`, `selectionEnd`, `setSelectionRange()`, `select()`. Events:
`input` and `change` from the host.

**`<canvas-checkbox>`**: `checked`, `defaultChecked`, `value` (default `on`);
contributes nothing to `FormData` while unchecked, like the native one.

**`<canvas-button>`**: `type` is `submit` (default), `reset` or `button`. The
light DOM is the label and is slotted into the real button, so the accessible
name is real.

All three: `form`, `labels`, `validity`, `validationMessage`,
`checkValidity()`, `reportValidity()`, `focus()`.

Custom properties: `--canvas-control-bg`, `--canvas-control-border`,
`--canvas-control-radius`, `--canvas-focus`, `--canvas-invalid`,
`--canvas-selection`, `--canvas-caret`, `--canvas-placeholder`,
`--canvas-input-padding`, `--canvas-button-padding`, `--canvas-button-bg`,
`--canvas-button-bg-hover`, `--canvas-button-bg-active`,
`--canvas-button-radius`, `--canvas-checkbox-size`, `--canvas-checkbox-radius`,
`--canvas-accent`, `--canvas-tick`.

What canvas cannot do, and `todo.html` says so on the page: the native caret
and selection are invisible, so the painted ones track `selectionStart` and
`selectionEnd` and can be one event behind; the caret's x is `measureText` of
the text before it, exact for left-to-right text and an approximation for
bidirectional scripts; spellcheck squiggles, autofill tint and the platform
caret are not painted; find-in-page never matches painted text; password,
number and date inputs, `<select>` and `<textarea>` are not built.

`js/todo-store.js` is the list as pure data (`load`, `save`, `add`, `toggle`,
`remove`), with the storage passed in, so it is covered by `node --test`.

Delete on `todo.html` is a three-second countdown, then three explosions across
the row, then the item is gone. The countdown is an undo window and the blast
is the receipt: a second click or Escape cancels, a reload cancels, and the
item is not removed until the smoke clears. `js/demolition.js` is all of it as
pure data with the random source injected: `at(t)` says which numeral shows
and how much of the fuse has burnt, `burstOrigins()` places three bursts that
are always inset and never stacked, `burstAt()` gives a burst's flash, ring and
particles at a moment, and `node --test` pins that no particle ever leaves the
row. `js/demolition-overlay.js` paints it over the row on a `CanvasSurface`:
numerals centred, the row's own bottom border burning from Delete back toward
the checkbox, then the bursts, clipped to the row by `clip-path`. The schedule
is timers and only the painting is `requestAnimationFrame`, so a background tab
finishes the delete on time and simply does not draw. `js/demolition-audio.js`
holds the ticks, the bangs and the ricochet's boing with the `AudioContext`
passed in, and caps two blasts inside half a second to one sound. The pending
rows live in the page, never in the store. The numerals and the blast are
ornament; `#status` announces once at the start with the way out, and the
Delete button's text and accessible name flip to Cancel. Reduced motion keeps
the countdown as static swaps and drops the explosion. The design is in
`DEMOLITION.md`.

## Clippy

`todo-clippy.html` puts an assistant behind the page. The design is in
[CLIPPY.md](CLIPPY.md). Peel and emerge, walking, and the speaking policy are
built; the brain is canned.

```html
<clippy-peel>
  <clippy-agent slot="behind" target="#list li, #empty" stand="0.8">
    <p>What the balloon says.</p>
  </clippy-agent>
  …the page…
</clippy-peel>
```

**`<clippy-peel>`** (`js/clippy-peel.js`) wraps the page. Its content is
painted on an opaque sheet (`--clippy-paper`) and cut by a `clip-path`; a
canvas at the corner paints the folded flap. Both read the fold from one
custom property, `--clippy-peel`, through `js/clippy-geometry.js`, which is
pure data and covered by `node --test`: the test that matters checks that the
clip's crease and the flap's crease are the same line. `--clippy-peel-size`
is how far the fold goes when open (default `150px`). Methods `openPeel()` and
`closePeel()` return promises that settle when the fold does; `peel` reads or
sets the fold directly; `size` and `open` are getters. A `peel` event fires
on every frame of the fold with `{ peel, size, progress }`. Whatever sits in
the `behind` slot is at the corner, under the content: the fold reveals it.
A `front` slot is a layer over the content and the flap, covering the whole
element and taking no input; that is where he walks. `showFloors(surfaces)`
and `hideFloors()` draw the walkable surfaces into it for debugging.

**`<clippy-agent>`** (`js/clippy-agent.js`) is the paperclip and the balloon.
The paperclip is a canvas, `aria-hidden` and transparent to the pointer, and
is not painted at all while the corner is flat. His pose is a function of the
peel's `progress`: he comes out of the corner head-first, leaning into the
flap, and stands up when it is back. Then he walks: the top edges of real
block elements inside the peel are floors (`floors`, a selector, default
`h1, h2, h3, p, li, form`), he moves himself into the peel's `front` slot,
falls onto the nearest one, and follows a route to `target` (a selector; the
first match that is a surface), standing `stand` of the way along it. The
route comes from `js/clippy-surfaces.js`, which is pure and covered by
`node --test`: rects in, surfaces out, and a deliberately dumb planner that
walks, hops when the gap clears, drops when the next floor is lower, and
takes one long leap when nothing is reachable rather than getting stuck. He
is anchored to a surface identity, the element plus a fraction along its top
edge, never to pixels: a resize or a reflow moves him with the element, and a
deleted row re-plans from where he is. Every canvas is sprite-sized and moved
with a transform, so walking wakes no `ResizeObserver` inside the painted
controls. Set `debug` on the agent to draw the floors. The balloon is the
element's own light DOM slotted into a real `<dialog>`, shown with
`showPopover()`. A non-modal
`dialog.show()` does not enter the top layer, only `showModal()` and popovers
do, and modal would make the page inert. A plain popover leaves focus alone,
but a `<dialog>` shown as one still runs the dialog focusing steps, so a
volunteered balloon puts focus straight back where it was and cannot pull the
caret out of an input. Methods: `summon()`,
`dismiss()`, `toggle()`. Getters: `open`, `out`, `feet`, `anchor`. Events:
`open` and `close`, each with `detail.kind` (`summoned` or `volunteered`) and
`detail.id`. Escape and the Close button dismiss: he leaps back to the corner,
the fold shuts, and focus returns to whatever summoned him.

**Speaking unasked.** The page reports signals with `signal(name, context)`.
`agent.brain` (any object with `suggest(signal, context)`; `cannedBrain(table)`
from `js/clippy-brain.js` by default) turns a signal into a suggestion with an
`id`, a `confidence` and a `value`. `agent.policy`, from `js/clippy-policy.js`,
decides whether it may surface, and `agent.busy`, a function the page supplies,
says whether the user is mid-action. When it passes, the corner folds and he
speaks from behind it, with no walk and focus put back where it was, using the text of
the `<template data-suggestion="id">` in his light DOM with `{placeholders}`
filled from the context. The Close button (labelled No thanks) and Escape
record a dismissal; a `[data-accept]` button inside the template records an
acceptance and fires `clippy-accept` with the id and context; a tip nobody
touches retires after fifteen seconds. `signal()` returns the policy's verdict
synchronously, `{ allowed, reason, id }`, so a page can say why he stayed
quiet, and `todo-clippy.html` does.

The policy is pure and covered by `node --test`, with the clock and the
storage injected. A suggestion must score (`confidence × value` against a
threshold); the user must not be busy; there is a budget of three unsolicited
appearances per session; each suggestion backs off when dismissed, doubling
its cooldown and muting for good on the third; and a global patience is
debited by every appearance and dismissal, regained slowly, and latches him
quiet for the session at zero. Backoff and patience persist under
`localStorage["canvas-clippy"]`; the session budget does not.
`policy.reset()` forgets everything. On the todo page the signals are an
empty submit, a refused save, and three or more done items, and the last
one's tip carries a Clear completed button.

`js/clippy-rig.js` paints the paperclip from a pose (`lean`, `brow`, `blink`,
`squash`) and knows nothing about the page. `js/canvas-surface.js` is the
bitmap housekeeping the Clippy elements share.

`prefers-reduced-motion` skips the fold, the walk and the blink and goes
straight to the balloon, with him already standing at the target.

Custom properties: `--clippy-peel-size`, `--clippy-height`, `--clippy-paper`,
`--clippy-paper-shade`, `--clippy-balloon`, `--clippy-wire`, `--clippy-brow`.

## Layout traces

A trace is the whole layout as JSON: every word position, line break, baseline
and inline style. `exportTrace()` produces one, `setLayout(trace)` paints from
one instead of measuring. That is the point of the exercise. Any engine, in any
language, can produce a trace and this same canvas code will render it.

```js
const trace = document.querySelector('canvas-paragraph').exportTrace();

const target = document.querySelector('#empty');
target.setLayout(trace);   // returns false and warns if the trace is rejected
```

`js/layout-trace.js` is the schema and is pure data, importable anywhere:
`TRACE_VERSION`, `buildTrace()`, `stepOf()`, `validateTrace()`, `rehydrate()`.

Read `traceState` to find out what a block is painting from right now:

| Value | Meaning |
|-------|---------|
| `none` | Probing. No trace, or a trace just armed and not yet rendered. |
| `active` | Painting from the trace. |
| `width-mismatch` | The block is not at the width the trace was baked for. The trace is kept and returns if the width comes back. |
| `font-missing` | A font the trace depends on has not arrived. |
| `invalid` | The trace failed validation and was thrown away. |
| `dom-changed` / `probe-changed` | Real content or probe change. The trace is thrown away. |
| `cleared` | `clearLayout()` was called. |

Only a real content change discards a trace. A width change or a missing font
falls back to probing and upgrades again when the condition clears.

**`active` is not a promise that the text is right.** A trace stores absolute x
positions computed against particular font metrics. `#fontsReady` only checks
families the page registered itself, so a trace naming a system font the reader
does not have will paint every word at the right x and the wrong width: overlaps
and gaps, three lines that look nearly correct, nothing in the console, and
`traceState` reporting `active` throughout. The committed trace names `Times`,
which is macOS-specific. Two open P1s in [TODOS.md](TODOS.md) track this and a
related deadlock for registered webfonts. If a trace-fed figure looks subtly
wrong, suspect the fonts before the geometry.

Committed traces live in `traces/`. They are generated, not hand-written, and
their numbers are specific to the machine that baked them. See
[CLAUDE.md](CLAUDE.md) for how to rebake one and which three places pin the
width.

## Tests

```bash
node --test 'js/**/*.test.js'
```

Node's built-in runner. No dependencies and no config. Keep the quotes: without
the glob, `node --test js/` tries to execute `canvas-block.js` as a test file
and it references `HTMLElement`, which does not exist in Node.

That covers the trace schema, the todo store, the peel geometry, the route
planner, the speaking policy and the brain. Anything needing a DOM is
covered by `compare.html` in a browser, and by opening `todo.html`.

## Repo layout

```
index.html              canvas demo
xray.html               trace-fed paragraph with the xray overlay
compare.html            pixel-diff harness
hello-element.html      my-element demo
todo.html               painted form controls + localStorage todo list
todo-clippy.html        the same list, with Clippy behind the corner
documents.html          UML views of index.html and its modules
css/style.css           page styles (compare.html and todo.html carry their own)
js/canvas-block.js      the base class: measure, paint, trace
js/canvas-heading.js    <canvas-heading>
js/canvas-paragraph.js  <canvas-paragraph>
js/canvas-control.js    the form-control base: real control under a canvas
js/canvas-input.js      <canvas-input>
js/canvas-button.js     <canvas-button>
js/canvas-checkbox.js   <canvas-checkbox>
js/todo-store.js        the todo list as pure data
js/todo-store.test.js   node --test coverage of the store
js/canvas-surface.js    shared bitmap housekeeping (DPR, sizing, scheduling)
js/clippy-geometry.js   the corner peel as numbers
js/clippy-geometry.test.js  node --test coverage of the peel geometry
js/clippy-surfaces.js   walkable surfaces and the route planner
js/clippy-surfaces.test.js  node --test coverage of the planner
js/clippy-policy.js     when he may speak unasked: budget, backoff, patience
js/clippy-policy.test.js  node --test coverage of the policy
js/clippy-brain.js      signal → suggestion; canned by default
js/clippy-brain.test.js node --test coverage of the brain
js/clippy-peel.js       <clippy-peel>: the corner folds back
js/clippy-agent.js      <clippy-agent>: the paperclip and the balloon
js/clippy-rig.js        paints a paperclip from a pose
js/demolition.js        the Delete countdown as pure data
js/demolition.test.js   node --test coverage of the countdown
js/demolition-overlay.js the countdown and blast painted over a todo row
js/demolition-audio.js  boing, ticks and bangs, AudioContext injected
js/demolition-audio.test.js node --test coverage of the sounds
js/layout-trace.js      trace schema, validation, rehydration
js/layout-trace.test.js node --test coverage of the schema
js/effects/xray.js      the xray effect
js/index.js             <my-element>
traces/                 committed layout traces
```

## Also in this repo

- [CHANGELOG.md](CHANGELOG.md) — what shipped in each version.
- [TODOS.md](TODOS.md) — known gaps and deferred work, priority first.
- [CLAUDE.md](CLAUDE.md) — instructions for coding agents, plus the trace
  rebaking procedure.
- [VERSION](VERSION) — the current version.
