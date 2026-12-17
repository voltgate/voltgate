// Dialog „Logs“: die letzten Zeilen des Core-Logs, beim Öffnen und mit „Aktualisieren“ neu geladen
import type { SystemLogs } from "@voltgate/sdk/schema";
import { css, html, LitElement, nothing, type PropertyValues } from "lit";
import { api } from "../../api.js";
import { guarded } from "../../errors.js";
import { StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";

export class LogsDialog extends LitElement {
  static override properties = {
    open: { type: Boolean },
    lines: { state: true },
    error: { state: true },
  };
  static override styles = [
    pageStyles,
    css`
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
  declare lines: string[];
  declare error: string;

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, { open: false, lines: [], error: "" });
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
      <pre data-testid="logs">
${this.lines.length ? this.lines.join("\n") : t("shell.system.noLogs")}</pre>
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      <voltgate-button slot="actions" @click=${() => void this.load()}
        >${t("shell.system.refresh")}</voltgate-button
      >
      <voltgate-button slot="actions" variant="primary" @click=${this.close}
        >${t("shell.close")}</voltgate-button
      >
    </voltgate-dialog>`;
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
