// Karte „Backup“: Konfiguration exportieren, importieren (Dialog mit Vorschau) und Historie
// herunterladen; Downloads sind Links (gleiche Herkunft, Sitzungs-Cookie). Ein Backup mit Benutzern
// (Version 3) beendet alle Sitzungen: Die Karte führt dann zur Anmeldung mit einem Hinweis.
import type { ConfigImportResult } from "@voltgate/sdk/schema";
import { css, html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import { cardStyles } from "../../card-styles.js";
import { guarded, guardedOnce } from "../../errors.js";
import { navigate } from "../../router.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { setLoginNotice } from "../login.js";

export class BackupCard extends LitElement {
  static override properties = {
    importing: { state: true },
    preview: { state: true },
    result: { state: true },
    busy: { state: true },
    error: { state: true },
  };
  static override styles = [
    pageStyles,
    cardStyles,
    css`
      .row {
        gap: var(--voltgate-space-2);
      }
    `,
  ];
  declare importing: boolean;
  /** Vorschau des gewählten Backups */
  declare preview: ConfigImportResult | undefined;
  /** Ergebnis des Imports */
  declare result: ConfigImportResult | undefined;
  declare busy: boolean;
  declare error: string;
  /** Inhalt zur gezeigten Vorschau; importiert wird nur, was sie zeigt */
  private backup: unknown = undefined;
  /** Zuletzt gewählte Datei; Antworten zu einer früheren zählen nicht mehr */
  private chosen: File | undefined = undefined;

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, { importing: false, preview: undefined, result: undefined, error: "" });
    this.busy = false;
  }

  override render() {
    return html`<voltgate-card heading=${t("shell.backup.title")} data-testid="system-backup">
      <div class="stack">
        <p class="hint">${t("shell.backup.hint")}</p>
        ${this.renderButtons()}
        ${this.result ? html`<voltgate-banner variant="warning" data-testid="backup-restart">${t("shell.backup.restart")}</voltgate-banner>` : nothing}
      </div>
      ${this.renderDialog()}
    </voltgate-card>`;
  }

  private renderButtons() {
    return html`<div class="row">
      ${this.renderLink("/api/v1/backup/config", "backup-export", "shell.backup.export")}
      <voltgate-button size="sm" icon="upload" @click=${() => (this.importing = true)}
        >${t("shell.backup.import")}</voltgate-button
      >
      ${this.renderLink("/api/v1/backup/history", "backup-history", "shell.backup.history")}
    </div>`;
  }

  /** Download als Link (gleiche Herkunft, Sitzungs-Cookie) */
  private renderLink(href: string, testId: string, label: string) {
    return html`<voltgate-button size="sm" icon="download" href=${href} data-testid=${testId}
      >${t(label)}</voltgate-button
    >`;
  }

  private renderDialog() {
    return html`<voltgate-dialog
      ?open=${this.importing}
      width="520"
      heading=${t("shell.backup.importTitle")}
      @voltgate-close=${this.close}
    >
      ${this.renderFile()}
      <voltgate-button slot="actions" @click=${this.close}>${t("shell.cancel")}</voltgate-button>
      <voltgate-button
        slot="actions"
        variant="danger"
        data-testid="backup-apply"
        ?disabled=${!this.preview || this.busy}
        @click=${this.apply}
        >${t("shell.backup.apply")}</voltgate-button
      >
    </voltgate-dialog>`;
  }

  private renderFile() {
    return html`<div class="stack">
      <label
        >${t("shell.backup.file")}
        <input
          type="file"
          accept="application/json,.json"
          data-testid="backup-file"
          @change=${this.choose}
        />
      </label>
      ${this.preview ? this.renderPreview(this.preview) : nothing}
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
    </div>`;
  }

  private renderPreview(preview: ConfigImportResult) {
    const missing = preview.missingAddons.map((addon) => `${addon.id} ${addon.version}`);
    return html`<div class="stack" data-testid="backup-preview">
      <p>${t("shell.backup.preview", { assets: preview.assets, devices: preview.devices })}</p>
      ${preview.users === null ? nothing : html`<p data-testid="backup-users">${t("shell.backup.users", { users: preview.users, tokens: preview.tokens ?? 0 })}</p>`}
      ${missing.length > 0 ? html`<p class="error">${t("shell.backup.missing", { addons: missing.join(", ") })}</p>` : nothing}
      ${preview.secretsReadable ? nothing : html`<p class="error">${t("shell.backup.secrets")}</p>`}
    </div>`;
  }

  private readonly close = () => {
    const input = this.renderRoot.querySelector<HTMLInputElement>("input[type=file]");
    if (input) input.value = "";
    this.importing = false;
    this.select(undefined);
  };

  /** Datei wählen bzw. verwerfen: Die bisherige Vorschau gilt nicht mehr */
  private select(file: File | undefined): void {
    this.chosen = file;
    this.backup = undefined;
    Object.assign(this, { preview: undefined, error: "" });
  }

  /** Datei lesen und die Vorschau holen; eine neue Wahl löst die vorige ab, auch deren Fehler */
  private readonly choose = async (event: Event) => {
    const file = (event.target as HTMLInputElement).files?.[0];
    this.select(file);
    if (!file) return;
    const isCurrent = () => this.chosen === file;
    await guarded(this, async () => {
      try {
        const backup = parseBackup(await file.text());
        const preview = await this.send(backup, true);
        if (isCurrent()) Object.assign(this, { backup, preview });
      } catch (err) {
        if (isCurrent()) throw err;
      }
    });
  };

  private readonly apply = () =>
    guardedOnce(this, async () => {
      const result = await this.send(this.backup, false);
      this.close();
      if (result.users === null) this.result = result;
      else await signedOut();
    });

  private send(backup: unknown, preview: boolean): Promise<ConfigImportResult> {
    const path = preview ? "/api/v1/backup/config?preview=true" : "/api/v1/backup/config";
    return api<ConfigImportResult>(path, { method: "POST", body: backup });
  }
}

/** Inhalt der Datei; ohne gültiges JSON ein Fehler mit übersetztem Text */
function parseBackup(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch (cause) {
    throw new Error(t("shell.backup.invalidFile"), { cause });
  }
}

/** Nach dem Import der Benutzer gilt die Sitzung nicht mehr: zur Anmeldung mit Hinweis */
async function signedOut(): Promise<void> {
  setLoginNotice();
  navigate("/login");
  await store.refresh();
}

customElements.define("voltgate-backup-card", BackupCard);
