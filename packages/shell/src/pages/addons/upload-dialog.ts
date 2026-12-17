// Dialog „Addon hochladen“: ZIP wählen, Stufe `local` (ungeprüft) bestätigen, installieren.
// Nach dem Installieren meldet er `installed` mit dem Ergebnistext und schließt sich.
import type { AddonInstallResult } from "@voltgate/sdk/schema";
import { css, html, LitElement, nothing } from "lit";
import { live } from "lit/directives/live.js";
import { api } from "../../api.js";
import { errorText } from "../../errors.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";

export class AddonUploadDialog extends LitElement {
  static override properties = {
    open: { type: Boolean },
    file: { state: true },
    accepted: { state: true },
    busy: { state: true },
    error: { state: true },
  };
  static override styles = [
    pageStyles,
    css`
      .stack {
        gap: var(--voltgate-space-3);
      }
    `,
  ];
  declare open: boolean;
  declare file: File | undefined;
  declare accepted: boolean;
  declare busy: boolean;
  declare error: string;

  constructor() {
    super();
    new StoreController(this);
    this.open = false;
    this.reset();
  }

  override render() {
    return html`<voltgate-dialog
      ?open=${this.open}
      width="520"
      heading=${t("shell.addons.upload")}
      @voltgate-close=${this.close}
    >
      ${this.renderFields()}
      <voltgate-button slot="actions" @click=${this.close}>${t("shell.cancel")}</voltgate-button>
      <voltgate-button
        slot="actions"
        variant="primary"
        ?disabled=${!this.canInstall()}
        @click=${this.install}
        >${t("shell.addons.install")}</voltgate-button
      >
    </voltgate-dialog>`;
  }

  private renderFields() {
    return html`<div class="stack">
      <p class="warning" role="note">${t("shell.addons.localWarning")}</p>
      <label
        >${t("shell.addons.file")}
        <input type="file" accept=".zip,application/zip" @change=${this.onFile} />
      </label>
      <label class="inline">
        <input
          type="checkbox"
          name="accept"
          .checked=${live(this.accepted)}
          @change=${this.onAccept}
        />
        ${t("shell.addons.acceptLocal")}
      </label>
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
    </div>`;
  }

  private reset(): void {
    this.file = undefined;
    this.accepted = false;
    this.busy = false;
    this.error = "";
  }

  private canInstall(): boolean {
    return this.file !== undefined && this.accepted && !this.busy;
  }

  private onFile(event: Event): void {
    this.file = (event.target as HTMLInputElement).files?.[0];
    this.error = "";
  }

  private onAccept(event: Event): void {
    this.accepted = (event.target as HTMLInputElement).checked;
  }

  private close(): void {
    this.reset();
    const input = this.renderRoot.querySelector<HTMLInputElement>("input[type=file]");
    if (input) input.value = "";
    this.dispatchEvent(new CustomEvent("voltgate-close", { bubbles: true, composed: true }));
  }

  /** Fehlergrenze des Uploads: Meldung im Dialog */
  private async install(): Promise<void> {
    if (!this.file || !this.canInstall()) return;
    this.busy = true;
    try {
      const file = { data: this.file, type: "application/zip" };
      const result = await api<AddonInstallResult>("/api/v1/addons", { method: "POST", file });
      await store.reloadTexts();
      const detail = installedText(result);
      this.close();
      this.dispatchEvent(new CustomEvent("installed", { detail, bubbles: true, composed: true }));
    } catch (err) {
      this.error = errorText(err);
    } finally {
      this.busy = false;
    }
  }
}

function installedText(result: AddonInstallResult): string {
  const params = { name: t(result.addon.name), version: result.addon.version };
  return result.previousVersion
    ? t("shell.addons.updated", { ...params, previous: result.previousVersion })
    : t("shell.addons.installed", params);
}

customElements.define("voltgate-addon-upload-dialog", AddonUploadDialog);
