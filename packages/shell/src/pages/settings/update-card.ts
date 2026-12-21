// Karte „Update“: installierte und verfügbare Version, Release-Hinweise im Dialog, Installation über
// den Root-Updater mit Fortschritt (drehendes Icon, solange er läuft); nach einem Rollback ein Hinweis mit
// Grund. „Nach Updates suchen“ meldet ohne Update „aktuell“ als Popup.
import type { PlatformInfo, UpdateStatusSchema } from "@voltgate/sdk/schema";
import { css, html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import { errorText } from "../../errors.js";
import { StoreController, t } from "../../store.js";
import { cardStyles } from "../../card-styles.js";
import { pageStyles } from "../../styles.js";
import "../../release-notes-dialog.js";
import { showToast } from "../../toast.js";

/** Abfrage während eines Updates; der Dienst startet dabei neu, Fehler sind dann erwartbar */
const POLL_MS = 3000;
const RUNNING: readonly UpdateStatusSchema["state"][] = ["downloading", "installing", "verifying"];

export class UpdateCard extends LitElement {
  static override properties = {
    info: { state: true },
    busy: { state: true },
    checking: { state: true },
    notesOpen: { state: true },
    error: { state: true },
  };
  static override styles = [
    pageStyles,
    cardStyles,
    css`
      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: var(--voltgate-space-2);
      }
      .running {
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .running voltgate-icon {
        color: var(--voltgate-color-primary);
      }
    `,
  ];
  declare info: PlatformInfo | undefined;
  /** Anforderung gesendet oder Update läuft */
  declare busy: boolean;
  /** „Nach Updates suchen“ läuft */
  declare checking: boolean;
  declare notesOpen: boolean;
  declare error: string;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** id der eigenen Anforderung, bis der Updater sie übernommen hat */
  private requested: string | null = null;

  constructor() {
    super();
    new StoreController(this);
    this.info = undefined;
    this.busy = false;
    this.checking = false;
    this.notesOpen = false;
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
        ${this.renderActions()} ${this.renderNotes()}
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      </div>
    </voltgate-card>`;
  }

  private renderVersions(info: PlatformInfo) {
    const latest = info.latest?.version;
    const available = latest && info.updateAvailable;
    return html`<dl class="dl">
        <dt>${t("shell.update.installed")}</dt>
        <dd data-testid="update-current">${info.current}</dd>
        <dt>${t("shell.update.available")}</dt>
        <dd>
          <b data-testid="update-latest">${available ? latest : t("shell.update.upToDate")}</b>
          ${available && info.latest?.notes ? this.renderNotesLink() : nothing}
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

  private renderNotesLink() {
    return html`·
      <voltgate-button variant="link" size="sm" @click=${() => (this.notesOpen = true)}
        >${t("shell.update.notes")}</voltgate-button
      >`;
  }

  /** Release-Hinweise der verfügbaren Version im Dialog */
  private renderNotes() {
    const latest = this.info?.latest;
    return html`<voltgate-release-notes-dialog
      ?open=${this.notesOpen && !!latest}
      heading=${t("shell.update.notesOf", { version: latest?.version ?? "" })}
      .notes=${latest?.notes ?? ""}
      @voltgate-close=${() => (this.notesOpen = false)}
    ></voltgate-release-notes-dialog>`;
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
    const running = RUNNING.includes(update.state);
    return html`<p class=${running ? "running" : ""} data-testid="update-state">
      ${running ? html`<voltgate-icon name="refresh" size="16" spin></voltgate-icon>` : nothing}
      <span>${t(`shell.update.state.${update.state}`, params)}</span>
    </p>`;
  }

  /** Installieren nur mit Root-Updater (Debian-Paket), sonst ein Hinweis */
  private renderInstall() {
    const info = this.info;
    if (!info?.updateAvailable || !info.latest) return nothing;
    if (!info.canInstall) return html`<p class="hint">${t("shell.update.manualOnly")}</p>`;
    return html`<voltgate-button
      variant="primary"
      size="sm"
      data-testid="update-install"
      ?disabled=${this.busy}
      @click=${this.install}
      >${t("shell.update.install", { version: info.latest.version })}</voltgate-button
    >`;
  }

  private renderActions() {
    return html`<div class="actions">
      ${this.renderInstall()}
      <voltgate-button
        size="sm"
        icon="refresh"
        ?disabled=${this.busy}
        ?busy=${this.checking}
        @click=${this.check}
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

  /** Ausdrücklich gesucht: ohne Update (und ohne Fehler) die Rückmeldung „aktuell“ als Popup */
  private readonly check = async () => {
    this.checking = true;
    await this.load(true);
    this.checking = false;
    const info = this.info;
    if (!this.error && info && !info.updateAvailable && !info.checkError)
      showToast(t("shell.update.upToDateToast"));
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

customElements.define("voltgate-update-card", UpdateCard);
