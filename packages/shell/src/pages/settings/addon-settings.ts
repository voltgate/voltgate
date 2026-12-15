// Settings eines Addons als voltgate-form; Fehler pro Feld kommen vom Formular oder vom Core
import type { AddonInfo, AddonSettings } from "@voltgate/sdk/schema";
import type { FormErrors, VoltgateForm } from "@voltgate/ui";
import { css, html, LitElement, nothing } from "lit";
import { api, ApiError } from "../../api.js";
import { errorText } from "../../errors.js";
import { StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";

export class AddonSettingsElement extends LitElement {
  static override properties = {
    addon: { attribute: false },
    data: { state: true },
    errors: { state: true },
    saved: { state: true },
    error: { state: true },
  };
  static override styles = [
    pageStyles,
    css`
      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: var(--voltgate-space-2);
        margin-top: var(--voltgate-space-4);
      }
    `,
  ];
  declare addon: AddonInfo;
  declare data: AddonSettings | undefined;
  declare errors: FormErrors;
  declare saved: boolean;
  declare error: string;

  constructor() {
    super();
    new StoreController(this);
    this.data = undefined;
    this.errors = {};
    this.saved = false;
    this.error = "";
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.run(async () => {
      this.data = await api<AddonSettings>(this.path());
    });
  }

  override render() {
    return html`<voltgate-card
      heading=${t("shell.addons.settingsOf", { name: t(this.addon.name) })}
    >
      ${this.data ? this.renderForm(this.data) : html`<p class="hint">${t("shell.loading")}</p>`}
      <div class="actions">
        <voltgate-button variant="primary" ?disabled=${!this.data} @click=${this.save}
          >${t("shell.save")}</voltgate-button
        >
        <voltgate-button @click=${this.close}>${t("shell.back")}</voltgate-button>
      </div>
      ${this.saved ? html`<p class="success" role="status">${t("shell.addons.saved")}</p>` : nothing}
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
    </voltgate-card>`;
  }

  private renderForm(data: AddonSettings) {
    return html`<voltgate-form
      .schema=${data.schema}
      .values=${data.values}
      .errors=${this.errors}
      .t=${(key: string, params?: Record<string, string | number>) => t(key, params)}
      @voltgate-change=${() => (this.saved = false)}
    ></voltgate-form>`;
  }

  private async save(): Promise<void> {
    const form = this.renderRoot.querySelector<VoltgateForm>("voltgate-form");
    if (!form?.validate()) return;
    await this.run(async () => {
      const body = { values: form.value };
      this.data = await api<AddonSettings>(this.path(), { method: "PUT", body });
      this.errors = {};
      this.saved = true;
    });
  }

  private close(): void {
    this.dispatchEvent(new CustomEvent("close", { bubbles: true, composed: true }));
  }

  private path(): string {
    return `/api/v1/addons/${this.addon.id}/settings`;
  }

  /** Fehlergrenze der Aktionen; `settings-invalid` markiert die Felder im Formular */
  private async run(action: () => Promise<void>): Promise<void> {
    try {
      this.error = "";
      await action();
    } catch (err) {
      if (err instanceof ApiError && err.code === "settings-invalid")
        this.errors = (err.details.fields ?? {}) as FormErrors;
      this.error = errorText(err);
    }
  }
}

customElements.define("voltgate-addon-settings", AddonSettingsElement);
