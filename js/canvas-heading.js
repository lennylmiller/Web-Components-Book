import { CanvasBlock } from './canvas-block.js';

/**
 * <canvas-heading level="2">Heading 2</canvas-heading>
 *
 * A drop-in replacement for a real <h1>-<h6>, painted into a canvas. Everything
 * about the box comes from a hidden heading of the same level; see CanvasBlock.
 */
class CanvasHeading extends CanvasBlock {
  static observedAttributes = ['level', 'effect'];

  get probeTag() {
    const level = Math.min(6, Math.max(1, Number(this.getAttribute('level')) || 2));
    return `h${level}`;
  }

  applySemantics() {
    if (!this.hasAttribute('role')) this.setAttribute('role', 'heading');
    this.setAttribute('aria-level', this.probeTag.slice(1));
  }

  attributeChangedCallback(name, before, after) {
    if (name === 'level' && before !== after) {
      this.rebuildProbe();
      if (this.isConnected) this.applySemantics();
    }
    super.attributeChangedCallback(name, before, after);
  }
}

customElements.define('canvas-heading', CanvasHeading);

export { CanvasHeading, CanvasBlock };
