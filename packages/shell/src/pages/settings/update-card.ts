// Karte „Update“: installierte und verfügbare Version, Release-Hinweise im Dialog, Installation über
// den Root-Updater mit Fortschritt (drehendes Icon, solange er läuft); nach einem Rollback ein Hinweis mit
// Grund. Ist ein Update installierbar, steht nur dessen Knopf da, sonst „Nach Updates suchen“; ohne Update
// meldet die Suche „auf dem neuesten Stand“ als Text in der Karte (Regeln in `update-model.ts`).
import type { PlatformInfo, UpdateStatusSchema } from "@voltgate/sdk/schema";
import { css, html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import { errorText } from "../../errors.js";
import { StoreController, t } from "../../store.js";
import { cardStyles } from "../../card-styles.js";
import { pageStyles } from "../../styles.js";
import "../../release-notes-dialog.js";
import { installOffered, RUNNING, updateNote } from "./update-model.js";

/** Abfrage während eines Updates; der Dienst startet dabei neu, Fehler sind dann erwartbar */
const POLL_MS = 3000;

export class UpdateCard extends LitElement {
  static override properties = {
    info: { state: true },
    busy: { state: true },
    checking: { state: true },
    upToDate: { state: true },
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
      dl.dl {
        margin-bottom: var(--voltgate-space-1);
      }
      .status {
        display: flex;
        align-items: center;
        gap: var(--voltgate-space-2);
        margin: 0;
        font-size: var(--voltgate-font-size-sm);
      }
    `,
  ];
  declare info: PlatformInfo | undefined;
  /** Anforderung gesendet oder Update läuft */
  declare busy: boolean;
  /** „Nach Updates suchen“ läuft */
  declare checking: boolean;
  /** „Nach Updates suchen“ fand nichts Neueres; gilt, bis die Seite neu geöffnet wird */
  declare upToDate: boolean;
  declare notesOpen: boolean;
  declare error: string;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** id der eigenen Anforderung, bis der Updater sie übernommen hat */
  private requested: string | null = null;
  /** Die Karte hat das Update angefordert oder laufen gesehen: nur dann „Aktualisiert auf …“ */
  private observed = false;

  constructor() {
    super();
    new StoreController(this);
    this.info = undefined;
    this.busy = false;
    this.checking = false;
    this.upToDate = false;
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
    const note = updateNote(info, { observed: this.observed, upToDate: this.upToDate });
    if (!note) return nothing;
    if (note.kind === "up-to-date")
      return this.statusLine("check", t("shell.update.upToDateNote"), "update-up-to-date");
    if (note.kind === "problem") return this.renderProblem(note.status);
    const { state, version } = note.status;
    const done = state === "done";
    const text = t(`shell.update.state.${state}`, { version });
    return this.statusLine(done ? "check" : "refresh", text, "update-state", !done);
  }

  /** Rückmeldung mit Icon in Textfarbe; `spin`, solange der Updater läuft */
  private statusLine(icon: string, text: string, testId: string, spin = false) {
    return html`<p class="status" role="status" data-testid=${testId}>
      <voltgate-icon name=${icon} size="16" ?spin=${spin}></voltgate-icon>
      <span>${text}</span>
    </p>`;
  }

  private renderProblem(update: UpdateStatusSchema) {
    const params = { version: update.version, message: update.message ?? "" };
    if (update.state === "rolled-back") {
      return html`<voltgate-banner variant="warning" data-testid="update-rolled-back"
        >${t("shell.update.rolledBack", params)}</voltgate-banner
      >`;
    }
    return html`<p class="error" data-testid="update-failed">
      ${t("shell.update.failed", params)}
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

  /** Ist ein Update installierbar, steht nur dessen Knopf da, sonst „Nach Updates suchen“ */
  private renderActions() {
    const offered = this.info !== undefined && installOffered(this.info);
    return html`<div class="actions">
      ${this.renderInstall()}
      ${
        offered
          ? nothing
          : html`<voltgate-button
              size="sm"
              icon="refresh"
              ?disabled=${this.busy}
              ?busy=${this.checking}
              @click=${this.check}
              >${t("shell.update.check")}</voltgate-button
            >`
      }
    </div>`;
  }

  private readonly install = async () => {
    const version = this.info?.latest?.version;
    if (!version) return;
    try {
      this.error = "";
      this.busy = true;
      this.observed = true;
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

  /** Ausdrücklich gesucht: ohne Update (und ohne Fehler) die Rückmeldung „aktuell“ als Text */
  private readonly check = async () => {
    this.checking = true;
    this.upToDate = false;
    await this.load(true);
    this.checking = false;
    const info = this.info;
    this.upToDate = !this.error && !!info && !info.updateAvailable && !info.checkError;
  };

  /** Fehlergrenze: Stand laden; während eines Updates weiter abfragen */
  private async load(refresh: boolean): Promise<void> {
    try {
      this.info = await api<PlatformInfo>(`/api/v1/platform${refresh ? "?refresh=1" : ""}`);
      this.error = "";
      this.busy = this.isRunning(this.info);
      if (this.busy) this.observed = true;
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
