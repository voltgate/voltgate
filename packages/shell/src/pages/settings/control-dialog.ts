// Dialog „Regelung bearbeiten“: Formular aus `CONTROL_FORM_SCHEMA`, Speichern über
// `PUT /api/v1/control/settings` (nur die Felder des Formulars; der Schattenbetrieb bleibt, wie er ist)
import {
  CONTROL_SETTINGS_SCHEMA,
  type ControlSettings,
  type SettingsSchema,
} from "@voltgate/sdk/schema";
import type { FormErrors, VoltgateForm } from "@voltgate/ui";
import { html, LitElement, nothing } from "lit";
import { api, ApiError } from "../../api.js";
import { errorText } from "../../errors.js";
import { StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";

/** Alles außer dem Schattenbetrieb; der hat auf der Karte den Schalter mit Bestätigung */
const CONTROL_FORM_SCHEMA: SettingsSchema = {
  fields: CONTROL_SETTINGS_SCHEMA.fields.filter((field) => field.key !== "dryRun"),
};

export class ControlDialog extends LitElement {
  static override properties = {
    open: { type: Boolean },
    settings: { attribute: false },
    errors: { state: true },
    error: { state: true },
  };
  static override styles = pageStyles;
  declare open: boolean;
  declare settings: ControlSettings | undefined;
  declare errors: FormErrors;
  declare error: string;

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, { open: false, settings: undefined, errors: {}, error: "" });
  }

  override render() {
    return html`<voltgate-dialog
      ?open=${this.open}
      width="520"
      heading=${t("shell.control.editTitle")}
      @voltgate-close=${this.close}
    >
      ${this.open && this.settings ? this.renderForm(this.settings) : nothing}
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      <voltgate-button slot="actions" @click=${this.close}>${t("shell.cancel")}</voltgate-button>
      <voltgate-button slot="actions" variant="primary" @click=${this.save}
        >${t("shell.save")}</voltgate-button
      >
    </voltgate-dialog>`;
  }

  /** Ohne `dryRun`: Das Formular prüft wie der Core und kennt nur seine Felder */
  private renderForm(settings: ControlSettings) {
    const values = Object.fromEntries(Object.entries(settings).filter(([key]) => key !== "dryRun"));
    return html`<voltgate-form
      .schema=${CONTROL_FORM_SCHEMA}
      .values=${values}
      .errors=${this.errors}
      .t=${(key: string, params?: Record<string, string | number>) => t(key, params)}
    ></voltgate-form>`;
  }

  private readonly close = () => {
    Object.assign(this, { errors: {}, error: "" });
    this.dispatchEvent(new CustomEvent("voltgate-close", { bubbles: true, composed: true }));
  };

  /** Fehlergrenze: `settings-invalid` markiert die Felder, sonst die Meldung im Dialog */
  private readonly save = async () => {
    const form = this.renderRoot.querySelector<VoltgateForm>("voltgate-form");
    if (!form?.validate()) return;
    try {
      const body = form.value;
      const saved = await api<ControlSettings>("/api/v1/control/settings", { method: "PUT", body });
      Object.assign(this, { errors: {}, error: "" });
      this.dispatchEvent(new CustomEvent("saved", { detail: saved }));
    } catch (err) {
      if (err instanceof ApiError && err.code === "settings-invalid")
        this.errors = (err.details.fields ?? {}) as FormErrors;
      this.error = errorText(err);
    }
  };
}

customElements.define("voltgate-control-dialog", ControlDialog);
