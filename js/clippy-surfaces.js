/**
 * Where Clippy can stand, and how he gets from one place to another. Pure
 * data: rects in, surfaces out, a route between them. No DOM, so this runs
 * under node --test; the element hands in getBoundingClientRect() results.
 *
 * A surface is the top edge of a block-level element: a floor, for free. He
 * walks along one, hops to the next when the gap clears, drops when the next
 * one is lower, and takes a single long leap when nothing is reachable —
 * because a character who can get stuck is worse than one who cheats.
 *
 * Pathfinding stays dumb on purpose: greedy toward the goal, no A*.
 */

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/**
 * Rects to surfaces. A rect is { id, left, top, width, height } plus anything
 * else the caller wants back (an element, say), which is carried through
 * untouched. Surfaces narrower than `minWidth` are dropped: he cannot stand
 * on a ledge thinner than his feet.
 */
export function surfacesFrom(rects, { minWidth = 0 } = {}) {
  return rects
    .filter(rect => rect.width >= minWidth && Number.isFinite(rect.top))
    .map(({ id, left, top, width, height, ...rest }) => ({
      ...rest, id, left, right: left + width, top,
    }))
    .sort((a, b) => a.top - b.top || a.left - b.left);
}

/** The nearest surface under a point: the floor he would fall onto. */
export function floorBelow(surfaces, x, y) {
  let best = null;
  for (const s of surfaces) {
    if (x < s.left || x > s.right || s.top < y) continue;
    if (!best || s.top < best.top) best = s;
  }
  return best;
}

/**
 * A route from `start` to `goal`, as steps the animator plays in order.
 *
 *   start  { x, y, on? }   where he is; `on` is the surface id he stands on
 *   goal   { on, x }       the surface to end on, and where along it
 *
 * Steps are { type, to: { x, y }, on } with type one of walk, hop, drop,
 * fall, leap. `on` is the surface he is on when the step ends.
 *
 * Options: `hop` is how far he can jump, across or up; `inset` keeps a landing
 * that far inside an edge so he never teeters.
 */
export function planRoute(start, goal, surfaces, { hop = 120, inset = 10 } = {}) {
  const byId = new Map(surfaces.map(s => [s.id, s]));
  const goalS = byId.get(goal.on);
  if (!goalS) throw new Error(`no surface ${String(goal.on)}`);
  const goalX = clamp(goal.x, goalS.left, goalS.right);

  const steps = [];
  let x = start.x;
  let y = start.y;
  let on = start.on != null ? byId.get(start.on) : null;

  // Inside a span, but a little in from either end.
  const settle = (s, wanted) => {
    const pad = s.right - s.left > inset * 2 ? inset : 0;
    return clamp(wanted, s.left + pad, s.right - pad);
  };

  if (!on) {
    const floor = floorBelow(surfaces, x, y);
    if (!floor) {
      steps.push({ type: 'leap', to: { x: goalX, y: goalS.top }, on: goalS.id });
      return steps;
    }
    steps.push({ type: 'fall', to: { x, y: floor.top }, on: floor.id });
    on = floor;
    y = floor.top;
  }

  const visited = new Set();
  while (on.id !== goalS.id && steps.length < 32) {
    visited.add(on.id);

    let next = null;
    let nextScore = Infinity;
    for (const s of surfaces) {
      if (s.id === on.id || visited.has(s.id)) continue;
      const gap = Math.max(0, s.left - on.right, on.left - s.right);
      const rise = on.top - s.top;                 // positive: s is higher
      if (gap > hop || rise > hop * 0.8) continue;  // any drop is fine
      const score = Math.abs(clamp(goalX, s.left, s.right) - goalX) +
                    Math.abs(s.top - goalS.top) + gap * 0.5;
      if (score < nextScore) { next = s; nextScore = score; }
    }

    if (!next) {
      const edge = settle(on, goalX);
      if (edge !== x) steps.push({ type: 'walk', to: { x: edge, y }, on: on.id });
      steps.push({ type: 'leap', to: { x: goalX, y: goalS.top }, on: goalS.id });
      return steps;
    }

    // Take off from the edge of this surface nearest the next one, or from
    // inside the overlap if they share some x; land just inside the far side.
    let takeoff;
    let land;
    if (next.left > on.right) {
      takeoff = settle(on, on.right);
      land = settle(next, next.left);
    } else if (next.right < on.left) {
      takeoff = settle(on, on.left);
      land = settle(next, next.right);
    } else {
      const lo = Math.max(on.left, next.left);
      const hi = Math.min(on.right, next.right);
      takeoff = land = clamp(goalX, lo, hi);
      takeoff = settle(on, takeoff);
      land = settle(next, land);
    }
    if (takeoff !== x) steps.push({ type: 'walk', to: { x: takeoff, y }, on: on.id });
    const type = next.top > on.top ? 'drop' : 'hop';
    steps.push({ type, to: { x: land, y: next.top }, on: next.id });
    x = land;
    y = next.top;
    on = next;
  }

  const finalX = settle(goalS, goalX);
  if (finalX !== x || on.id !== goalS.id) {
    steps.push({ type: 'walk', to: { x: finalX, y: goalS.top }, on: goalS.id });
  }
  return steps;
}
