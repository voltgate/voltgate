// Dialog „Token anlegen“: Name und Stufe; danach das neue Token einmalig zum Kopieren.
// Das Token steht nur im Zustand dieses Dialogs und verschwindet beim Schließen.
import type { Scope, TokenCreated } from "@voltgate/sdk/schema";
import { css, html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import { guardedOnce } from "../../errors.js";
import { formText } from "../../form.js";
import { StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";

const SCOPES: Scope[] = ["read", "control", "admin"];

export class TokenDialog extends LitElement {
  static override properties = {
    open: { type: Boolean },
    created: { state: true },
    error: { state: true },
    busy: { state: true },
  };
  static override styles = [
    pageStyles,
    css`
      .token {
        display: block;
        padding: var(--voltgate-space-3);
        border-radius: var(--voltgate-radius-control);
        background: var(--voltgate-color-note-bg);
        font-family: var(--voltgate-font-family-mono);
        word-break: break-all;
        user-select: all;
      }
    `,
  ];
  declare open: boolean;
  declare created: string;
  declare error: string;
  declare busy: boolean;

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, { open: false, created: "", error: "", busy: false });
  }

  override render() {
    return html`<voltgate-dialog
      ?open=${this.open}
      width="480"
      heading=${t("shell.users.tokenTitle")}
      @voltgate-close=${this.close}
    >
      ${this.created ? this.renderCreated() : this.renderForm()}
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      ${this.renderActions()}
    </voltgate-dialog>`;
  }

  private renderForm() {
    return html`<form id="token" @submit=${this.onSubmit}>
      <label>${t("shell.security.tokenName")}<input name="name" required maxlength="80" /></label>
      <label
        >${t("shell.security.tokenScope")}
        <select name="scope">
          ${SCOPES.map((scope) => html`<option value=${scope}>${t(`core.scope.${scope}`)}</option>`)}
        </select>
      </label>
    </form>`;
  }

  private renderCreated() {
    return html`<div class="stack">
      <p>${t("shell.security.created")}</p>
      <code class="token" data-testid="new-token">${this.created}</code>
    </div>`;
  }

  private renderActions() {
    if (this.created)
      return html`<voltgate-button slot="actions" variant="primary" @click=${this.close}
        >${t("shell.users.done")}</voltgate-button
      >`;
    return html`<voltgate-button slot="actions" @click=${this.close}
        >${t("shell.cancel")}</voltgate-button
      >
      <voltgate-button slot="actions" variant="primary" @click=${this.submit}
        >${t("shell.security.create")}</voltgate-button
      >`;
  }

  private readonly submit = () => {
    this.renderRoot.querySelector<HTMLFormElement>("form#token")?.requestSubmit();
  };

  private async onSubmit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const data = new FormData(event.target as HTMLFormElement);
    await guardedOnce(this, async () => {
      const body = { name: formText(data, "name"), scope: formText(data, "scope") };
      this.created = (
        await api<TokenCreated>("/api/v1/auth/tokens", { method: "POST", body })
      ).token;
      this.dispatchEvent(new CustomEvent("created"));
    });
  }

  private readonly close = () => {
    Object.assign(this, { created: "", error: "" });
    this.renderRoot.querySelector<HTMLFormElement>("form#token")?.reset();
    this.dispatchEvent(new CustomEvent("voltgate-close", { bubbles: true, composed: true }));
  };
}

customElements.define("voltgate-token-dialog", TokenDialog);
