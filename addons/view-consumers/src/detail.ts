// Detail eines Verbrauchers: Status, Gerät, Priorität, Regelparameter (voltgate-form) und Slot
// `consumer.actions` für Strategien
import type { ConsumerDetail, ConsumerStatus, SettingValues } from "@voltgate/sdk/schema";
import { apiErrorText, type ViewApiError, type ViewContext } from "@voltgate/sdk/view";
import { formatValue, type FormErrors, type VoltgateForm } from "@voltgate/ui";
import { html, LitElement, nothing } from "lit";
import { settingsSchema, switchOnThreshold } from "./model.js";
import "./row.js";
import { consumerStyles } from "./styles.js";

export class ConsumerDetailView extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    consumer: { attribute: false },
    settings: { state: true },
    errors: { state: true },
    saved: { state: true },
    error: { state: true },
  };
  static override styles = consumerStyles;
  declare ctx: ViewContext;
  declare consumer: ConsumerStatus;
  declare settings: SettingValues | undefined;
  declare errors: FormErrors;
  declare saved: boolean;
  declare error: string;

  constructor() {
    super();
    this.settings = undefined;
    this.errors = {};
    this.saved = false;
    this.error = "";
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.run(async () => {
      const detail = await this.ctx.api<ConsumerDetail>(this.path());
      this.settings = detail.settings;
    });
  }

  override render() {
    const t = this.ctx.t;
    return html`<voltgate-card heading=${this.consumer.name}>
        <div class="stack">
          <view-consumers-row .ctx=${this.ctx} .consumer=${this.consumer}></view-consumers-row>
          ${this.renderInfo()} ${this.settings ? this.renderForm(this.settings) : nothing}
          ${this.renderMessages()}
          <voltgate-button @click=${this.back}>${t("view-consumers.back")}</voltgate-button>
        </div>
      </voltgate-card>
      <voltgate-slot
        name="consumer.actions"
        .props=${{ consumer: this.consumer }}
      ></voltgate-slot>`;
  }

  private renderInfo() {
    const t = this.ctx.t;
    const { device, kind, priority, learnedPower } = this.consumer;
    const learned = learnedPower === null ? "–" : this.watts(learnedPower);
    return html`<dl>
        <dt>${t("view-consumers.device")}</dt>
        <dd>${device ?? "–"}</dd>
        <dt>${t("view-consumers.kind")}</dt>
        <dd>${t(`core.control.kind.${kind}`)}</dd>
        <dt>${t("view-consumers.priority", { priority })}</dt>
        <dd>${kind === "switch" ? t("view-consumers.learned", { power: learned }) : ""}</dd>
      </dl>
      ${this.renderCircuits()}`;
  }

  /** Grenzen von Stromkreisen und Netzanschluss auf dem Pfad */
  private renderCircuits() {
    const { circuits } = this.consumer;
    if (circuits.length === 0) return nothing;
    const names = circuits.join(", ");
    return html`<p class="hint" data-testid="circuits">
      ${this.ctx.t("view-consumers.circuits", { names })}
    </p>`;
  }

  private renderForm(settings: SettingValues) {
    if (this.consumer.kind === "meter") return nothing;
    return html`<voltgate-form
        .schema=${settingsSchema(this.consumer.kind)}
        .values=${settings}
        .errors=${this.errors}
        .t=${this.ctx.t}
        @voltgate-change=${() => (this.saved = false)}
      ></voltgate-form>
      ${this.consumer.kind === "switch" ? this.renderThreshold(settings) : nothing}
      <voltgate-button variant="primary" @click=${this.save}
        >${this.ctx.t("view-consumers.save")}</voltgate-button
      >`;
  }

  /** „→ Einschalten ab 1440 W Überschuss“ */
  private renderThreshold(settings: SettingValues) {
    const threshold = switchOnThreshold(settings, this.consumer.learnedPower);
    const text =
      threshold === null
        ? this.ctx.t("view-consumers.noThreshold")
        : this.ctx.t("view-consumers.threshold", { power: this.watts(threshold) });
    return html`<p class="hint" data-testid="threshold">→ ${text}</p>`;
  }

  private renderMessages() {
    if (this.error) return html`<p class="error" role="alert">${this.error}</p>`;
    return this.saved
      ? html`<p class="success" role="status">${this.ctx.t("view-consumers.saved")}</p>`
      : nothing;
  }

  private watts(value: number): string {
    const { number, unit } = formatValue(value, "W", this.ctx.locale());
    return `${number} ${unit}`;
  }

  private readonly save = async () => {
    const form = this.renderRoot.querySelector<VoltgateForm>("voltgate-form");
    if (!form?.validate()) return;
    await this.run(async () => {
      const body = { settings: form.value };
      const detail = await this.ctx.api<ConsumerDetail>(this.path(), { method: "PUT", body });
      this.settings = detail.settings;
      this.errors = {};
      this.saved = true;
    });
  };

  private readonly back = () => {
    this.dispatchEvent(new CustomEvent("consumer-back", { bubbles: true, composed: true }));
  };

  private path(): string {
    return `/api/v1/consumers/${this.consumer.id}`;
  }

  /** Fehlergrenze; `settings-invalid` markiert die Felder */
  private async run(action: () => Promise<void>): Promise<void> {
    try {
      this.error = "";
      await action();
    } catch (err) {
      const { code, details } = err as Partial<ViewApiError>;
      if (code === "settings-invalid") this.errors = (details?.fields ?? {}) as FormErrors;
      this.error = apiErrorText(this.ctx.t, err);
    }
  }
}

customElements.define("view-consumers-detail", ConsumerDetailView);
