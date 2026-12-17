// „Benutzer“ (`#/users`, nur Admin): Lesen ohne Anmeldung und Programme mit API-Tokens.
// Benutzerkonten und Freigaben je Gerät folgen mit T3.
import { css, html, LitElement } from "lit";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { currentTheme, EnvController } from "../../view-context.js";
import "../login.js";
import "./public-read-card.js";
import "./tokens-card.js";

export class UsersPage extends LitElement {
  static override styles = [
    pageStyles,
    css`
      .stack {
        max-width: var(--voltgate-layout-column);
      }
    `,
  ];

  constructor() {
    super();
    new StoreController(this);
    new EnvController(this);
  }

  override render() {
    if (store.info?.session.scope !== "admin")
      return html`<voltgate-login-page></voltgate-login-page>`;
    return html`<voltgate-page-header
        heading=${t("shell.nav.users")}
        subtitle=${t("shell.users.subtitle")}
        theme=${currentTheme()}
      ></voltgate-page-header>
      <div class="stack">
        <voltgate-public-read-card></voltgate-public-read-card>
        <voltgate-tokens-card></voltgate-tokens-card>
      </div>`;
  }
}

customElements.define("voltgate-users-page", UsersPage);
