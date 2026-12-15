// API-Tokens anlegen und widerrufen; ein neues Token wird nur einmal angezeigt
import type { Scope, TokenCreated, TokenInfo, TokenList } from "@voltgate/sdk/schema";
import { css, html, LitElement } from "lit";
import { api } from "../../api.js";
import { formText } from "../../form.js";
import { errorText } from "../../errors.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";

const SCOPES: Scope[] = ["read", "control", "admin"];

export class TokenListElement extends LitElement {
  static override properties = {
    tokens: { state: true },
    created: { state: true },
    error: { state: true },
  };
  static override styles = [
    pageStyles,
    css`
      ul {
        list-style: none;
        padding: 0;
        margin: 0 0 var(--voltgate-space-4);
        display: grid;
        gap: var(--voltgate-space-2);
      }
      li {
        display: flex;
        align-items: center;
        gap: var(--voltgate-space-3);
        flex-wrap: wrap;
      }
      li .name {
        flex: 1;
      }
      .token {
        word-break: break-all;
        user-select: all;
      }
    `,
  ];
  declare tokens: TokenInfo[];
  declare created: string;
  declare error: string;

  constructor() {
    super();
    new StoreController(this);
    this.tokens = [];
    this.created = "";
    this.error = "";
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.load();
  }

  override render() {
    return html`<voltgate-card heading=${t("shell.security.tokens")}>
      <p class="hint">${t("shell.security.tokensHint")}</p>
      ${this.tokens.length === 0 ? html`<p class="hint">${t("shell.security.noTokens")}</p>` : this.renderList()}
      ${this.renderForm()}
      ${
        this.created
          ? html`<p>${t("shell.security.created")}</p>
              <code class="token" data-testid="new-token">${this.created}</code>`
          : ""
      }
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : ""}
    </voltgate-card>`;
  }

  private renderList() {
    return html`<ul>
      ${this.tokens.map(
        (token) =>
          html`<li>
            <span class="name">${token.name}</span>
            <voltgate-badge variant="info">${t(`core.scope.${token.scope}`)}</voltgate-badge>
            <span class="hint">${lastUsed(token)}</span>
            <voltgate-button variant="danger" @click=${() => this.revoke(token.id)}
              >${t("shell.security.revoke")}</voltgate-button
            >
          </li>`,
      )}
    </ul>`;
  }

  private renderForm() {
    return html`<form @submit=${this.onCreate}>
      <label>${t("shell.security.tokenName")}<input name="name" required maxlength="80" /></label>
      <label
        >${t("shell.security.tokenScope")}
        <select name="scope">
          ${SCOPES.map((scope) => html`<option value=${scope}>${t(`core.scope.${scope}`)}</option>`)}
        </select>
      </label>
      <voltgate-button type="submit">${t("shell.security.create")}</voltgate-button>
    </form>`;
  }

  private async load(): Promise<void> {
    await this.run(async () => {
      this.tokens = (await api<TokenList>("/api/v1/auth/tokens")).tokens;
    });
  }

  private async onCreate(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const form = event.target as HTMLFormElement;
    const data = new FormData(form);
    await this.run(async () => {
      const body = { name: formText(data, "name"), scope: formText(data, "scope") };
      this.created = (
        await api<TokenCreated>("/api/v1/auth/tokens", { method: "POST", body })
      ).token;
      form.reset();
      await this.load();
    });
  }

  private async revoke(id: number): Promise<void> {
    await this.run(async () => {
      await api(`/api/v1/auth/tokens/${id}`, { method: "DELETE" });
      await this.load();
    });
  }

  /** Fehlergrenze der Aktionen: Meldung auf der Karte */
  private async run(action: () => Promise<void>): Promise<void> {
    try {
      this.error = "";
      await action();
    } catch (err) {
      this.error = errorText(err);
    }
  }
}

function lastUsed(token: TokenInfo): string {
  if (token.lastUsed === null) return t("shell.security.neverUsed");
  const time = new Date(token.lastUsed).toLocaleString(store.i18n.locale);
  return t("shell.security.lastUsed", { time });
}

customElements.define("voltgate-token-list", TokenListElement);
