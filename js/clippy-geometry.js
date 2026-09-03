/**
 * The corner peel as numbers. Pure data, no DOM, covered by node --test.
 *
 * Two things consume the fold size: a clip-path on the page content, which
 * cuts the corner off, and a canvas over the cut, which paints the folded-back
 * flap. If those two ever disagree the seam shows. Both are derived here from
 * the same number so that they cannot.
 *
 * Coordinates are in the flap canvas's own space: a `side` px square whose
 * top-right corner is the page's top-right corner. `peel` is how far the fold
 * has come along each edge; 0 is a flat page.
 */

export const PEEL_VAR = '--clippy-peel';

/** The polygon that cuts the top-right corner off, with the fold read from a custom property. */
export const clipPathFromVar = (name = PEEL_VAR) =>
  `polygon(0 0, calc(100% - var(${name})) 0, 100% var(${name}), 100% 100%, 0 100%)`;

/** The same polygon with the fold as a number, for the canvas and the tests. */
export const clipPathFor = peel =>
  `polygon(0 0, calc(100% - ${peel}px) 0, 100% ${peel}px, 100% 100%, 0 100%)`;

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/**
 * Everything the peel needs at one fold size.
 *
 *   fold  the crease, from the top edge to the right edge
 *   cut   the triangle removed from the page (what shows through)
 *   flap  the triangle the folded corner covers: `cut` mirrored across `fold`
 */
export function peelGeometry(peel, side) {
  const p = clamp(Number(peel) || 0, 0, side);
  return {
    peel: p,
    side,
    clipPath: clipPathFor(p),
    fold: [[side - p, 0], [side, p]],
    cut: [[side - p, 0], [side, 0], [side, p]],
    flap: [[side - p, 0], [side, p], [side - p, p]],
  };
}

/** Reflect a point across the line through a and b. */
export function reflect([x, y], [[ax, ay], [bx, by]]) {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy || 1;
  const t = ((x - ax) * dx + (y - ay) * dy) / len;
  const px = ax + t * dx;
  const py = ay + t * dy;
  return [2 * px - x, 2 * py - y];
}

const TERM = /^(?:(0)|calc\(\s*100%\s*-\s*(-?[\d.]+)px\s*\)|(-?[\d.]+)%|(-?[\d.]+)px)$/;

const resolve = (term, extent) => {
  const m = TERM.exec(term.trim());
  if (!m) throw new Error(`unreadable polygon term: ${term}`);
  if (m[1] != null) return 0;
  if (m[2] != null) return extent - Number(m[2]);
  if (m[3] != null) return (Number(m[3]) / 100) * extent;
  return Number(m[4]);
};

/**
 * The vertices a polygon() resolves to on a box of the given size. Only the
 * three forms this module emits are understood; anything else throws, so a
 * test cannot pass on a string it did not actually read.
 */
export function clipVertices(clipPath, width, height) {
  const inner = /^polygon\((.*)\)$/s.exec(clipPath.trim())?.[1];
  if (inner == null) throw new Error(`not a polygon(): ${clipPath}`);
  return inner.split(',').map(pair => {
    const terms = pair.trim().match(/calc\([^)]*\)|\S+/g) ?? [];
    if (terms.length !== 2) throw new Error(`bad vertex: ${pair}`);
    return [resolve(terms[0], width), resolve(terms[1], height)];
  });
}
