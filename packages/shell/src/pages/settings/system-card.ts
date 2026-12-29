// Karte „System“: oben Version mit API und Laufzeit („12 Tage 4 h“), darunter das Log-Level als Zeile
// (Name mit Hinweis, Auswahl rechts) und „Logs anzeigen“ mit den Logs im Dialog
import type { LogLevelStatus, SystemHealth } from "@voltgate/sdk/schema";
import { css, html, LitElement, nothing } from "lit";
import { live } from "lit/directives/live.js";
import { api } from "../../api.js";
import { cardStyles } from "../../card-styles.js";
import { guarded } from "../../errors.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { timezone } from "../../view-context.js";
import {
  bodyOf,
  hintText,
  LOG_LEVEL_OPTIONS,
  optionLabel,
  selectedOption,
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
  static override styles = [
    pageStyles,
    cardStyles,
    css`
      .li {
        gap: var(--voltgate-space-4);
        margin-top: var(--voltgate-space-3);
        padding: var(--voltgate-space-3) 0 0;
      }
      .li select {
        flex: none;
        width: 190px;
      }
      .forced {
        font-size: var(--voltgate-font-size-control);
      }
    `,
  ];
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
      ${this.renderFacts()} ${this.logLevel ? this.renderLogLevel(this.logLevel) : nothing}
      <div class="li">
        <voltgate-button size="sm" icon="list" @click=${() => (this.logsOpen = true)}
          >${t("shell.system.showLogs")}</voltgate-button
        >
      </div>
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      <voltgate-logs-dialog
        ?open=${this.logsOpen}
        ?debug=${this.logLevel?.level === "debug"}
        ?journal=${this.logLevel?.journal ?? false}
        @voltgate-close=${() => (this.logsOpen = false)}
      ></voltgate-logs-dialog>
    </voltgate-card>`;
  }

  /** Version mit API, Laufzeit */
  private renderFacts() {
    const health = this.health;
    const version = health?.version ?? store.info?.version ?? "";
    const apiVersion = health?.api ?? store.info?.api ?? "";
    return html`<dl class="dl">
      <dt>${t("shell.system.version")}</dt>
      <dd>${t("shell.system.versionValue", { version, api: apiVersion })}</dd>
      <dt>${t("shell.system.uptime.label")}</dt>
      <dd data-testid="uptime">${health ? formatUptimeShort(health.uptime) : "–"}</dd>
    </dl>`;
  }

  /** Zeile „Log-Level“ mit Hinweis („Debug bis …“) und Auswahl; über config.json festgelegt nur als Text */
  private renderLogLevel(status: LogLevelStatus) {
    const hint = hintText(status, timezone(), t, store.i18n.locale);
    return html`<div class="li">
      <div class="t">
        <span class="name">${t("shell.system.logLevel.label")}</span>
        <small data-testid="log-level-hint">${hint}</small>
      </div>
      ${
        status.forced
          ? html`<span class="forced">${t("shell.system.logLevel.forced")}</span>`
          : this.renderLogLevelSelect(status)
      }
    </div>`;
  }

  /** `live`: Nach einem Fehler steht die Auswahl wieder auf dem gespeicherten Level */
  private renderLogLevelSelect(status: LogLevelStatus) {
    const selected = selectedOption(status);
    return html`<select
      aria-label=${t("shell.system.logLevel.label")}
      data-testid="log-level"
      @change=${this.onLogLevel}
    >
      ${LOG_LEVEL_OPTIONS.map(
        (option) =>
          html`<option value=${option} .selected=${live(option === selected)}>
            ${optionLabel(option, t)}
          </option>`,
      )}
    </select>`;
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
