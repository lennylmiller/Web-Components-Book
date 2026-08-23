class MyElement extends HTMLElement {
  constructor() {
    super();
		// Element created
  }
	connectedCallback() {
		this.innerHTML = '<h1>Hello Web Component</h1>';
		// Called when the element is added to the document
  }
  disconnectedCallback() {
		// Called when the element is removed from the document:w
  }
}

customElements.define('my-element', MyElement);			