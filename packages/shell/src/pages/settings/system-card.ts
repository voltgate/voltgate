// Karte „System“: Version mit API, Laufzeit („12 Tage 4 h“), Log-Level mit Ablauf und Logs im Dialog
import type { LogLevelStatus, SystemHealth } from "@voltgate/sdk/schema";
import { html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import { cardStyles } from "../../card-styles.js";
import { guarded } from "../../errors.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { timezone } from "../../view-context.js";
import {
  bodyOf,
  LOG_LEVEL_OPTIONS,
  optionLabel,
  selectedOption,
  untilText,
  type LogLevelOption,
} from "./log-level-model.js";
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
    logLevel: { state: true },
    logsOpen: { state: true },
    error: { state: true },
  };
  static override styles = [pageStyles, cardStyles];
  declare health: SystemHealth | undefined;
  declare logLevel: LogLevelStatus | undefined;
  declare logsOpen: boolean;
  declare error: string;

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, { health: undefined, logLevel: undefined, logsOpen: false, error: "" });
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void guarded(this, async () => {
      this.health = await api<SystemHealth>("/api/v1/system/health");
      this.logLevel = await api<LogLevelStatus>("/api/v1/system/log-level");
    });
  }

  override render() {
    return html`<voltgate-card heading=${t("shell.system.title")} data-testid="system-info">
      ${this.renderFacts()}
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      <voltgate-logs-dialog
        ?open=${this.logsOpen}
        ?debug=${this.logLevel?.level === "debug"}
        ?journal=${this.logLevel?.journal ?? false}
        @voltgate-close=${() => (this.logsOpen = false)}
      ></voltgate-logs-dialog>
    </voltgate-card>`;
  }

  /** Version mit API, Laufzeit, Log-Level, Logs */
  private renderFacts() {
    const health = this.health;
    const version = health?.version ?? store.info?.version ?? "";
    const apiVersion = health?.api ?? store.info?.api ?? "";
    return html`<dl class="dl">
      <dt>${t("shell.system.version")}</dt>
      <dd>${t("shell.system.versionValue", { version, api: apiVersion })}</dd>
      <dt>${t("shell.system.uptime.label")}</dt>
      <dd data-testid="uptime">${health ? formatUptimeShort(health.uptime) : "–"}</dd>
      <dt>${t("shell.system.logLevel.label")}</dt>
      <dd>${this.logLevel ? this.renderLogLevel(this.logLevel) : "–"}</dd>
      <dt>${t("shell.system.logs")}</dt>
      <dd>
        <voltgate-button variant="link" size="sm" @click=${() => (this.logsOpen = true)}
          >${t("shell.system.showLogs")}</voltgate-button
        >
      </dd>
    </dl>`;
  }

  /** Auswahl mit „Debug bis …“; über config.json festgelegt nur als Text */
  private renderLogLevel(status: LogLevelStatus) {
    if (status.forced) return html`<span>${t("shell.system.logLevel.forced")}</span>`;
    const selected = selectedOption(status);
    const until = untilText(status, timezone(), t, store.i18n.locale);
    return html`<select
        aria-label=${t("shell.system.logLevel.label")}
        data-testid="log-level"
        @change=${this.onLogLevel}
      >
        ${LOG_LEVEL_OPTIONS.map(
          (option) =>
            html`<option value=${option} ?selected=${option === selected}>
              ${optionLabel(option, t)}
            </option>`,
        )}
      </select>
      ${until ? html`<p class="hint" data-testid="log-level-until">${until}</p>` : nothing}`;
  }

  private readonly onLogLevel = (event: Event) => {
    const option = (event.target as HTMLSelectElement).value as LogLevelOption;
    void guarded(this, async () => {
      const body = bodyOf(option);
      this.logLevel = await api<LogLevelStatus>("/api/v1/system/log-level", {
        method: "PUT",
        body,
      });
    });
  };
}

customElements.define("voltgate-system-card", SystemCard);
