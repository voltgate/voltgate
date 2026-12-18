// Karte „Historie“ der System-Einstellungen (Schreibintervall, Aufbewahrung); gespeichert werden nur
// diese Felder. Standort und Zeitzone stehen unter „Haus › Standort“.
import {
  SYSTEM_SETTINGS_SCHEMA,
  type SettingsSchema,
  type SystemSettings,
} from "@voltgate/sdk/schema";
import type { FormErrors, VoltgateForm } from "@voltgate/ui";
import { css, html, LitElement, nothing } from "lit";
import { api, ApiError } from "../../api.js";
import { errorText } from "../../errors.js";
import { StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";

/** Felder der Gruppe `history` ohne Gruppenrahmen (die Karte trägt den Titel) */
export function historySchema(): SettingsSchema {
  const fields = SYSTEM_SETTINGS_SCHEMA.fields.filter((field) => field.group === "history");
  return { fields: fields.map(({ group: _group, ...field }) => field) };
}

export class SystemSettingsCard extends LitElement {
  static override properties = {
    settings: { state: true },
    errors: { state: true },
    saved: { state: true },
    error: { state: true },
  };
  static override styles = [
    pageStyles,
    css`
      .actions {
        margin-top: var(--voltgate-space-4);
      }
    `,
  ];
  declare settings: SystemSettings | undefined;
  declare errors: FormErrors;
  declare saved: boolean;
  declare error: string;

  constructor() {
    super();
    new StoreController(this);
    this.settings = undefined;
    this.errors = {};
    this.saved = false;
    this.error = "";
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.run(async () => {
      this.settings = await api<SystemSettings>("/api/v1/settings/system");
    });
  }

  override render() {
    return html`<voltgate-card
      heading=${t("core.system.group.history")}
      data-testid="system-history"
    >
      ${this.settings ? this.renderForm(this.settings) : html`<p class="hint">${t("shell.loading")}</p>`}
      <div class="actions">
        <voltgate-button variant="primary" size="sm" ?disabled=${!this.settings} @click=${this.save}
          >${t("shell.save")}</voltgate-button
        >
      </div>
      ${this.saved ? html`<p class="success" role="status">${t("shell.system.saved")}</p>` : nothing}
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
    </voltgate-card>`;
  }

  private renderForm(settings: SystemSettings) {
    return html`<voltgate-form
      .schema=${historySchema()}
      .values=${{ ...settings }}
      .errors=${this.errors}
      .t=${(key: string, params?: Record<string, string | number>) => t(key, params)}
      @voltgate-change=${() => (this.saved = false)}
    ></voltgate-form>`;
  }

  /** Nur die Felder der Gruppe; leere Felder löschen den Wert (`null`, z. B. den Standort) */
  private readonly save = async () => {
    const form = this.renderRoot.querySelector<VoltgateForm>("voltgate-form");
    if (!form?.validate()) return;
    const empty = historySchema().fields.map((field): [string, null] => [field.key, null]);
    const body: Record<string, unknown> = { ...Object.fromEntries(empty), ...form.value };
    await this.run(async () => {
      this.settings = await api<SystemSettings>("/api/v1/settings/system", { method: "PUT", body });
      this.errors = {};
      this.saved = true;
    });
  };

  /** Fehlergrenze; `settings-invalid` markiert die Felder */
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

customElements.define("voltgate-system-settings-card", SystemSettingsCard);
