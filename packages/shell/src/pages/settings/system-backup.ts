// Einstellungen → System → Backup: Konfiguration exportieren und importieren (mit Vorschau),
// Historie herunterladen
import type { ConfigImportResult } from "@voltgate/sdk/schema";
import { css, html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import { errorText } from "../../errors.js";
import { StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";

export class SystemBackup extends LitElement {
  static override properties = {
    preview: { state: true },
    result: { state: true },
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
      }
      ul {
        margin: 0;
        padding-left: var(--voltgate-space-4);
      }
    `,
  ];
  /** Vorschau des gewählten Backups */
  declare preview: ConfigImportResult | undefined;
  /** Ergebnis des Imports */
  declare result: ConfigImportResult | undefined;
  declare error: string;
  private backup: unknown = undefined;

  constructor() {
    super();
    new StoreController(this);
    this.preview = undefined;
    this.result = undefined;
    this.error = "";
  }

  override render() {
    return html`<voltgate-card heading=${t("shell.backup.title")} data-testid="system-backup">
      <div class="stack">
        <p class="hint">${t("shell.backup.hint")}</p>
        ${this.renderDownloads()} ${this.renderImport()}
        ${this.preview ? this.renderPreview(this.preview) : nothing} ${this.renderResult()}
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      </div>
    </voltgate-card>`;
  }

  /** Downloads über Links (gleiche Herkunft, Sitzungs-Cookie) */
  private renderDownloads() {
    return html`<div class="actions">
      <a href="/api/v1/backup/config" download data-testid="backup-export"
        >${t("shell.backup.export")}</a
      >
      <a href="/api/v1/backup/history" download data-testid="backup-history"
        >${t("shell.backup.history")}</a
      >
    </div>`;
  }

  private renderImport() {
    return html`<label class="hint"
      >${t("shell.backup.import")}
      <input
        type="file"
        accept="application/json,.json"
        data-testid="backup-file"
        @change=${this.choose}
      />
    </label>`;
  }

  private renderPreview(preview: ConfigImportResult) {
    const missing = preview.missingAddons.map((addon) => `${addon.id} ${addon.version}`);
    return html`<div class="stack" data-testid="backup-preview">
      <p>${t("shell.backup.preview", { nodes: preview.nodes, devices: preview.devices })}</p>
      ${
        missing.length > 0
          ? html`<p class="error">${t("shell.backup.missing", { addons: missing.join(", ") })}</p>`
          : nothing
      }
      ${preview.secretsReadable ? nothing : html`<p class="error">${t("shell.backup.secrets")}</p>`}
      <div class="actions">
        <voltgate-button variant="danger" data-testid="backup-apply" @click=${this.apply}
          >${t("shell.backup.apply")}</voltgate-button
        >
      </div>
    </div>`;
  }

  private renderResult() {
    if (!this.result) return nothing;
    return html`<voltgate-banner variant="warning" data-testid="backup-restart"
      >${t("shell.backup.restart")}</voltgate-banner
    >`;
  }

  /** Fehlergrenze: Datei lesen und die Vorschau holen */
  private readonly choose = async (event: Event) => {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    await this.run(async () => {
      this.backup = JSON.parse(await file.text()) as unknown;
      this.preview = await this.send(true);
    });
  };

  private readonly apply = async () => {
    await this.run(async () => {
      this.result = await this.send(false);
      this.preview = undefined;
    });
  };

  private send(preview: boolean): Promise<ConfigImportResult> {
    const path = preview ? "/api/v1/backup/config?preview=true" : "/api/v1/backup/config";
    return api<ConfigImportResult>(path, { method: "POST", body: this.backup });
  }

  private async run(action: () => Promise<void>): Promise<void> {
    try {
      this.error = "";
      this.result = undefined;
      await action();
    } catch (err) {
      this.error = err instanceof SyntaxError ? t("shell.backup.invalidFile") : errorText(err);
    }
  }
}

customElements.define("voltgate-system-backup", SystemBackup);
