# Changelog

All notable changes to this project are documented here.

## [Unreleased]

The canvas learns to take input. The rule does not change: the browser owns
the semantics, the canvas only paints.

### Added

- **Form controls.** `<canvas-input>`, `<canvas-button>` and
  `<canvas-checkbox>`, all on a new `CanvasControl` base
  (`js/canvas-control.js`). A real control sits in the shadow root at opacity
  zero and keeps focus, keyboard, IME, paste, autofill and the accessibility
  tree; the canvas on top paints value, placeholder, selection, caret, tick,
  hover and focus. The hosts are form-associated via `ElementInternals`, so a
  plain `<form>` gets their values in `FormData`, honours `required`, and
  resets them. A `debug` attribute shows the native layer under the painted one.
- **`todo.html`** — a todo list made only of painted controls, persisted in
  localStorage. A done item is a `<canvas-paragraph>` with its text in `<s>`,
  so the strike is drawn by the decoration code that already existed. The page
  ends with a plain account of what canvas can and cannot do for a form.
- **`js/todo-store.js`** — the list as pure data with the storage injected, and
  18 `node --test` cases over it.
- **Clippy, first slice.** `todo-clippy.html` is `todo.html` with an
  assistant behind the top-right corner. `<clippy-peel>`
  (`js/clippy-peel.js`) folds the corner back with a `clip-path` and a painted
  flap that both read one custom property, `--clippy-peel`, through
  `js/clippy-geometry.js`, whose `node --test` cases pin the clip's crease and
  the flap's crease to the same line. `<clippy-agent>` (`js/clippy-agent.js`)
  is a painted paperclip, `aria-hidden` and invisible until the fold, whose
  pose follows the fold's progress so he pushes his way out; the balloon is
  the element's light DOM in a real `<dialog>` shown with `showPopover()`, so
  it is in the top layer and its text is real. `js/clippy-rig.js` paints the
  paperclip; `js/canvas-surface.js` is the DPR, sizing and scheduling code the
  two Clippy elements share. The design, and the rest of the plan, is in
  `CLIPPY.md`.
- **Clippy walks.** The top edges of real block elements are floors.
  `js/clippy-surfaces.js` turns their rects into surfaces and plans a route
  (walk, hop, drop, fall, leap), pure and under `node --test`. The agent
  leaves the corner for the peel's new `front` layer, falls onto the nearest
  floor, follows the route to `target`, and anchors himself to the element
  plus a fraction along it, so a reflow moves him with the page and a deleted
  row re-plans from where he stands. The sprite is moved by a transform and
  the only loop is the route itself. `debug` on the agent draws the floors.
- **Clippy speaks unasked, carefully.** `js/clippy-policy.js` is the
  interruption policy as a budget: a score threshold, a not-mid-action gate,
  three unsolicited appearances a session, per-suggestion backoff that doubles
  and mutes on the third dismissal, and a persisted patience that latches him
  quiet. Clock and storage injected, under `node --test`. `js/clippy-brain.js`
  turns a signal into a suggestion, canned by default and replaceable. The
  agent gained `signal()`, `brain`, `policy` and `busy`; a volunteered tip
  folds the corner and speaks from behind it without a walk or a focus
  change, from a `<template data-suggestion>` in his light DOM.
  `todo-clippy.html` wires an empty submit, a refused save and a pile of done
  items to it, shows the policy's verdict on the page, and has a Forget me
  button.
- **Demolition.** Delete on `todo.html` is a painted 3-2-1 countdown, then
  three explosions across the row, then the item is gone. The countdown is an
  undo window and the blast is the receipt: a second click or Escape cancels,
  a reload cancels, and the store is not touched until the smoke clears.
  `js/demolition.js` is the countdown and the blast as pure data with the
  random source injected, so `node --test` pins that three bursts never stack
  and no particle leaves the row; `js/demolition-overlay.js` paints it on
  `CanvasSurface`, timers for the schedule and rAF only for the painting, so a
  background tab still finishes on time; `js/demolition-audio.js` holds the
  ticks, the bangs and the ricochet's boing with the `AudioContext` injected.
  The design is in `DEMOLITION.md`.
- **`documents.html`** — UML views of `index.html` and the modules it loads,
  rendered with Mermaid from a CDN. The only page that fetches anything from
  outside the repo; the diagram sources stay readable as text without it.

## [0.1.0.0] - 2026-08-24

First versioned release. The canvas blocks stop being the only thing that can
describe a layout.

### Added

- **Layout traces.** A canvas block can now hand you its entire layout as JSON
  and paint from one it is given. `exportTrace()` serializes every word position,
  line break, baseline and inline style; `setLayout(trace)` paints from that data
  instead of measuring. The point is that the layout no longer has to be computed
  by the browser that draws it: any engine, in any language, can produce a trace
  and the same canvas code will render it.
- **`xray.html`** — a paragraph with no light DOM at all, painting three lines and
  39 words read entirely from `traces/paragraph-prose-480.trace.json`. There is
  nothing inside the element to measure, which is the demonstration.
- **`js/effects/xray.js`** — an effect that draws the layout rather than hiding it:
  line-box bands, per-word bounds, baselines, and the block box.
- **`hello-element.html`** — the `my-element` demo that previously lived at
  `index.html`, kept as its own page so both chapters have somewhere to live. Two
  fixes came with the move: a stray `<Footer:w>` is gone, and `header`/`footer`
  now sit inside `body`.
- **Tests.** 38 of them over the trace schema, using Node's built-in runner. No
  dependencies and no config: `node --test 'js/**/*.test.js'`.
- **A trace round-trip check in `compare.html`.** It diffs the canvas pixel by
  pixel against a probe-measured twin, so a schema regression fails loudly instead
  of quietly painting nothing.

### Changed

- A block that is handed a trace keeps it through a width change. Narrow the
  window and it paints from the probe; widen it back and the trace returns. Only
  a real content change throws a trace away.
- `pacman` takes its cap height from the trace when there is one, instead of
  measuring whichever font the reader happened to get.
- `index.html` stays the canvas demo.

### Fixed

- The `MutationObserver` in `CanvasBlock` watched attributes on the element
  itself, so a heading rewriting its own `aria-level` woke it up. It now ignores
  record batches that are only the host's own attributes, while still watching
  the light DOM, where attribute changes really do change layout.

### Infrastructure

- `.gitignore` — tool scratch directories (`.sinew/`, `.playwright-mcp/`,
  `.serena/cache/`, `.serena/memories/`) are no longer untracked clutter.
- `CLAUDE.md` — skill routing rules, and how to run the tests, including the
  footgun that `node --test js/` without the glob tries to execute
  `canvas-block.js` as a test.
