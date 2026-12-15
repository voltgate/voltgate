// Karte für den Slot `dashboard.card` (Test der View-Schnittstelle): Gruß aus den Settings
import type { ViewContext } from "@voltgate/sdk/view";
import { html, LitElement } from "lit";

export class HelloCard extends LitElement {
  static override properties = { ctx: { attribute: false } };
  declare ctx: ViewContext;

  override render() {
    const greeting = this.ctx.addon.settings.greeting;
    return html`<voltgate-card heading=${this.ctx.t("hello-worker.card.title")}>
      <p data-testid="hello-greeting">${typeof greeting === "string" ? greeting : ""}</p>
    </voltgate-card>`;
  }
}

customElements.define("hello-worker-card", HelloCard);
