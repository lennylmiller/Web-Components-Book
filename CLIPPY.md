# Clippy

A design for `<clippy-agent>`: an assistant that peels back the top corner of
the page, climbs out, and walks around on the layout.

**Status: built** (`todo-clippy.html`, see the end of this file): peel and
emerge, walking, the speaking policy, and a canned brain behind the injected
interface. What follows is the design as written before any of it existed,
with corrections where building it proved the draft wrong. The point of writing it down first was
that the interesting decisions are all made before any of it is written, and
two of them are easy to get wrong in a way that is expensive to undo. One of
them was wrong in the first draft; see the correction under "Why `<dialog>`".

## The rule

`canvas-control.js` already states the rule this component has to keep:

> the browser owns the semantics, we only paint

Every component in the book so far puts a real element underneath — a real
`<p>` to probe against, a real `<input>` at opacity zero — and paints on top of
it. Clippy is the first one where the honest answer is that only *half* of it
should be painted.

The paperclip is ornament. Paint it.

The words in the balloon are content. Do not paint them.

TODOS.md already carries "a trace-fed element is invisible to assistive
technology" at P2. Shipping that same bug inside the component whose entire job
is to help would be the worst version of it in the repo.

| Part | What it is | How it is built |
|------|-----------|-----------------|
| The paperclip | Ornament | Canvas, `aria-hidden="true"`, `pointer-events: none` |
| The balloon | Content | A real non-modal `<dialog>` with real text and real buttons |
| The corner flap | Ornament | Canvas |
| The page beneath | Content | Untouched except for a `clip-path` |

### Why `<dialog>`, shown as a popover

A real `<dialog>` is the real element underneath, the same way a real
`<input>` is the real element under `<canvas-input>`. It is in the
accessibility tree, and the text inside it is selectable, translatable and
reachable by find-in-page.

**Correction to the first draft.** It said `dialog.show()` puts the dialog in
the top layer. It does not. Only `showModal()` and popovers enter the top
layer, and modal makes the rest of the page inert, which is the opposite of
what a helper balloon wants. So the dialog carries a `popover` attribute and
is opened with `showPopover()`:

- **The top layer.** Above everything regardless of stacking context, so it
  escapes every `overflow: hidden` on the page. No portal, no z-index.
- **Focus is put back.** `show()` runs the dialog focusing steps and moves
  focus into the dialog. So, it turned out, does `showPopover()` on a
  `<dialog>`: a plain popover leaves focus alone, a dialog shown as one does
  not (measured in Chrome while building the third slice). A balloon that
  appears while someone is typing must not pull the caret out of the input,
  so a volunteered balloon restores the previously focused element at once.
  Summoned mode moves focus to the balloon deliberately, because the user
  asked.
- **It is `manual`, not `auto`.** An auto popover light-dismisses on any
  outside pointerdown, so the Help button that opened it would close it and
  then reopen it on the click. Escape is one keydown listener.
- **It is position: fixed.** Top-layer elements are, while the peel scrolls
  with the page, so the balloon is placed from the paperclip's viewport rect
  and re-placed on scroll and resize.

## The corner peel

The user presses help. The top-right corner of the page folds back and Clippy
is behind it.

Real paper shows a blank back when it folds. A paper-coloured triangle with a
gradient and a drop shadow onto the page is the physically correct rendering,
not a shortcut. Two moving parts:

1. A `clip-path: polygon(...)` on the content wrapper, cutting the corner off.
2. A canvas over the cut, painting the flap.

### The geometry must be pinned once

CLAUDE.md already warns that three places pin the trace width and nothing
enforces that they agree. This is the same failure waiting to happen: the
`clip-path` and the flap canvas both need the fold size, and if they drift the
seam shows.

One custom property, `--clippy-peel`, read by the canvas through `cssVar()` and
interpolated into the `clip-path`. One source, both consumers.

### Fixed or in the document

This has to be decided before either piece is written, because it is not a
detail that can be swapped later.

If the flap is fixed to the viewport and the clip is on document content, the
two desync the moment the page scrolls, and the seam opens.

**Recommendation: anchor the peel to the top-right of the content column, not
the viewport.** It scrolls with the page, the clip and the flap stay in the same
coordinate space by construction, and a corner that is part of the page is more
paper-like anyway. A viewport-fixed peel needs the clip on a fixed wrapper too,
which puts the whole page in a compositing layer to serve a corner.

### The stunt

A real page peel shows the blank back of the sheet. Translucent paper would show
the corner's own text, mirrored, bleeding through.

This is the only repo where that is reachable. `exportTrace()` already hands
back every word's position, and a flipped `setTransform` repaints them on the
underside of the flap. It is physically wrong and it is the best possible
argument for the trace format existing at all.

Not v1. Written down so it does not get lost.

## Walking

Clippy comes out from behind the flap and walks.

He should not free-float. He should **walk on the tops of real elements** —
`getBoundingClientRect()` on block-level content is a floor, for free. In a book
about layout, an assistant that stands on your line boxes is the correct joke,
and `xray` already draws line boxes and baselines, so the debug view for the
walker is most of the way built. Put it behind a `debug` attribute, matching the
convention the form controls already use.

Pathfinding stays dumb: candidate surfaces sorted by distance, greedy step
toward the target, hop if the gap clears, fall if it does not. No A*.

### The floor moves

This, not the animation, is the hard part. Scroll, resize, a font arriving, and
any reflow all move surfaces out from under him.

Anchor him the way a trace is anchored: to a **surface identity** — an element
reference plus a fraction along its top edge — and never to viewport pixels.
Recompute on `ResizeObserver`. A reflow then relocates him, the same way a
`width-mismatch` falls back to probing and upgrades again when the width comes
back. The pattern is already in the repo; this is it one level up.

Anchoring him to pixels means every reflow leaves him standing in the air, and
there is no good way to recover from that after the fact.

## When he is allowed to speak

The original Office Assistant used a Bayesian network to guess intent. Its
reputation came from the interruption policy, not the character. Model this as a
budget, not a list of rules.

Two modes, and the split is the whole design:

- **Summoned.** The user pressed help. No gates. Always allowed, always fast.
- **Volunteered.** Everything below has to pass.

A volunteered suggestion surfaces only if all of these hold:

| Gate | Why |
|------|-----|
| Score over threshold | Confidence times value, not confidence alone |
| User is not mid-action | Not typing, not dragging, no menu open. This gate alone removes most of what made the original hated |
| Session budget unspent | Three unsolicited appearances per session is generous |
| Suggestion not in backoff | Per-suggestion, not global |

Backoff: a dismissal doubles that suggestion's cooldown, a third dismissal mutes
it permanently, an acceptance shortens it. A global annoyance score is debited
by each unsolicited appearance and decays with time; below zero he is quiet for
the rest of the session.

**All of this persists.** If backoff resets on reload, the original's reputation
has been rebuilt exactly.

Making summoned mode cheap and delightful is what allows volunteered mode to be
this conservative. It is the pressure valve.

## Proposed files

Following the split the repo already uses: anything that can be pure data is
pure data, takes its environment as a parameter, and is covered by
`node --test`. `todo-store.js` takes its storage that way; these do the same.

| File | What | Testable in Node |
|------|------|------------------|
| `js/clippy-surfaces.js` | Rects in, walkable surfaces out | Yes |
| `js/clippy-policy.js` | The budget and backoff above, clock and storage injected | Yes |
| `js/clippy-rig.js` | Pose model and paint. The `canvas-block.js` analogue | No |
| `js/clippy-agent.js` | `<clippy-agent>`: the dialog, the canvas, the state machine | No |
| `js/clippy-peel.js` | `<clippy-peel>`: the fold | No |
| `clippy.html` | The demo page | No |

Two of the six are pure functions, which is the same ratio the rest of the repo
manages and the reason there is anything to run under `node --test` at all.

### The rig

A paperclip is one wire path, two eyes, two brows. No volume, nothing to
occlude. That makes it a good fit for a small set of morph targets — rest,
lean-left, lean-right, squash, curl-up — interpolated, rather than sprite
sheets. The brows carry most of the expression.

Animations begin and end at rest pose so they compose. Frames carry weighted
probabilistic exit branches, which is what stopped the original's idles from
reading as a loop. Idle escalation on timers: a blink at about five seconds,
looking around at twenty, a set piece at ninety. Any input resets it.

`prefers-reduced-motion` has to kill the walk, the idles and the fold, and go
straight to the balloon. A character that walks across the page is exactly what
that media query exists for.

### The brain

The repo has no network dependency and should keep it. Canned responses by
default, behind an injected interface, so a model can be handed in later without
this repo ever growing a `package.json`.

## Open decisions

1. **Peel fixed to the viewport, or part of the content column.** Recommendation
   above. Decide before writing either piece.
2. **Does he walk on the content, or in front of it in his own plane.** Walking
   on it is the better idea and roughly triple the work.
3. Whether the flap is one canvas with the character, or two. Two is cleaner
   while he is behind it and worse once he is out, since the walker wants the
   whole viewport.

## Known risks

- **Seam drift** between the `clip-path` and the flap, if the fold size is
  pinned twice. Mitigated by `--clippy-peel`.
- **Standing in the air** after a reflow, if he is anchored to pixels rather
  than to a surface identity.
- **A permanent 60fps loop.** TODOS.md already carries this against `xray`:
  there is no way to paint one static effect frame, so it calls `start()` and
  never stops. A character who is standing still must not burn a core. Either
  that `paintOnce()` entry point lands first, or the rig gets its own idle
  suspension.
- **Eating clicks.** Every canvas layer is `pointer-events: none`; only the
  dialog takes input. One missing declaration makes the whole page dead in the
  corner.

## First slice (built)

Peel and emerge. No walking, no policy, no brain — the fold opens, the flap
paints, a dialog appears with static text, Esc closes it and the fold shuts.
That exercises the geometry pinning, the top-layer behaviour and the
pointer-events layering, which is where the design is most likely to be wrong.

What it settled, beyond the dialog correction above:

- **The page needs its own sheet.** Text has no background, so "behind the
  page" only means anything if the clipped content paints an opaque sheet
  (`--clippy-paper`). Without it he showed between the letters with the
  corner flat.
- **Two canvases, neither viewport-sized** (open decision 3). The flap is a
  corner-sized canvas; the paperclip is a sprite-sized one in the `behind`
  slot at z-index -1 inside an isolated host. He is literally behind the
  page and the cut reveals him.
- **He pushes.** The peel fires a `peel` event every frame with its
  progress, and his pose is a pure function of it: shoulder in the flap and
  straining at 0, standing at 1. The fold's own animation is the only loop;
  a settled corner is one static frame.
- **The seam is a unit test.** `js/clippy-geometry.js` derives the clip
  polygon and the flap triangle from one number, and
  `js/clippy-geometry.test.js` checks they share a crease.
- **`canvas-surface.js` exists.** The Clippy elements were the third consumer
  TODOS.md was waiting for. `CanvasBlock` and `CanvasControl` have not moved
  onto it yet.

## Second slice (built): walking

He walks on the content, not in front of it in his own plane (open decision
2), and the surface identity anchoring above is what made it tractable:

- **`js/clippy-surfaces.js`** is the pure half: rects in, surfaces out, and
  `planRoute()`, which is exactly as dumb as promised. Greedy toward the goal;
  hop when the gap clears and the rise is within reach; any drop is fine; and
  when nothing is reachable, one long leap, because a character who can get
  stuck is worse than one who cheats. Covered by `node --test`.
- **The peel grew a `front` layer.** He leaves the `behind` slot for it the
  moment he steps off the corner, so the same element is behind the page
  while emerging and in front of it while walking. Both layers take no input.
- **One sprite, moved by a transform.** Never a page-sized canvas, except the
  debug floor overlay, which exists only while `debug` is set.
- **Anchored to an element and a fraction.** A `ResizeObserver` on the peel
  and a `MutationObserver` on its subtree re-derive his position from the
  anchor after any reflow; if the element is gone, he re-plans from where he
  is, and the peel's bottom edge is always a floor. Verified by removing the
  row under him: he took the row that slid into its place, and when it came
  back he moved down with the row he was on.
- **Summoned mode got slower.** Fold, emerge and walk are about two seconds
  to the first todo row. The design said summoned should be fast; this is
  the cost of the joke, and reduced motion still gets the balloon at once.

## Third slice (built): when he is allowed to speak

`js/clippy-policy.js` is the budget above, verbatim, with the clock and the
storage injected so it runs under `node --test`. What building it settled:

- **Volunteered mode does not walk.** He folds the corner and speaks from
  behind it. Walking is the summoned reward; an unasked-for appearance
  should be as small as it can be, and it must not move focus. The popover
  did not guarantee that after all (see the correction above), so the agent
  restores focus itself and the harness checks it.
- **The words are page HTML.** A suggestion id names a
  `<template data-suggestion>` in the agent's light DOM, with placeholders
  filled from the signal's context. The brain scores; it does not write.
- **The page says why he stayed quiet.** `signal()` returns the verdict and
  `todo-clippy.html` prints it, so the policy is visible, not folklore.
- **Escape is ambiguous.** From anywhere on the page it dismisses a tip and
  backs it off, which punishes an Escape meant for something else. Noted in
  TODOS.md rather than solved.
