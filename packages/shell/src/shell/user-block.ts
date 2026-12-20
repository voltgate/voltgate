// Benutzerblock unten in der Seitenleiste und unter „Mehr“ („.a-me“): angemeldet Initialen, Name und
// Rolle, Avatar und Name führen zu „Mein Konto“ (dort steht „Abmelden“); sonst „Nicht angemeldet · Nur
// lesen“, das zur Anmeldung führt (auch mit API-Token, das keinem Benutzer gehört). Rechts der Slot
// `action` (Seitenleiste: Hell/Dunkel). Eingeklappt der Slot über dem Avatar.
import { avatarTone, initialsOf } from "@voltgate/sdk/internal";
import type { SessionUser } from "@voltgate/sdk/schema";
import { css, html, LitElement } from "lit";
import { api } from "../api.js";
import { store, StoreController, t } from "../store.js";

/** Avatar eines Benutzers: Initialen aus dem Namen, Farbe aus der ID */
export function userAvatar(user: Pick<SessionUser, "id" | "name">, size = 32) {
  return html`<voltgate-avatar
    initials=${initialsOf(user.name)}
    tone=${avatarTone(user.id)}
    size=${size}
  ></voltgate-avatar>`;
}

/** Meldet ab und liest den Zustand neu; Fehler gehen an den Aufrufer */
export async function logout(): Promise<void> {
  await api("/api/v1/auth/logout", { method: "POST" });
  await store.refresh();
}

export class VoltgateUserBlock extends LitElement {
  static override properties = {
    authenticated: { type: Boolean },
    collapsed: { type: Boolean, reflect: true },
  };
  declare authenticated: boolean;
  declare collapsed: boolean;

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
      flex-direction: column-reverse;
      gap: 12px;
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
    .who b,
    .who small {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .who b {
      font-weight: var(--voltgate-font-weight-bold);
    }
    .who small {
      color: var(--voltgate-color-muted);
      font-size: var(--voltgate-font-size-badge);
    }
    a,
    a:visited {
      display: inline-flex;
      color: inherit;
    }
    a.target {
      align-items: center;
      gap: 10px;
      flex: 1;
      min-width: 0;
      text-decoration: none;
    }
    a:focus-visible {
      outline: 3px solid var(--voltgate-color-focus-ring);
      outline-offset: 1px;
    }
  `;

  constructor() {
    super();
    new StoreController(this);
    this.authenticated = false;
    this.collapsed = false;
  }

  override render() {
    const user = store.info?.session.user ?? null;
    const avatar = this.renderAvatar(user);
    const action = html`<slot name="action"></slot>`;
    if (this.collapsed) return html`<div class="me">${avatar}${action}</div>`;
    const who = html`<div class="who">
      <b>${user ? user.name : t("shell.user.anonymous")}</b>
      <small>${t(user ? `shell.user.role.${user.role}` : "shell.user.readOnly")}</small>
    </div>`;
    // Angemeldet zu „Mein Konto“, sonst zur Anmeldung
    return html`<div class="me">
      <a class="target" href=${user ? "#/account" : "#/login"}>${avatar}${who}</a>${action}
    </div>`;
  }

  private renderAvatar(user: SessionUser | null) {
    // Eingeklappt führt der Avatar zu „Mein Konto“
    if (user) {
      const mine = userAvatar(user);
      return this.collapsed
        ? html`<a href="#/account" aria-label=${t("shell.account.title")}>${mine}</a>`
        : mine;
    }
    const avatar = html`<voltgate-avatar tone="control-off"></voltgate-avatar>`;
    // Eingeklappt führt der Avatar zur Anmeldung
    return this.collapsed
      ? html`<a href="#/login" aria-label=${t("shell.login.title")}>${avatar}</a>`
      : avatar;
  }
}

customElements.define("voltgate-user-block", VoltgateUserBlock);
