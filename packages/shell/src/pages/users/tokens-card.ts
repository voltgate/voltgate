// Karte „Programme (API-Tokens)“: Tokens mit Stufe, letzter Nutzung und Urheber, „+ Token“ im Dialog
// (das neue Token erscheint nur dort und nur einmal), „Widerrufen“ mit Bestätigung
import type { TokenInfo, TokenList } from "@voltgate/sdk/schema";
import { html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import { cardStyles } from "../../card-styles.js";
import type { ConfirmDialog } from "../../confirm-dialog.js";
import { guarded, guardedOnce } from "../../errors.js";
import { relativeTime } from "../../relative-time.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import "../../confirm-dialog.js";
import "./token-dialog.js";

/** „Steuern · zuletzt vor 3 Stunden · angelegt von Mara“ bzw. „Steuern · noch nie benutzt“ */
export function tokenUsage(token: TokenInfo, now: number, locale: string): string {
  const scope = t(`core.scope.${token.scope}`);
  const used =
    token.lastUsed === null
      ? t("shell.users.neverUsed")
      : t("shell.users.lastUsed", { time: relativeTime(token.lastUsed, now, locale) });
  const by = token.createdBy ? [t("shell.users.createdBy", { name: token.createdBy.name })] : [];
  return [scope, used, ...by].join(" · ");
}

export class TokensCard extends LitElement {
  static override properties = {
    tokens: { state: true },
    creating: { state: true },
    busy: { state: true },
    error: { state: true },
  };
  static override styles = [pageStyles, cardStyles];
  declare tokens: TokenInfo[] | undefined;
  declare creating: boolean;
  declare busy: boolean;
  declare error: string;

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, { tokens: undefined, creating: false, busy: false, error: "" });
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void guarded(this, () => this.load());
  }

  override render() {
    return html`<voltgate-card heading=${t("shell.users.tokens")} data-testid="tokens">
      <voltgate-button slot="actions" size="sm" icon="plus" @click=${() => (this.creating = true)}
        >${t("shell.users.addToken")}</voltgate-button
      >
      <p class="hint">${t("shell.security.tokensHint")}</p>
      ${this.renderList()}
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      <voltgate-token-dialog
        ?open=${this.creating}
        @voltgate-close=${() => (this.creating = false)}
        @created=${() => void guarded(this, () => this.load())}
      ></voltgate-token-dialog>
      <voltgate-confirm-dialog></voltgate-confirm-dialog>
    </voltgate-card>`;
  }

  private renderList() {
    if (!this.tokens) return html`<p class="hint">${t("shell.loading")}</p>`;
    if (this.tokens.length === 0) return html`<p class="hint">${t("shell.security.noTokens")}</p>`;
    const now = Date.now();
    return html`<div class="list">
      ${this.tokens.map((token) => this.renderToken(token, now))}
    </div>`;
  }

  private renderToken(token: TokenInfo, now: number) {
    return html`<div class="li" data-token=${token.id}>
      <voltgate-icon name="key" size="17"></voltgate-icon>
      <div class="t">
        <span class="name">${token.name}</span>
        <small>${tokenUsage(token, now, store.i18n.locale)}</small>
      </div>
      <voltgate-button
        variant="danger"
        size="sm"
        ?disabled=${this.busy}
        @click=${() => void guardedOnce(this, () => this.revoke(token))}
        >${t("shell.security.revoke")}</voltgate-button
      >
    </div>`;
  }

  private async revoke(token: TokenInfo): Promise<void> {
    const dialog = this.renderRoot.querySelector<ConfirmDialog>("voltgate-confirm-dialog");
    if (!dialog) throw new Error("confirm dialog not rendered");
    const confirmed = await dialog.ask({
      heading: t("shell.users.revokeTitle", { name: token.name }),
      body: t("shell.users.revokeBody"),
      confirm: t("shell.security.revoke"),
      danger: true,
    });
    if (!confirmed) return;
    await api(`/api/v1/auth/tokens/${token.id}`, { method: "DELETE" });
    await this.load();
  }

  private async load(): Promise<void> {
    this.tokens = (await api<TokenList>("/api/v1/auth/tokens")).tokens;
  }
}

customElements.define("voltgate-tokens-card", TokensCard);
