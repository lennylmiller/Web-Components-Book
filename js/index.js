class MyElement extends HTMLElement {
  // The set of landmarks this component knows how to introduce itself in.
  static REGIONS = 'header, footer, main, nav, aside, section, article';

  constructor() {
    super();
    // Element created. Do NOT read parents, children, or attributes here --
    // the element may not be in the document yet.
  }

  connectedCallback() {
    // We are in the document now, so ancestors are real.
    // closest() walks up from `this`, so nesting inside wrappers still works.
    const region = this.closest(MyElement.REGIONS) ?? this.ownerDocument.body;

    // localName is already lowercase; tagName would give "HEADER".
    const name = region.localName;
    const label = name.charAt(0).toUpperCase() + name.slice(1);

    this.innerHTML = `<h1>Hello ${label} Component</h1>`;
  }

  disconnectedCallback() {
    // Called when the element is removed from the document
  }
}

customElements.define('my-element', MyElement);
