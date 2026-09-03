# Demolition

A design for what happens when you press Delete on `todo.html`: a 3-2-1
countdown you can see and hear, then three explosions across the row, then the
item is gone.

**Status: built.** Both slices: the countdown, then the explosion. It lives in
`todo.html`, `js/demolition.js`, `js/demolition-overlay.js` and
`js/demolition-audio.js`, with the pure parts under `node --test`. Where the
build departs from the text below it says so inline. Before this, `todo.html`
deleted on the click, synchronously, in five lines.

## The finding

The interesting part of this is not the particles. It is that

```js
list.addEventListener('click', event => {
  const button = event.target.closest('canvas-button.delete');
  const li = button?.closest('li[data-id]');
  if (!li) return;
  const todo = todos.find(item => item.id === li.dataset.id);
  commit(remove(todos, li.dataset.id), `Deleted "${todo.text}"`);
});
```

becomes a state machine that runs for about four seconds, during which the user
can tick a box, add a todo, delete a second item, tab away, background the tab
or reload the page. Every one of those is currently impossible to hit, because
the handler above never yields.

So the countdown is not decoration on a delete. **The countdown is an undo
window, and the explosion is the receipt.** That reading is worth adopting
deliberately, because it settles most of the questions below on its own: a
second click cancels, Esc cancels, a reload cancels, and the item is not gone
until the smoke clears.

## The rule

`canvas-control.js` states the rule the whole repo keeps:

> the browser owns the semantics, we only paint

`CLIPPY.md` applies it by splitting a component into ornament and content. Same
split here, and it lands in a slightly surprising place:

| Part | What it is | How it is built |
|------|-----------|-----------------|
| The numerals 3, 2, 1 | **Content** | `#status`, which is already `aria-live="polite"` |
| The painted numerals | Ornament | Overlay canvas, `aria-hidden="true"` |
| The burning fuse | Ornament | Overlay canvas |
| The three explosions | Ornament | Overlay canvas |
| The Delete button, mid-countdown | **Content** | Its accessible name changes, because its job changed |

That last row is the one that gets forgotten. During the countdown that button
cancels rather than deletes, so `aria-label` has to say so. It is the same
correction `update()` already makes when a todo is ticked:

```js
del.setAttribute('aria-label', `Delete "${todo.text}"`);
```

A screen reader user who cannot see the numerals still needs the escape hatch,
and firing "3", "2", "1" into a polite live region a second apart is not it —
polite queues, so those three land late and on top of each other. Announce once
at the start with the instruction ("Deleting X. Press Delete again to cancel"),
once at the end. The numerals stay painted, and painted means ornament.

## The pending delete does not go in the store

`js/todo-store.js` needs no change at all, and should not get one. It is pure,
it is covered by `node --test`, and nothing about a four-second animation
belongs in it.

The pending set lives in `todo.html` (or in the overlay module) as a
`Map<id, controller>`, never in `todos`, never in `localStorage`. Consequences,
all of which are the ones you want:

- **A reload mid-countdown keeps the item.** Correct. You did not finish
  deleting it.
- **`render()` leaves the row alone.** Its cleanup loop is
  `if (!seen.has(li.dataset.id)) li.remove()`, and the id is still in `todos`
  throughout, so adding a todo mid-countdown reconciles around the exploding row
  instead of yanking it. This works by accident today; it is worth a comment so
  it does not stop working by accident later.
- **`commit()` stays synchronous.** It fires once, at the end, with the same
  `remove(todos, id)` it calls now.

The one thing the pending set has to gate is **input to a row that is already
counting down**. Both existing handlers need it:

- A tick on a pending row would run `celebrate()`, and `ricochet()` animates
  `transform` on the same `canvas-paragraph` the demolition is animating.
  Two WAAPI animations on one property, and the row jitters.
- A second click on Delete is the cancel, not a second countdown.

## The countdown

Three seconds, one numeral per second, painted centred over the row and scaling
down as it fades. Nothing surprising there.

The part that costs nothing and is worth having: **the row already has a fuse.**

```css
#list li { border-bottom: 1px solid #eee; }
```

Burn it. A bar eating along that one-pixel border from the Delete button back
toward the checkbox is the progress indicator, it is exactly where the eye
already is, and it needs no new box, no new element and no layout change.

### Drive the clock off time, not off frames

`requestAnimationFrame` does not fire in a background tab. `canvas-control.js`
already knows this and carries a `setTimeout` backstop next to every `rAF`:

```js
this.#frame = requestAnimationFrame(this.#flush);
this.#timer = setTimeout(this.#flush, 100);
```

Same discipline here, for a sharper reason. If the schedule is a frame counter,
backgrounding the tab mid-countdown suspends the delete indefinitely, and the
user comes back to a row frozen at "2". Drive the **schedule** off
`performance.now()` deltas or a `setTimeout` chain and the **painting** off
`rAF`. A backgrounded tab then finishes the delete on time and simply does not
draw the explosion, which is the right trade: nobody was watching.

## The explosion

Three bursts at random x across the row, staggered by a few tens of
milliseconds so it reads as a chain rather than one blast. Each burst is a
flash, an expanding shockwave ring, and a handful of particles under gravity.

Constrain the origins two ways: a minimum spacing between them, so three random
draws cannot stack into one, and an inset from both ends, so the containment is
legible as containment rather than as clipping.

### Containment is the whole request, and it fights you

"Contained on just that line item" means the canvas is inset to the `<li>` and
the `<li>` clips it. That needs one enabling change:

```css
#list li { position: relative; overflow: hidden; }
```

`position: relative` on a flex item does not disturb the row. `overflow: hidden`
is what does the containing.

*As built:* `clip-path: inset(0)` rather than `overflow: hidden`. Overflow
clips at the padding edge, which is one pixel above the border the fuse burns,
so the fuse would vanish with the particles. A clip-path inset clips at the
border edge and keeps it, and it makes the row neither a scroll container nor
a containing block for anything else.

But that box is roughly 30px tall and 700px wide, which is a terrible aspect
ratio for an explosion. Vertical particles clip almost immediately. Two honest
options:

1. **Accept it and bias the velocities horizontally.** More of the motion
   happens in the box you actually have, and a blast that smears sideways along
   a row is a legible thing rather than a broken thing.
2. **Grow the row for the duration.** Do not. Animating the `<li>` height
   reflows every row below it, sixty times a second, for the whole blast.

Recommendation: bias horizontal, and say so in the code comment so the next
reader knows the aspect ratio was a decision and not an oversight.

### Not through `CanvasBlock.effects`

The tempting move is to register a `detonate` effect the way `xray` does and
put it on the row's `canvas-paragraph`. Do not, for two reasons:

- **Wrong box.** The paragraph is only the middle of the row. An explosion that
  cannot reach the checkbox or the Delete button is not "across the todo line".
- **The effects pipeline erases one-shots.** TODOS.md, "A static overlay costs a
  permanent 60fps loop" (P2): `#paint` runs effects only when `time !== null`,
  and `stop()` paints with `null`, which wipes the overlay. A one-shot driven
  through the registry gets its final frame deleted by its own stop call.

A separate overlay canvas over the `<li>`, `pointer-events: none`, sidesteps
both. It also matches the layering the form controls already use.

## The sound

`todo.html` already synthesises audio with no asset to fetch, and already
creates the `AudioContext` inside a user-gesture handler so autoplay policy lets
it start:

```js
audio ??= new (window.AudioContext || window.webkitAudioContext)();
if (audio.state === 'suspended') audio.resume();
```

A click on Delete is a user gesture too, so reuse the same lazily-created
context and the same `try { } catch { }` posture: no Web Audio means no sound
and everything else still runs.

- **The ticks.** Three short blips, ~40ms, a triangle or square through a fast
  gain envelope. Rising pitch across the three reads as tension better than a
  flat metronome.
- **The bang.** White noise from an `AudioBuffer` through a lowpass whose cutoff
  sweeps down, plus a low sine thump, under a very fast attack and a ~400ms
  decay. Three of them, at the same stagger as the visual bursts.

`boing()` is currently ~35 lines inline in `todo.html`. Adding a tick and a bang
next to it puts a small synthesiser library in a page's `<script type="module">`
block, which is the point at which it should move to a file. Extracting `boing()`
along with it is a two-line diff and keeps the audio in one place.

## Where the focus goes

Currently the row is removed while focus is inside it, on the Delete button, and
focus falls to `<body>`. That is already a bug. The countdown makes it worse,
because the user has spent three seconds watching that exact spot.

Move focus deliberately when the row is removed: the next row's Delete button,
or `#new-todo` if that was the last item.

## Proposed files

Following the split the repo already uses: anything that can be pure data is
pure data, takes its environment as a parameter, and is covered by
`node --test`. `todo-store.js` takes its storage that way and `clippy-geometry.js`
takes no DOM at all; these do the same.

| File | What | Testable in Node |
|------|------|------------------|
| `js/demolition.js` | The countdown schedule, the three burst origins, particle state at time *t*. Random source injected | Yes |
| `js/demolition.test.js` | Spacing and inset invariants, schedule boundaries, no particle escaping the box after *t* | Yes |
| `js/demolition-audio.js` | Ticks and bang, `AudioContext` injected. `boing()` moves here | Partly |
| `js/demolition-overlay.js` | The canvas over the `<li>`: DPR sizing, the rAF/timeout pair, reduced motion | No |
| `todo.html` | The click handler becomes the state machine; the pending map; the two gates | — |

Injecting the random source is what makes the geometry testable at all: a seeded
generator lets a test assert that three origins are always spaced and always
inset, across a thousand draws, which is exactly the class of bug that ships
looking fine and then stacks all three bursts on one pixel in front of a reader.

## What this trips in TODOS.md

Two entries the repo already wrote down come due here.

### `canvas-surface.js` — already extracted, so compose it

TODOS.md, P3:

> DPR watching, `schedule()` with the hidden-tab backstop, bitmap sizing and the
> font shorthand builder are duplicated between `js/canvas-block.js` and
> `js/canvas-control.js`. Deliberate for now... Extract a `canvas-surface.js`
> when a third consumer appears.

That trigger fired before this design was written: the Clippy elements were the
third consumer and `js/canvas-surface.js` exists (`fit()`, `schedule()` with
the backstop, DPR watching, `snap()`, `fontOf`). `js/demolition-overlay.js`
composes it rather than carrying a fourth private copy. The two base classes
have still not been moved onto it; that remains the open P3.

### The effects `paintOnce()` gap gets routed around, not fixed

The overlay avoids `CanvasBlock.effects` entirely, so P2 stays open and gains a
second consumer that wanted a one-shot paint and could not have one. Worth
noting on the TODO itself: two features have now declined the effects registry
for the same reason.

## Open decisions

1. **Does a reload mid-countdown keep the item?** Recommendation above: yes,
   because pending state never reaches `localStorage`. The alternative — writing
   the removal immediately and animating a corpse — puts the DOM and the store
   in disagreement for four seconds, during which any `render()` deletes the row
   out from under the animation. Decide before the pending map is written.
2. **What `prefers-reduced-motion` does.** The explosion is ornament and must
   go. The countdown is functional — it is the undo window — so it should stay,
   as plain text swaps with no motion. The alternative reading is that a reduced
   motion user wants the delete to just happen. Pick one; the current
   `celebrate()` precedent keeps the sound and drops the motion, which argues
   for keeping the countdown.
3. **Concurrent countdowns.** Two rows can be counting down at once. The visuals
   are independent and fine. The audio is not: two bangs at 200ms offset is
   mush. Cap the audio to the first, or detune the second.
4. **Does the row's content react?** Today the text sits pristine while the row
   explodes around it. Fading or charring it is better and is a second animation
   on the same element the ricochet uses, so it needs the gate above to be
   correct first.

## Known risks

- **Two animations on one property.** `ricochet()` and any row animation both
  drive `transform` on the same `canvas-paragraph`. Without the pending gate, a
  tick during a countdown makes the row jitter.
- **A frozen countdown in a background tab**, if the schedule is driven by
  frames rather than by the clock.
- **A leaked rAF loop.** The overlay must cancel its frame and its timeout when
  the row is removed, when the delete is cancelled, and on `disconnectedCallback`.
  Four seconds is short enough that a leak here survives review and shows up as
  a warm laptop.
- **Eating clicks.** `pointer-events: none` on the overlay canvas, same as every
  other canvas in the repo. One missing declaration makes the row's Delete
  button unclickable for exactly the window in which it needs to be clickable.
- **`overflow: hidden` on the row.** It is what does the containing, and it will
  also clip anything else that ever wants to escape a row. Nothing does today.

## First slice

Countdown only. No explosion, no new sound beyond the three ticks.

The click starts a three-second countdown, the numerals paint, the border burns,
`#status` announces once, the Delete button's `aria-label` flips to cancel, a
second click cancels, and the item is removed at zero with focus moved
deliberately.

That exercises the state machine, the pending map, the two input gates, the
clock-versus-frames decision and the focus move — which is where this design is
most likely to be wrong. The explosion is the easy half and it lands on a
foundation that has already been proven not to jitter.
