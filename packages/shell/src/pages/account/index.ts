// „Mein Konto“ (`#/account`): Konto mit Rolle und „Passwort ändern“, Darstellung (Sprache, Farben),
// „Abmelden“. Ohne Anmeldung erscheint die Anmeldung; T3 erweitert das Konto auf Benutzer.
import { css, html, LitElement, nothing } from "lit";
import { cardStyles } from "../../card-styles.js";
import { guarded } from "../../errors.js";
import { navigate } from "../../router.js";
import { START_PATH } from "../../routes.js";
import { logout } from "../../shell/user-block.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { currentTheme, EnvController } from "../../view-context.js";
import "../login.js";
import "./appearance-card.js";
import "./password-dialog.js";

export class AccountPage extends LitElement {
  static override properties = {
    changing: { state: true },
    changed: { state: true },
    error: { state: true },
  };
  static override styles = [
    pageStyles,
    cardStyles,
    css`
      .stack {
        max-width: var(--voltgate-layout-column);
      }
      .actions {
        margin-top: var(--voltgate-space-3);
      }
    `,
  ];
  declare changing: boolean;
  declare changed: boolean;
  declare error: string;

  constructor() {
    super();
    new StoreController(this);
    new EnvController(this);
    Object.assign(this, { changing: false, changed: false, error: "" });
  }

  override render() {
    if (!store.info?.session.authenticated)
      return html`<voltgate-login-page></voltgate-login-page>`;
    return html`<voltgate-page-header
        heading=${t("shell.account.title")}
        subtitle=${t("shell.account.subtitle")}
        theme=${currentTheme()}
      ></voltgate-page-header>
      <div class="stack">
        ${this.renderAccount()}
        <voltgate-appearance-card></voltgate-appearance-card>
        <div>
          <voltgate-button variant="danger" icon="logout" @click=${this.onLogout}
            >${t("shell.login.logout")}</voltgate-button
          >
        </div>
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      </div>`;
  }

  private renderAccount() {
    return html`<voltgate-card heading=${t("shell.user.admin")} data-testid="account">
      <dl class="dl">
        <dt>${t("shell.account.role")}</dt>
        <dd>${t("shell.user.role")}</dd>
      </dl>
      <div class="actions">
        <voltgate-button size="sm" icon="key" @click=${() => (this.changing = true)}
          >${t("shell.security.password")}</voltgate-button
        >
      </div>
      ${this.changed ? html`<p class="success" role="status">${t("shell.security.changed")}</p>` : nothing}
      <voltgate-password-dialog
        ?open=${this.changing}
        @voltgate-close=${() => (this.changing = false)}
        @changed=${() => (this.changed = true)}
      ></voltgate-password-dialog>
    </voltgate-card>`;
  }

  /** Nach dem Abmelden zur Übersicht (dort sieht man, was ohne Anmeldung sichtbar ist) */
  private readonly onLogout = () =>
    void guarded(this, async () => {
      await logout();
      navigate(START_PATH);
    });
}

customElements.define("voltgate-account-page", AccountPage);
