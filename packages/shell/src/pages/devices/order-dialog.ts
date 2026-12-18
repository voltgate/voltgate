// Dialog „Reihenfolge der geregelten Verbraucher“: sortierbare Liste (Nummer, Icon, Name) und
// „Übernehmen“ (`PUT /api/v1/consumers/order`); meldet `voltgate-close`
import type { ConsumerList, ConsumerStatus } from "@voltgate/sdk/schema";
import type { ReorderDetail } from "@voltgate/ui";
import { css, html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import { cardStyles } from "../../card-styles.js";
import { guarded } from "../../errors.js";
import { t } from "../../store.js";
import { pageStyles } from "../../styles.js";

/** Geregelte Verbraucher nach Priorität */
export function controlledConsumers(consumers: readonly ConsumerStatus[]): ConsumerStatus[] {
  return consumers.filter((each) => each.kind !== "meter").sort((a, b) => a.priority - b.priority);
}

export class OrderDialog extends LitElement {
  static override properties = {
    consumers: { attribute: false },
    open: { type: Boolean },
    order: { state: true },
    error: { state: true },
  };
  static override styles = [
    pageStyles,
    cardStyles,
    css`
      .nr {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex: none;
        width: 24px;
        height: 24px;
        border-radius: 50%;
        background: var(--voltgate-color-tint-primary);
        color: var(--voltgate-color-primary);
        font-weight: 700;
      }
    `,
  ];
  declare consumers: ConsumerStatus[];
  declare open: boolean;
  /** IDs in der gewählten Reihenfolge */
  declare order: string[];
  declare error: string;
  private wasOpen = false;

  constructor() {
    super();
    Object.assign(this, { consumers: [], open: false, order: [], error: "" });
  }

  protected override willUpdate(): void {
    if (this.open && !this.wasOpen) {
      this.order = controlledConsumers(this.consumers).map((each) => each.id);
      this.error = "";
    }
    this.wasOpen = this.open;
  }

  override render() {
    if (!this.open) return nothing;
    return html`<voltgate-dialog
      open
      width="460"
      heading=${t("shell.devices.orderTitle")}
      @voltgate-close=${this.close}
    >
      <p class="hint">${t("shell.devices.orderHint")}</p>
      ${
        this.order.length === 0
          ? html`<p class="muted">${t("shell.devices.orderEmpty")}</p>`
          : this.renderList()
      }
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      <voltgate-button slot="actions" variant="primary" @click=${this.apply}
        >${t("shell.devices.apply")}</voltgate-button
      >
    </voltgate-dialog>`;
  }

  private renderList() {
    const byId = new Map(this.consumers.map((each) => [each.id, each]));
    return html`<voltgate-sortable-list
      data-testid="order-list"
      handle-label=${t("shell.strategies.move")}
      .items=${this.order}
      .keyOf=${(id: string) => id}
      .renderItem=${(id: string) =>
        html`<div class="li" data-consumer=${id}>
          <span class="nr">${this.order.indexOf(id) + 1}</span>
          <span class="t">${byId.get(id)?.name ?? id}</span>
        </div>`}
      @voltgate-reorder=${(e: CustomEvent<ReorderDetail>) => (this.order = e.detail.order)}
    ></voltgate-sortable-list>`;
  }

  private readonly apply = () =>
    guarded(this, async () => {
      await api<ConsumerList>("/api/v1/consumers/order", {
        method: "PUT",
        body: { order: this.order },
      });
      this.close();
    });

  private readonly close = () => {
    this.dispatchEvent(new CustomEvent("voltgate-close"));
  };
}

customElements.define("voltgate-order-dialog", OrderDialog);
