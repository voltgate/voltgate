// Seite „Verbraucher“: geregelte Verbraucher nach Priorität (Drag-and-Drop), nur gemessene
// darunter; ein Klick auf den Namen öffnet das Detail
import type { ConsumerList, ConsumerStatus } from "@voltgate/sdk/schema";
import { apiErrorText, LiveController, type ViewContext } from "@voltgate/sdk/view";
import type { ReorderDetail } from "@voltgate/ui";
import { html, LitElement, nothing } from "lit";
import "../detail.js";
import { splitConsumers } from "../model.js";
import "../row.js";
import { consumerStyles } from "../styles.js";

export class ConsumersPage extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    selected: { state: true },
    error: { state: true },
  };
  static override styles = consumerStyles;
  declare ctx: ViewContext;
  declare selected: string | null;
  declare error: string;
  private readonly live = new LiveController<ConsumerList>(this, {
    topic: "consumers",
    ctx: () => this.ctx,
  });

  constructor() {
    super();
    this.selected = null;
    this.error = "";
    this.addEventListener("consumer-select", (event) => {
      this.selected = (event as CustomEvent<{ id: string }>).detail.id;
    });
    this.addEventListener("consumer-back", () => (this.selected = null));
  }

  private offEnv: (() => void) | undefined;

  override connectedCallback(): void {
    super.connectedCallback();
    this.offEnv = this.ctx.onEnvChange(() => this.requestUpdate());
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.offEnv?.();
  }

  override render() {
    const list = this.live.value;
    const selected = list?.consumers.find((consumer) => consumer.id === this.selected);
    return html`<voltgate-page-header
        heading=${this.ctx.t("view-consumers.title")}
        theme=${this.ctx.theme()}
      ></voltgate-page-header>
      ${selected ? this.renderDetail(selected) : this.renderList(list)}`;
  }

  private renderDetail(consumer: ConsumerStatus) {
    return html`<view-consumers-detail
      .ctx=${this.ctx}
      .consumer=${consumer}
    ></view-consumers-detail>`;
  }

  private renderList(list: ConsumerList | undefined) {
    return html`<div class="stack">
      ${
        list?.dryRun
          ? html`<voltgate-banner variant="warning"
              >${this.ctx.t("view-consumers.dryRun")}</voltgate-banner
            >`
          : nothing
      }
      ${list ? this.renderLists(list.consumers) : nothing}
    </div>`;
  }

  private renderLists(consumers: ConsumerStatus[]) {
    const t = this.ctx.t;
    if (consumers.length === 0) return this.renderEmpty();
    const { controlled, measured } = splitConsumers(consumers, this.ctx.locale());
    return html`<voltgate-card heading=${t("view-consumers.controlled")}>
        ${this.renderSortable(controlled)}
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      </voltgate-card>
      ${
        measured.length > 0
          ? html`<voltgate-card heading=${t("view-consumers.measured")}>
              <div class="stack">${measured.map((c) => this.renderRow(c))}</div>
            </voltgate-card>`
          : nothing
      }`;
  }

  private renderSortable(controlled: ConsumerStatus[]) {
    return html`<voltgate-sortable-list
      handle-label=${this.ctx.t("view-consumers.move")}
      .items=${controlled}
      .keyOf=${(consumer: ConsumerStatus) => consumer.id}
      .renderItem=${(consumer: ConsumerStatus) => this.renderRow(consumer)}
      @voltgate-reorder=${this.onReorder}
    ></voltgate-sortable-list>`;
  }

  private renderRow(consumer: ConsumerStatus) {
    return html`<view-consumers-row .ctx=${this.ctx} .consumer=${consumer}></view-consumers-row>`;
  }

  private renderEmpty() {
    return html`<voltgate-card heading=${this.ctx.t("view-consumers.title")}>
      <p class="hint" data-testid="no-consumers">${this.ctx.t("view-consumers.empty")}</p>
      <voltgate-button @click=${() => this.ctx.navigate("/a/view-site")}
        >${this.ctx.t("view-consumers.setupSite")}</voltgate-button
      >
    </voltgate-card>`;
  }

  /** Fehlergrenze: neue Prioritäten speichern; die Liste folgt über WS */
  private readonly onReorder = async (event: CustomEvent<ReorderDetail>) => {
    try {
      this.error = "";
      await this.ctx.api("/api/v1/consumers/order", {
        method: "PUT",
        body: { order: event.detail.order },
      });
    } catch (err) {
      this.error = apiErrorText(this.ctx.t, err);
    }
  };
}

customElements.define("view-consumers-page", ConsumersPage);
