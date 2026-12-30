// Karte „Update“: installierte und verfügbare Version, Release-Hinweise im Dialog, Installation über
// den Root-Updater mit Fortschritt (drehendes Icon, solange er läuft); nach einem Rollback ein Hinweis mit
// Grund. Ist ein Update installierbar, steht nur dessen Knopf da, sonst „Nach Updates suchen“; ohne Update
// meldet die Suche „auf dem neuesten Stand“ als Text in der Karte (Regeln in `update-model.ts`). Lehnt der
// Core ab, weil es inzwischen ein anderes Release gibt, bietet die Karte gleich dieses an.
import type { ErrorResponse, PlatformInfo, UpdateStatusSchema } from "@voltgate/sdk/schema";
import { css, html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import { errorText, statusErrorOf } from "../../errors.js";
import { StoreController, t } from "../../store.js";
import { cardStyles } from "../../card-styles.js";
import { statusLine, statusLineStyles, updateLine } from "../../status-line.js";
import { pageStyles } from "../../styles.js";
import { technicalDetails, technicalDetailsStyles } from "../../technical-details.js";
import "../../release-notes-dialog.js";
import {
  installOffered,
  isPending,
  RUNNING,
  updateNote,
  type UpdateRequest,
} from "./update-model.js";

/** Abfrage während eines Updates; der Dienst startet dabei neu, Fehler sind dann erwartbar */
const POLL_MS = 3000;
/** Ablehnungen, nach denen die angebotene Version nicht mehr stimmt; der Core kennt schon die neue */
const STALE_OFFER = ["update-outdated", "update-unavailable"];

export class UpdateCard extends LitElement {
  static override properties = {
    info: { state: true },
    busy: { state: true },
    requested: { state: true },
    checking: { state: true },
    upToDate: { state: true },
    notesOpen: { state: true },
    error: { state: true },
    rejection: { state: true },
  };
  static override styles = [
    pageStyles,
    cardStyles,
    statusLineStyles,
    technicalDetailsStyles,
    css`
      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: var(--voltgate-space-2);
      }
      dl.dl {
        margin-bottom: var(--voltgate-space-1);
      }
    `,
  ];
  declare info: PlatformInfo | undefined;
  /** Anforderung gesendet oder Update läuft */
  declare busy: boolean;
  /** Eigene Anforderung, bis der Updater sie übernommen hat */
  declare requested: UpdateRequest | null;
  /** „Nach Updates suchen“ läuft */
  declare checking: boolean;
  /** „Nach Updates suchen“ fand nichts Neueres; gilt, bis die Seite neu geöffnet wird */
  declare upToDate: boolean;
  declare notesOpen: boolean;
  declare error: string;
  /** Antwort auf eine abgelehnte Anforderung, für „Technische Details“ */
  declare rejection: ErrorResponse | null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** id des hier angeforderten oder laufend gesehenen Updates: nur dafür „Aktualisiert auf …“ */
  observed: string | null = null;

  constructor() {
    super();
    new StoreController(this);
    this.info = undefined;
    this.busy = false;
    this.requested = null;
    this.checking = false;
    this.upToDate = false;
    this.notesOpen = false;
    this.error = "";
    this.rejection = null;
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
        ${this.renderActions()} ${this.renderNotes()} ${this.error ? this.renderError() : nothing}
      </div>
    </voltgate-card>`;
  }

  /** Fehler einer abgelehnten Anforderung merken; `null` räumt Text und Details zusammen */
  private showRejection(err: unknown): void {
    this.error = err === null ? "" : errorText(err);
    this.rejection = statusErrorOf(err);
  }

  private renderError() {
    return html`<div>
      <p class="error" role="alert">${this.error}</p>
      ${technicalDetails(this.rejection)}
    </div>`;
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
      ${info.checkError ? this.renderCheckError(info.checkError) : nothing}`;
  }

  private renderCheckError(error: ErrorResponse) {
    return html`<div>
      <p class="hint" data-testid="update-check-error">
        ${t("shell.update.checkFailed", { message: errorText(error) })}
      </p>
      ${technicalDetails(error)}
    </div>`;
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
    const note = updateNote(info, this);
    if (!note) return nothing;
    if (note.kind === "up-to-date")
      return statusLine({
        ...{ icon: "check", testId: "update-up-to-date" },
        text: t("shell.update.upToDateNote"),
      });
    if (note.kind === "problem") return this.renderProblem(note.status);
    const { state, version } = note.status;
    const text = t(`shell.update.state.${state}`, { version });
    return updateLine(text, state === "done", "update-state");
  }

  private renderProblem(update: UpdateStatusSchema) {
    const message = update.error ? errorText(update.error) : "";
    const params = { version: update.version, message };
    const text =
      update.state === "rolled-back"
        ? html`<voltgate-banner variant="warning" data-testid="update-rolled-back"
            >${t("shell.update.rolledBack", params)}</voltgate-banner
          >`
        : html`<p class="error" data-testid="update-failed">
            ${t("shell.update.failed", params)}
          </p>`;
    return html`<div>${text} ${technicalDetails(update.error)}</div>`;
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
      this.showRejection(null);
      this.busy = true;
      this.requested = { id: null, version };
      const { id } = await api<{ id: string }>("/api/v1/platform/update", {
        method: "POST",
        body: { version },
      });
      this.requested = { id, version };
      this.observed = id;
      this.schedule();
    } catch (err) {
      await this.onRejected(err);
    }
  };

  /** Der Grund bleibt stehen, auch wenn die Karte danach eine neuere Version anbietet */
  private async onRejected(err: unknown): Promise<void> {
    this.busy = false;
    this.requested = null;
    if (STALE_OFFER.includes(statusErrorOf(err)?.code ?? "")) await this.load(false);
    this.showRejection(err);
  }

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
      this.busy = this.trackRun(this.info);
    } catch (err) {
      // Während des Neustarts ist der Dienst kurz nicht erreichbar
      if (!this.busy) this.error = errorText(err);
    }
    this.rejection = null;
    if (this.busy) this.schedule();
  }

  /** Anforderung noch nicht übernommen oder Updater mitten im Lauf; merkt sich dessen id */
  private trackRun(info: PlatformInfo): boolean {
    if (isPending(info, this.requested)) return true;
    this.requested = null;
    const { update } = info;
    if (update === null || !RUNNING.includes(update.state)) return false;
    this.observed = update.id;
    return true;
  }

  private schedule(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.load(false), POLL_MS);
  }
}

customElements.define("voltgate-update-card", UpdateCard);
