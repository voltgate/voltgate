// Karte mit `requires: ["tariff.prices@1"]`: erscheint nur, wenn die Anlage Strompreise hat
import { html, LitElement } from "lit";

export class HelloMissing extends LitElement {
  override render() {
    return html`<voltgate-card heading="hello-worker-missing"></voltgate-card>`;
  }
}

customElements.define("hello-worker-missing", HelloMissing);
