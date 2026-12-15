// Einstellungen → Regelung: Takt, dry-run (mit Banner), Reserve, Zustand des Zyklus, Link zum Log
import {
  CONTROL_SETTINGS_SCHEMA,
  type ControlSettings,
  type SystemHealth,
} from "@voltgate/sdk/schema";
import type { FormErrors, VoltgateForm } from "@voltgate/ui";
import { css, html, LitElement, nothing } from "lit";
import { api, ApiError } from "../../api.js";
import { errorText } from "../../errors.js";
import { RouteController } from "../../router.js";
import { StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import "./decision-log.js";
import "./strategy-order.js";

export const DECISIONS_PATH = "/settings/control/decisions";

export class ControlSettingsPage extends LitElement {
  static override properties = {
    settings: { state: true },
    health: { state: true },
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
        align-items: center;
        gap: var(--voltgate-space-3);
        margin-top: var(--voltgate-space-4);
      }
    `,
  ];
  declare settings: ControlSettings | undefined;
  declare health: SystemHealth | undefined;
  declare errors: FormErrors;
  declare saved: boolean;
  declare error: string;
  private readonly route = new RouteController(this);

  constructor() {
    super();
    new StoreController(this);
    this.settings = undefined;
    this.health = undefined;
    this.errors = {};
    this.saved = false;
    this.error = "";
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.run(() => this.load());
  }

  override render() {
    if (this.route.path === DECISIONS_PATH)
      return html`<voltgate-decision-log></voltgate-decision-log>`;
    return html`<div class="stack">
      ${
        this.settings?.dryRun
          ? html`<voltgate-banner variant="warning" data-testid="dry-run-banner"
              >${t("shell.control.dryRunActive")}</voltgate-banner
            >`
          : nothing
      }
      <voltgate-card heading=${t("shell.control.title")}>
        ${this.settings ? this.renderForm(this.settings) : html`<p class="hint">${t("shell.loading")}</p>`}
        ${this.renderActions()}
      </voltgate-card>
      <voltgate-strategy-order></voltgate-strategy-order>
      ${this.renderHealth()}
    </div>`;
  }

  private renderForm(settings: ControlSettings) {
    return html`<voltgate-form
      .schema=${CONTROL_SETTINGS_SCHEMA}
      .values=${{ ...settings }}
      .errors=${this.errors}
      .t=${(key: string, params?: Record<string, string | number>) => t(key, params)}
      @voltgate-change=${() => (this.saved = false)}
    ></voltgate-form>`;
  }

  private renderActions() {
    return html`<div class="actions">
        <voltgate-button variant="primary" ?disabled=${!this.settings} @click=${this.save}
          >${t("shell.save")}</voltgate-button
        >
        <a href="#${DECISIONS_PATH}">${t("shell.control.decisions")}</a>
      </div>
      ${this.saved ? html`<p class="success" role="status">${t("shell.control.saved")}</p>` : nothing}
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}`;
  }

  /** Letzter Zyklus, Dauer und übersprungene Zyklen */
  private renderHealth() {
    const cycle = this.health?.cycle;
    if (!cycle) return nothing;
    const params = {
      count: cycle.count,
      duration: cycle.durationMs ?? "–",
      skipped: cycle.skipped,
    };
    return html`<p class="hint" data-testid="cycle-health">${t("shell.control.cycle", params)}</p>`;
  }

  private async load(): Promise<void> {
    const [settings, health] = await Promise.all([
      api<ControlSettings>("/api/v1/control/settings"),
      api<SystemHealth>("/api/v1/system/health"),
    ]);
    this.settings = settings;
    this.health = health;
  }

  private readonly save = async () => {
    const form = this.renderRoot.querySelector<VoltgateForm>("voltgate-form");
    if (!form?.validate()) return;
    await this.run(async () => {
      this.settings = await api<ControlSettings>("/api/v1/control/settings", {
        method: "PUT",
        body: form.value,
      });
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

customElements.define("voltgate-settings-control", ControlSettingsPage);
