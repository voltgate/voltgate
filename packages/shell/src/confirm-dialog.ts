// Modaler Bestätigungsdialog; `ask` erfüllt sich mit true (bestätigt) oder false (abgebrochen)
import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { t } from "./store.js";

export interface ConfirmRequest {
  heading: string;
  body: TemplateResult | string;
  confirm: string;
  danger?: boolean;
}

export class ConfirmDialog extends LitElement {
  static override properties = { request: { state: true } };
  static override styles = css`
    dialog {
      max-width: min(480px, calc(100vw - 2 * var(--voltgate-space-4)));
      border: 1px solid var(--voltgate-color-border);
      border-radius: var(--voltgate-radius-lg);
      background: var(--voltgate-color-surface);
      color: var(--voltgate-color-text);
      padding: var(--voltgate-space-4);
    }
    dialog::backdrop {
      background: rgb(0 0 0 / 50%);
    }
    h2 {
      margin: 0 0 var(--voltgate-space-3);
      font-size: var(--voltgate-font-size-lg);
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: var(--voltgate-space-2);
      margin-top: var(--voltgate-space-4);
    }
  `;
  declare request: ConfirmRequest | undefined;
  private resolve: ((confirmed: boolean) => void) | undefined;

  async ask(request: ConfirmRequest): Promise<boolean> {
    this.resolve?.(false);
    this.request = request;
    await this.updateComplete;
    this.renderRoot.querySelector("dialog")?.showModal();
    return new Promise((resolve) => (this.resolve = resolve));
  }

  override render() {
    const request = this.request;
    return html`<dialog @close=${() => this.finish(false)}>
      ${request ? this.renderBody(request) : nothing}
    </dialog>`;
  }

  private renderBody(request: ConfirmRequest) {
    return html`<h2>${request.heading}</h2>
      ${request.body}
      <div class="actions">
        <voltgate-button @click=${() => this.finish(false)}>${t("shell.cancel")}</voltgate-button>
        <voltgate-button
          variant=${request.danger ? "danger" : "primary"}
          data-testid="confirm"
          @click=${() => this.finish(true)}
          >${request.confirm}</voltgate-button
        >
      </div>`;
  }

  private finish(confirmed: boolean): void {
    const resolve = this.resolve;
    this.resolve = undefined;
    this.renderRoot.querySelector("dialog")?.close();
    resolve?.(confirmed);
  }
}

customElements.define("voltgate-confirm-dialog", ConfirmDialog);
