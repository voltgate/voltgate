// Modaler Bestätigungsdialog auf Basis von `voltgate-dialog` (mobil als Sheet); `ask` erfüllt sich mit
// true (bestätigt) oder false (abgebrochen, auch über Escape oder „Schließen“)
import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { t } from "./store.js";

export interface ConfirmRequest {
  heading: string;
  body: TemplateResult | string;
  confirm: string;
  danger?: boolean;
}

export class ConfirmDialog extends LitElement {
  static override properties = { request: { state: true }, open: { state: true } };
  static override styles = css`
    voltgate-dialog > :first-child {
      margin-top: 0;
    }
    /* Bausteine der Dialoginhalte (Installationsplan, Berechtigungen, Hinweise) */
    .row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--voltgate-space-1-5);
    }
    .muted {
      color: var(--voltgate-color-muted);
      font-size: var(--voltgate-font-size-hint);
    }
    p.warning {
      padding: var(--voltgate-space-2-5) var(--voltgate-space-3);
      border: 1px solid var(--voltgate-color-warning-border);
      border-radius: var(--voltgate-radius-control);
      background: var(--voltgate-color-warning-bg);
      font-size: var(--voltgate-font-size-label);
    }
    h3.sub {
      margin: var(--voltgate-space-3) 0 0;
      font-size: var(--voltgate-font-size-control);
      font-weight: 600;
    }
    .perms {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .perm {
      display: flex;
      align-items: flex-start;
      gap: var(--voltgate-space-2-5);
      padding: var(--voltgate-space-2-5) 0;
      border-top: 1px solid var(--voltgate-color-divider);
      font-size: var(--voltgate-font-size-control);
      line-height: 1.35;
    }
    .perm:first-child {
      border-top: 0;
    }
    .perm voltgate-icon {
      color: var(--voltgate-color-muted);
    }
    .perm small {
      display: block;
      color: var(--voltgate-color-muted);
      font-size: var(--voltgate-font-size-hint);
    }
  `;
  declare request: ConfirmRequest | undefined;
  declare open: boolean;
  private resolve: ((confirmed: boolean) => void) | undefined;

  constructor() {
    super();
    this.open = false;
  }

  async ask(request: ConfirmRequest): Promise<boolean> {
    this.resolve?.(false);
    this.request = request;
    this.open = true;
    await this.updateComplete;
    return new Promise((resolve) => (this.resolve = resolve));
  }

  override render() {
    const request = this.request;
    return html`<voltgate-dialog
      ?open=${this.open}
      width="480"
      heading=${request?.heading ?? ""}
      @voltgate-close=${() => this.finish(false)}
    >
      ${request ? this.renderBody(request) : nothing}
    </voltgate-dialog>`;
  }

  private renderBody(request: ConfirmRequest) {
    return html`${request.body}
      <voltgate-button slot="actions" @click=${() => this.finish(false)}
        >${t("shell.cancel")}</voltgate-button
      >
      <voltgate-button
        slot="actions"
        variant=${request.danger ? "danger" : "primary"}
        data-testid="confirm"
        @click=${() => this.finish(true)}
        >${request.confirm}</voltgate-button
      >`;
  }

  private finish(confirmed: boolean): void {
    const resolve = this.resolve;
    this.resolve = undefined;
    this.open = false;
    resolve?.(confirmed);
  }
}

customElements.define("voltgate-confirm-dialog", ConfirmDialog);
