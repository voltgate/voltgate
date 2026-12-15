// Einstellungen → System → Update: installierte und verfügbare Version, Release-Hinweise, Installation
// über den Root-Updater mit Fortschritt; nach einem Rollback ein Hinweis mit Grund
import type { PlatformInfo, UpdateStatusSchema } from "@voltgate/sdk/schema";
import { css, html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import { errorText } from "../../errors.js";
import { StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";

/** Abfrage während eines Updates; der Dienst startet dabei neu, Fehler sind dann erwartbar */
const POLL_MS = 3000;
const RUNNING: readonly UpdateStatusSchema["state"][] = ["downloading", "installing", "verifying"];

export class SystemUpdate extends LitElement {
  static override properties = {
    info: { state: true },
    busy: { state: true },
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
      .notes {
        margin: 0;
        white-space: pre-wrap;
        font: inherit;
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: var(--voltgate-space-3);
      }
    `,
  ];
  declare info: PlatformInfo | undefined;
  /** Anforderung gesendet oder Update läuft */
  declare busy: boolean;
  declare error: string;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** id der eigenen Anforderung, bis der Updater sie übernommen hat */
  private requested: string | null = null;

  constructor() {
    super();
    new StoreController(this);
    this.info = undefined;
    this.busy = false;
    this.error = "";
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.load(false);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    clearTimeout(this.timer);
  }

  override render() {
    const info = this.info;
    return html`<voltgate-card heading=${t("shell.update.title")} data-testid="system-update">
      <div class="stack">
        ${info ? this.renderVersions(info) : nothing} ${info ? this.renderStatus(info) : nothing}
        ${info?.latest && info.updateAvailable ? this.renderNotes(info.latest.notes) : nothing}
        ${this.renderActions()}
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      </div>
    </voltgate-card>`;
  }

  private renderVersions(info: PlatformInfo) {
    const latest = info.latest?.version;
    return html`<dl>
        <dt>${t("shell.update.installed")}</dt>
        <dd data-testid="update-current">${info.current}</dd>
        <dt>${t("shell.update.available")}</dt>
        <dd data-testid="update-latest">
          ${latest && info.updateAvailable ? latest : t("shell.update.upToDate")}
        </dd>
      </dl>
      ${
        info.checkError
          ? html`<p class="hint">
              ${t("shell.update.checkFailed", { message: info.checkError.message })}
            </p>`
          : nothing
      }`;
  }

  private renderNotes(notes: string) {
    if (!notes) return nothing;
    return html`<details open>
      <summary>${t("shell.update.notes")}</summary>
      <pre class="notes" data-testid="update-notes">${notes}</pre>
    </details>`;
  }

  private renderStatus(info: PlatformInfo) {
    const update = info.update;
    if (!update) return nothing;
    const params = { version: update.version, message: update.message ?? "" };
    if (update.state === "rolled-back") {
      return html`<voltgate-banner variant="warning" data-testid="update-rolled-back"
        >${t("shell.update.rolledBack", params)}</voltgate-banner
      >`;
    }
    if (update.state === "failed") {
      return html`<p class="error" data-testid="update-failed">
        ${t("shell.update.failed", params)}
      </p>`;
    }
    return html`<p data-testid="update-state">
      ${t(`shell.update.state.${update.state}`, params)}
    </p>`;
  }

  /** Installieren nur mit Root-Updater (Debian-Paket), sonst ein Hinweis */
  private renderInstall() {
    const info = this.info;
    if (!info?.updateAvailable || !info.latest) return nothing;
    if (!info.canInstall) return html`<p class="hint">${t("shell.update.manualOnly")}</p>`;
    return html`<voltgate-button
      variant="primary"
      data-testid="update-install"
      ?disabled=${this.busy}
      @click=${this.install}
      >${t("shell.update.install", { version: info.latest.version })}</voltgate-button
    >`;
  }

  private renderActions() {
    return html`<div class="actions">
      ${this.renderInstall()}
      <voltgate-button ?disabled=${this.busy} @click=${() => void this.load(true)}
        >${t("shell.update.check")}</voltgate-button
      >
    </div>`;
  }

  private readonly install = async () => {
    const version = this.info?.latest?.version;
    if (!version) return;
    try {
      this.error = "";
      this.busy = true;
      const { id } = await api<{ id: string }>("/api/v1/platform/update", {
        method: "POST",
        body: { version },
      });
      this.requested = id;
      this.schedule();
    } catch (err) {
      this.busy = false;
      this.error = errorText(err);
    }
  };

  /** Fehlergrenze: Stand laden; während eines Updates weiter abfragen */
  private async load(refresh: boolean): Promise<void> {
    try {
      this.info = await api<PlatformInfo>(`/api/v1/platform${refresh ? "?refresh=1" : ""}`);
      this.error = "";
      this.busy = this.isRunning(this.info);
    } catch (err) {
      // Während des Neustarts ist der Dienst kurz nicht erreichbar
      if (!this.busy) this.error = errorText(err);
    }
    if (this.busy) this.schedule();
  }

  /** Anforderung noch nicht übernommen oder Updater mitten im Lauf */
  private isRunning(info: PlatformInfo): boolean {
    const update = info.update;
    if (this.requested && update?.id !== this.requested) return true;
    return update !== null && RUNNING.includes(update.state);
  }

  private schedule(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.load(false), POLL_MS);
  }
}

customElements.define("voltgate-system-update", SystemUpdate);
