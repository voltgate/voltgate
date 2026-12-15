// System: Sprache und Darstellung, Allgemein (Zeitzone, Standort, Historie), Backup, Update, Version,
// API-Version, Laufzeit und die letzten Log-Zeilen
import type { SystemHealth, SystemLogs } from "@voltgate/sdk/schema";
import { css, html, LitElement } from "lit";
import { api } from "../../api.js";
import { errorText } from "../../errors.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import "../../slot-host.js";
import "../../preferences.js";
import "./system-backup.js";
import "./system-general.js";
import "./system-update.js";

export class SystemSettingsPage extends LitElement {
  static override properties = {
    health: { state: true },
    logs: { state: true },
    error: { state: true },
  };
  static override styles = [
    pageStyles,
    css`
      dl {
        display: grid;
        grid-template-columns: max-content 1fr;
        gap: var(--voltgate-space-2) var(--voltgate-space-4);
        margin: 0;
      }
      dt {
        color: var(--voltgate-color-muted);
      }
      dd {
        margin: 0;
      }
      pre {
        max-height: 60vh;
        overflow: auto;
        margin: 0 0 var(--voltgate-space-3);
        white-space: pre-wrap;
        word-break: break-all;
      }
    `,
  ];
  declare health: SystemHealth | undefined;
  declare logs: string[];
  declare error: string;

  constructor() {
    super();
    new StoreController(this);
    this.health = undefined;
    this.logs = [];
    this.error = "";
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.load();
  }

  override render() {
    return html`<div class="stack">
      <voltgate-preferences></voltgate-preferences>
      <voltgate-system-general></voltgate-system-general>
      <voltgate-system-backup></voltgate-system-backup>
      <voltgate-system-update></voltgate-system-update>
      <voltgate-card heading=${t("shell.system.info")}>${this.renderInfo()}</voltgate-card>
      <voltgate-card heading=${t("shell.system.logs")}>
        <pre data-testid="logs">
${this.logs.length ? this.logs.join("\n") : t("shell.system.noLogs")}</pre>
        <voltgate-button @click=${() => void this.load()}
          >${t("shell.system.refresh")}</voltgate-button
        >
      </voltgate-card>
      <voltgate-slot name="settings.section"></voltgate-slot>
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : ""}
    </div>`;
  }

  private renderInfo() {
    const health = this.health;
    return html`<dl>
      <dt>${t("shell.system.version")}</dt>
      <dd>${health?.version ?? store.info?.version}</dd>
      <dt>${t("shell.system.api")}</dt>
      <dd>${health?.api ?? store.info?.api}</dd>
      <dt>${t("shell.system.uptime")}</dt>
      <dd>${health ? formatUptime(health.uptime) : "–"}</dd>
    </dl>`;
  }

  private async load(): Promise<void> {
    try {
      this.error = "";
      const [health, logs] = await Promise.all([
        api<SystemHealth>("/api/v1/system/health"),
        api<SystemLogs>("/api/v1/system/logs"),
      ]);
      this.health = health;
      this.logs = logs.lines;
    } catch (err) {
      this.error = errorText(err);
    }
  }
}

/** Sekunden → `3 d 04:05:06` */
export function formatUptime(seconds: number): string {
  const days = Math.floor(seconds / 86400);
  const rest = [3600, 60, 1].map((unit, i) => Math.floor((seconds % [86400, 3600, 60][i]) / unit));
  const clock = rest.map((n) => String(n).padStart(2, "0")).join(":");
  return days > 0 ? `${days} d ${clock}` : clock;
}

customElements.define("voltgate-settings-system", SystemSettingsPage);
