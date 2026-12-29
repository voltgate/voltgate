// „Mein Konto“ (`#/account`): Konto mit Name, Anmeldename und Rolle (nur lesen) und „Passwort ändern“,
// Darstellung (Sprache, Farben), Sitzungen, „Abmelden“; für User zusätzlich „Weitere Seiten“ (Addon-Seiten, weil
// der mobile Reiter „Konto“ statt „Mehr“ erscheint). Ohne Sitzung erscheint die Anmeldung.
import { css, html, LitElement, nothing } from "lit";
import { viewStore } from "../../addon-loader.js";
import { moreRunItems, navModel, type NavItem } from "../../nav.js";
import type { SessionUser } from "@voltgate/sdk/schema";
import { cardStyles } from "../../card-styles.js";
import { guardedOnce } from "../../errors.js";
import { navigate } from "../../router.js";
import { START_PATH } from "../../routes.js";
import { logout } from "../../shell/user-block.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { currentTheme, EnvController } from "../../view-context.js";
import "../login.js";
import "./appearance-card.js";
import "./password-dialog.js";
import "./sessions-card.js";

export class AccountPage extends LitElement {
  static override properties = {
    changing: { state: true },
    changed: { state: true },
    busy: { state: true },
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
      a.page {
        min-height: var(--voltgate-layout-touch);
        color: inherit;
        text-decoration: none;
      }
    `,
  ];
  declare changing: boolean;
  declare changed: boolean;
  declare busy: boolean;
  declare error: string;

  constructor() {
    super();
    new StoreController(this);
    new EnvController(this);
    Object.assign(this, { changing: false, changed: false, busy: false, error: "" });
  }

  override render() {
    const user = store.info?.session.user;
    if (!user) return html`<voltgate-login-page></voltgate-login-page>`;
    return html`<voltgate-page-header
        heading=${t("shell.account.title")}
        subtitle=${t("shell.account.subtitle")}
        theme=${currentTheme()}
      ></voltgate-page-header>
      <div class="stack">
        ${this.renderAccount(user)}
        <voltgate-appearance-card></voltgate-appearance-card>
        <voltgate-sessions-card></voltgate-sessions-card>
        ${user.role === "user" ? this.renderPages(this.morePages()) : nothing}
        ${this.renderLogout()}
      </div>`;
  }

  private renderLogout() {
    return html`<div>
        <voltgate-button variant="danger" icon="logout" @click=${this.onLogout}
          >${t("shell.login.logout")}</voltgate-button
        >
      </div>
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}`;
  }

  private renderAccount(user: SessionUser) {
    return html`<voltgate-card heading=${user.name} data-testid="account">
      <dl class="dl">
        <dt>${t("shell.account.login")}</dt>
        <dd>${user.login}</dd>
        <dt>${t("shell.account.role")}</dt>
        <dd>${t(`shell.user.role.${user.role}`)}</dd>
      </dl>
      ${this.renderPassword()}
    </voltgate-card>`;
  }

  /** „Passwort ändern“ mit Dialog und Bestätigung */
  private renderPassword() {
    return html`<div class="actions">
        <voltgate-button size="sm" icon="key" @click=${() => (this.changing = true)}
          >${t("shell.security.password")}</voltgate-button
        >
      </div>
      ${this.changed ? html`<p class="success" role="status">${t("shell.security.changed")}</p>` : nothing}
      <voltgate-password-dialog
        ?open=${this.changing}
        @voltgate-close=${() => (this.changing = false)}
        @changed=${() => (this.changed = true)}
      ></voltgate-password-dialog>`;
  }

  /** Addon-Seiten ohne eigenen Reiter */
  private morePages(): NavItem[] {
    const pages = viewStore.loaded ? viewStore.pages() : [];
    const model = navModel({ scope: "read", role: "user", pages, deviceCount: 0, updateCount: 0 });
    return moreRunItems(model);
  }

  private renderPages(items: NavItem[]) {
    if (items.length === 0) return nothing;
    return html`<voltgate-card heading=${t("shell.account.morePages")} data-testid="more-pages">
      <div class="list">
        ${items.map(
          (item) =>
            html`<a class="li page" href="#${item.path}">
              <voltgate-icon name=${item.icon} size="18"></voltgate-icon>
              <span class="t name">${t(item.label)}</span>
              <voltgate-icon name="chev-r" size="16"></voltgate-icon>
            </a>`,
        )}
      </div>
    </voltgate-card>`;
  }

  /** Nach dem Abmelden zur Übersicht (dort sieht man, was ohne Anmeldung sichtbar ist) */
  private readonly onLogout = () =>
    void guardedOnce(this, async () => {
      await logout();
      navigate(START_PATH);
    });
}

customElements.define("voltgate-account-page", AccountPage);
