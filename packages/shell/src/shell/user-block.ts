// Benutzerblock unten in der Seitenleiste und unter „Mehr“ („.a-me“): angemeldet Admin mit Abmelden,
// Avatar und Name führen zu „Mein Konto“; sonst „Nicht angemeldet · Nur lesen“ mit „Anmelden“.
// Eingeklappt nur der Avatar.
import { css, html, LitElement, nothing } from "lit";
import { api } from "../api.js";
import { errorText } from "../errors.js";
import { store, StoreController, t } from "../store.js";

/** Meldet ab und liest den Zustand neu; Fehler gehen an den Aufrufer */
export async function logout(): Promise<void> {
  await api("/api/v1/auth/logout", { method: "POST" });
  await store.refresh();
}

export class VoltgateUserBlock extends LitElement {
  static override properties = {
    authenticated: { type: Boolean },
    collapsed: { type: Boolean, reflect: true },
    error: { state: true },
  };
  declare authenticated: boolean;
  declare collapsed: boolean;
  declare error: string;

  static override styles = css`
    :host {
      display: block;
      width: 100%;
    }
    .me {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 12px 6px 0;
      border-top: 1px solid var(--voltgate-color-border);
    }
    :host([collapsed]) .me {
      justify-content: center;
      padding: 12px 0 0;
    }
    .who {
      display: flex;
      flex-direction: column;
      flex: 1;
      min-width: 0;
      font-size: var(--voltgate-font-size-meta);
      line-height: 1.3;
    }
    .who b {
      font-weight: var(--voltgate-font-weight-bold);
    }
    .who small {
      color: var(--voltgate-color-muted);
      font-size: var(--voltgate-font-size-badge);
    }
    .logout {
      display: inline-flex;
      padding: 4px;
      border: none;
      border-radius: var(--voltgate-radius-control);
      background: none;
      color: var(--voltgate-color-muted);
      cursor: pointer;
    }
    a,
    a:visited {
      display: inline-flex;
      color: inherit;
    }
    a.account {
      align-items: center;
      gap: 10px;
      flex: 1;
      min-width: 0;
      text-decoration: none;
    }
    .logout:focus-visible,
    a:focus-visible {
      outline: 3px solid var(--voltgate-color-focus-ring);
      outline-offset: 1px;
    }
    .error {
      margin: var(--voltgate-space-1) 0 0;
      color: var(--voltgate-color-danger);
      font-size: var(--voltgate-font-size-hint);
    }
    @media (pointer: coarse) {
      .logout {
        min-width: var(--voltgate-layout-touch);
        min-height: var(--voltgate-layout-touch);
        justify-content: center;
        align-items: center;
      }
    }
  `;

  constructor() {
    super();
    new StoreController(this);
    this.authenticated = false;
    this.collapsed = false;
    this.error = "";
  }

  override render() {
    const avatar = this.renderAvatar();
    if (this.collapsed) return html`<div class="me">${avatar}</div>`;
    const who = html`<div class="who">
      <b>${t(this.authenticated ? "shell.user.admin" : "shell.user.anonymous")}</b>
      <small>${t(this.authenticated ? "shell.user.role" : "shell.user.readOnly")}</small>
    </div>`;
    return html`<div class="me">
        ${this.authenticated ? html`<a class="account" href="#/account">${avatar}${who}</a>` : html`${avatar}${who}`}
        ${this.authenticated ? this.renderLogout() : this.renderLogin()}
      </div>
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}`;
  }

  private renderAvatar() {
    const mine = html`<voltgate-avatar initials="A"></voltgate-avatar>`;
    // Eingeklappt führt der Avatar zu „Mein Konto“
    if (this.authenticated)
      return this.collapsed
        ? html`<a href="#/account" aria-label=${t("shell.account.title")}>${mine}</a>`
        : mine;
    const avatar = html`<voltgate-avatar tone="control-off"></voltgate-avatar>`;
    // Eingeklappt führt der Avatar zur Anmeldung
    return this.collapsed
      ? html`<a href="#/login" aria-label=${t("shell.login.title")}>${avatar}</a>`
      : avatar;
  }

  private renderLogout() {
    return html`<button
      class="logout"
      type="button"
      aria-label=${t("shell.login.logout")}
      @click=${this.onLogout}
    >
      <voltgate-icon name="logout" size="17"></voltgate-icon>
    </button>`;
  }

  private renderLogin() {
    return html`<voltgate-button variant="primary" size="sm" href="#/login"
      >${t("shell.login.title")}</voltgate-button
    >`;
  }

  /** Fehlergrenze: Meldung unter dem Block */
  private async onLogout(): Promise<void> {
    try {
      this.error = "";
      await logout();
    } catch (err) {
      this.error = errorText(err);
    }
  }
}

customElements.define("voltgate-user-block", VoltgateUserBlock);
