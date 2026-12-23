// Dialog „Logs“: die letzten Zeilen des Core-Logs ab `info`, beim Öffnen und mit „Aktualisieren“ neu
// geladen; bei aktivem debug ein Hinweis aufs Journal, unter systemd der Download des Journals
// (→ ADR-038)
import type { JournalRange, SystemLogs } from "@voltgate/sdk/schema";
import { css, html, LitElement, nothing, type PropertyValues } from "lit";
import { api } from "../../api.js";
import { guarded } from "../../errors.js";
import { StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";

const JOURNAL_RANGES: readonly JournalRange[] = ["today", "24h", "7d"];

export class LogsDialog extends LitElement {
  static override properties = {
    open: { type: Boolean },
    debug: { type: Boolean },
    journal: { type: Boolean },
    range: { state: true },
    lines: { state: true },
    error: { state: true },
  };
  static override styles = [
    pageStyles,
    css`
      .journal {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--voltgate-space-2);
        margin-top: var(--voltgate-space-3);
      }
      pre {
        max-height: 60vh;
        overflow: auto;
        margin: 0;
        font-size: var(--voltgate-font-size-hint);
        white-space: pre-wrap;
        word-break: break-all;
      }
    `,
  ];
  declare open: boolean;
  /** debug ist aktiv: die Zeilen stehen nur im Journal */
  declare debug: boolean;
  /** Das Journal lässt sich herunterladen (Core unter systemd) */
  declare journal: boolean;
  declare range: JournalRange;
  declare lines: string[];
  declare error: string;

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, { open: false, debug: false, journal: false, lines: [], error: "" });
    this.range = "today";
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("open") && this.open) void this.load();
  }

  override render() {
    return html`<voltgate-dialog
      ?open=${this.open}
      width="760"
      heading=${t("shell.system.logs")}
      @voltgate-close=${this.close}
    >
      ${this.renderDebugHint()}
      <pre data-testid="logs">
${this.lines.length ? this.lines.join("\n") : t("shell.system.noLogs")}</pre>
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      ${this.renderJournal()} ${this.renderActions()}
    </voltgate-dialog>`;
  }

  private renderDebugHint() {
    if (!this.debug) return nothing;
    return html`<voltgate-banner variant="info" data-testid="logs-debug"
      >${t("shell.system.logLevel.journalHint")}</voltgate-banner
    >`;
  }

  /** Zeitraum und Download als Link (gleiche Herkunft, Sitzungs-Cookie) */
  private renderJournal() {
    if (!this.journal) return nothing;
    const href = `/api/v1/system/journal?range=${this.range}`;
    return html`<div class="journal" data-testid="journal">
      <select aria-label=${t("shell.system.journal.rangeLabel")} @change=${this.onRange}>
        ${JOURNAL_RANGES.map(
          (range) =>
            html`<option value=${range} ?selected=${range === this.range}>
              ${t(`shell.system.journal.range.${range}`)}
            </option>`,
        )}
      </select>
      <voltgate-button size="sm" icon="download" href=${href} data-testid="journal-download"
        >${t("shell.system.journal.label")}</voltgate-button
      >
    </div>`;
  }

  private readonly onRange = (event: Event) => {
    this.range = (event.target as HTMLSelectElement).value as JournalRange;
  };

  private renderActions() {
    return html`<voltgate-button slot="actions" @click=${() => void this.load()}
        >${t("shell.system.refresh")}</voltgate-button
      >
      <voltgate-button slot="actions" variant="primary" @click=${this.close}
        >${t("shell.close")}</voltgate-button
      >`;
  }

  private readonly close = () => {
    this.dispatchEvent(new CustomEvent("voltgate-close", { bubbles: true, composed: true }));
  };

  private async load(): Promise<void> {
    await guarded(this, async () => {
      this.lines = (await api<SystemLogs>("/api/v1/system/logs")).lines;
    });
  }
}

customElements.define("voltgate-logs-dialog", LogsDialog);
