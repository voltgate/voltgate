// ZIP-Upload eines Addons; die Stufe `local` (ungeprüft) muss vorher bestätigt werden
import type { AddonInstallResult } from "@voltgate/sdk/schema";
import { css, html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import { errorText } from "../../errors.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";

export class AddonUpload extends LitElement {
  static override properties = {
    file: { state: true },
    accepted: { state: true },
    busy: { state: true },
    message: { state: true },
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
  declare file: File | undefined;
  declare accepted: boolean;
  declare busy: boolean;
  declare message: string;
  declare error: string;

  constructor() {
    super();
    new StoreController(this);
    this.file = undefined;
    this.accepted = false;
    this.busy = false;
    this.message = "";
    this.error = "";
  }

  override render() {
    return html`<voltgate-card heading=${t("shell.addons.upload")}>
      <div class="stack">
        <p class="warning" role="note">${t("shell.addons.localWarning")}</p>
        <label
          >${t("shell.addons.file")}
          <input type="file" accept=".zip,application/zip" @change=${this.onFile} />
        </label>
        <label class="inline">
          <input type="checkbox" name="accept" .checked=${this.accepted} @change=${this.onAccept} />
          ${t("shell.addons.acceptLocal")}
        </label>
        <voltgate-button variant="primary" ?disabled=${!this.canInstall()} @click=${this.install}
          >${t("shell.addons.install")}</voltgate-button
        >
        ${this.renderResult()}
      </div>
    </voltgate-card>`;
  }

  private renderResult() {
    if (this.error) return html`<p class="error" role="alert">${this.error}</p>`;
    return this.message ? html`<p class="success" role="status">${this.message}</p>` : nothing;
  }

  private canInstall(): boolean {
    return this.file !== undefined && this.accepted && !this.busy;
  }

  private onFile(event: Event): void {
    this.file = (event.target as HTMLInputElement).files?.[0];
    this.message = "";
    this.error = "";
  }

  private onAccept(event: Event): void {
    this.accepted = (event.target as HTMLInputElement).checked;
  }

  /** Fehlergrenze des Uploads: Meldung auf der Karte */
  private async install(): Promise<void> {
    if (!this.file || !this.canInstall()) return;
    this.busy = true;
    try {
      const file = { data: this.file, type: "application/zip" };
      const result = await api<AddonInstallResult>("/api/v1/addons", { method: "POST", file });
      await store.reloadTexts();
      this.message = installedText(result);
      this.error = "";
      this.dispatchEvent(new CustomEvent("installed", { bubbles: true, composed: true }));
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

customElements.define("voltgate-addon-upload", AddonUpload);
