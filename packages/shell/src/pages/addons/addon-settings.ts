// Karte „Einstellungen“ auf der Seite eines Addons: voltgate-form aus dem Settings-Schema; Fehler pro
// Feld kommen vom Formular oder vom Core
import type { AddonInfo, AddonSettings } from "@voltgate/sdk/schema";
import type { FormErrors, VoltgateForm } from "@voltgate/ui";
import { css, html, LitElement, nothing, type PropertyValues } from "lit";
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
    void this.load();
  }

  /** Anderes Addon in derselben Karte: dessen Werte laden, nie die des vorigen speichern */
  protected override willUpdate(changed: PropertyValues<this>): void {
    const previous = changed.get("addon");
    if (!previous || previous.id === this.addon.id) return;
    Object.assign(this, { data: undefined, errors: {}, saved: false });
    void this.load();
  }

  /** Eine Antwort gilt nur, solange die Karte noch dasselbe Addon zeigt */
  private load(): Promise<void> {
    return this.run(async () => {
      const path = this.path();
      const data = await api<AddonSettings>(path);
      if (path === this.path()) this.data = data;
    });
  }

  override render() {
    return html`<voltgate-card heading=${t("shell.addons.settings")} data-testid="addon-settings">
      ${this.data ? this.renderForm(this.data) : html`<p class="hint">${t("shell.loading")}</p>`}
      <div class="actions">
        <voltgate-button variant="primary" ?disabled=${!this.data} @click=${this.save}
          >${t("shell.save")}</voltgate-button
        >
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
      const path = this.path();
      const data = await api<AddonSettings>(path, { method: "PUT", body: { values: form.value } });
      if (path === this.path()) Object.assign(this, { data, errors: {}, saved: true });
    });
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
