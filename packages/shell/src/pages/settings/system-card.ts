// Karte „System“: Version mit API, Laufzeit („12 Tage 4 h“) und Logs im Dialog
import type { SystemHealth } from "@voltgate/sdk/schema";
import { html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import { cardStyles } from "../../card-styles.js";
import { guarded } from "../../errors.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import "./logs-dialog.js";

type Translate = (key: string, params?: Record<string, string | number>) => string;

/** Sekunden → „12 Tage 4 h“, „1 Tag 0 h“, „3 h 12 min“ bzw. „5 min“ */
export function formatUptimeShort(seconds: number, translate: Translate = t): string {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days > 0)
    return translate(`shell.system.uptime.${days === 1 ? "day" : "days"}`, { days, hours });
  if (hours > 0) return translate("shell.system.uptime.hours", { hours, minutes });
  return translate("shell.system.uptime.minutes", { minutes });
}

export class SystemCard extends LitElement {
  static override properties = {
    health: { state: true },
    logsOpen: { state: true },
    error: { state: true },
  };
  static override styles = [pageStyles, cardStyles];
  declare health: SystemHealth | undefined;
  declare logsOpen: boolean;
  declare error: string;

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, { health: undefined, logsOpen: false, error: "" });
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void guarded(this, async () => {
      this.health = await api<SystemHealth>("/api/v1/system/health");
    });
  }

  override render() {
    return html`<voltgate-card heading=${t("shell.system.title")} data-testid="system-info">
      ${this.renderFacts()}
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      <voltgate-logs-dialog
        ?open=${this.logsOpen}
        @voltgate-close=${() => (this.logsOpen = false)}
      ></voltgate-logs-dialog>
    </voltgate-card>`;
  }

  /** Version mit API, Laufzeit, Logs */
  private renderFacts() {
    const health = this.health;
    const version = health?.version ?? store.info?.version ?? "";
    const apiVersion = health?.api ?? store.info?.api ?? "";
    return html`<dl class="dl">
      <dt>${t("shell.system.version")}</dt>
      <dd>${t("shell.system.versionValue", { version, api: apiVersion })}</dd>
      <dt>${t("shell.system.uptime.label")}</dt>
      <dd data-testid="uptime">${health ? formatUptimeShort(health.uptime) : "–"}</dd>
      <dt>${t("shell.system.logs")}</dt>
      <dd>
        <voltgate-button variant="link" size="sm" @click=${() => (this.logsOpen = true)}
          >${t("shell.system.showLogs")}</voltgate-button
        >
      </dd>
    </dl>`;
  }
}

customElements.define("voltgate-system-card", SystemCard);
