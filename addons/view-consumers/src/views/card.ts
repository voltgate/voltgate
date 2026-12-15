// Karte für die Übersicht (`dashboard.card`): geregelte Verbraucher mit Modus und Begründung
import type { ConsumerList } from "@voltgate/sdk/schema";
import { LiveController, type ViewContext } from "@voltgate/sdk/view";
import { html, LitElement, nothing } from "lit";
import { splitConsumers } from "../model.js";
import "../row.js";
import { consumerStyles } from "../styles.js";

export class ConsumersCard extends LitElement {
  static override properties = { ctx: { attribute: false } };
  static override styles = consumerStyles;
  declare ctx: ViewContext;
  private readonly live = new LiveController<ConsumerList>(this, {
    topic: "consumers",
    ctx: () => this.ctx,
  });

  constructor() {
    super();
    this.addEventListener("consumer-select", () => this.ctx.navigate("/a/view-consumers"));
  }

  override render() {
    const consumers = this.live.value?.consumers ?? [];
    const { controlled } = splitConsumers(consumers, this.ctx.locale());
    if (controlled.length === 0) return nothing;
    return html`<voltgate-card heading=${this.ctx.t("view-consumers.cardTitle")}>
      <div class="stack">
        ${controlled.map(
          (consumer) =>
            html`<view-consumers-row .ctx=${this.ctx} .consumer=${consumer}></view-consumers-row>`,
        )}
      </div>
    </voltgate-card>`;
  }
}

customElements.define("view-consumers-card", ConsumersCard);
