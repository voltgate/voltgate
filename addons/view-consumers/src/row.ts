// Eine Zeile pro Verbraucher: Name, Werte, Modus-Umschalter und Begründung der Regelung
import type { ConsumerMode, ConsumerStatus } from "@voltgate/sdk/schema";
import { apiErrorText, type ViewContext } from "@voltgate/sdk/view";
import { formatValue } from "@voltgate/ui";
import { html, LitElement, nothing } from "lit";
import { directiveText, manualText, modeOptions, reasonText, rowsOf, type Row } from "./model.js";
import { consumerStyles } from "./styles.js";

export class ConsumerRow extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    consumer: { attribute: false },
    error: { state: true },
  };
  static override styles = consumerStyles;
  declare ctx: ViewContext;
  declare consumer: ConsumerStatus;
  declare error: string;

  constructor() {
    super();
    this.error = "";
  }

  override render() {
    const { consumer } = this;
    const controlled = consumer.kind !== "meter";
    return html`<div class="stack" data-consumer=${consumer.id}>
      <div class="head">
        <button class="name grow" @click=${this.select}>${consumer.name}</button>
        ${consumer.reachable ? nothing : this.renderUnreachable()}
        <span class="values">${rowsOf(consumer).map((row) => this.renderValue(row))}</span>
        ${controlled ? this.renderMode() : nothing}
      </div>
      ${controlled ? this.renderReason() : nothing} ${this.renderManual()}
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
    </div>`;
  }

  private renderUnreachable() {
    return html`<voltgate-badge variant="warning" data-testid="unreachable"
      >${this.ctx.t("view-consumers.unreachable")}</voltgate-badge
    >`;
  }

  private renderReason() {
    const directive = directiveText(this.consumer, this.ctx.t, this.ctx.locale());
    return html`<p class="reason" data-testid="reason">${reasonText(this.consumer, this.ctx.t)}</p>
      ${
        directive === null
          ? nothing
          : html`<p class="hint" data-testid="directive">${directive}</p>`
      }`;
  }

  /** „An (Handschaltung) · zurück zu Smart um 00:00“ mit „Jetzt Smart“ */
  private renderManual() {
    const text = manualText(this.consumer, this.ctx.t, this.ctx.locale());
    if (text === null) return nothing;
    return html`<p class="manual" data-testid="manual">
      <span>${text}</span>
      <voltgate-button @click=${() => void this.setMode("smart")}
        >${this.ctx.t("view-consumers.toSmart")}</voltgate-button
      >
    </p>`;
  }

  private renderValue(row: Row) {
    const { number, unit } = formatValue(row.value, row.unit, this.ctx.locale());
    const label = this.ctx.t(`view-consumers.row.${row.key}`);
    return html`<span data-key=${row.key} title=${label}>${number} ${unit}</span>`;
  }

  private renderMode() {
    const label = this.ctx.t("view-consumers.mode", { name: this.consumer.name });
    return html`<voltgate-mode-switch
      label=${label}
      .options=${modeOptions(this.ctx.t)}
      .value=${this.consumer.mode}
      @voltgate-change=${this.onMode}
    ></voltgate-mode-switch>`;
  }

  private readonly select = () => {
    const detail = { id: this.consumer.id };
    this.dispatchEvent(
      new CustomEvent("consumer-select", { detail, bubbles: true, composed: true }),
    );
  };

  private readonly onMode = (event: CustomEvent<{ value: string }>) =>
    this.setMode(event.detail.value as ConsumerMode);

  /** Fehlergrenze: Modus setzen, wirkt im nächsten Zyklus und beendet eine Handschaltung */
  private async setMode(mode: ConsumerMode): Promise<void> {
    try {
      this.error = "";
      await this.ctx.api(`/api/v1/consumers/${this.consumer.id}/mode`, {
        method: "PUT",
        body: { mode },
      });
    } catch (err) {
      this.error = apiErrorText(this.ctx.t, err);
    }
  }
}

customElements.define("view-consumers-row", ConsumerRow);
