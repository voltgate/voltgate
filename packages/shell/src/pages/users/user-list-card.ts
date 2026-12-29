// Karte „Benutzer“: Zeilen mit Avatar, Name („ (du)“), „darf … schalten · zuletzt …“ und Rolle; die
// gewählte Zeile ist getönt. „+ Anlegen“ meldet `create`.
import type { UserInfo } from "@voltgate/sdk/schema";
import { css, html, LitElement } from "lit";
import { cardStyles } from "../../card-styles.js";
import { userPath } from "../../routes.js";
import { userAvatar } from "../../shell/user-block.js";
import { store, StoreController, t } from "../../store.js";
import { timezone } from "../../view-context.js";
import { grantSummary, lastLoginText } from "./users-model.js";

export class UserListCard extends LitElement {
  static override properties = {
    users: { attribute: false },
    selected: { type: Number },
  };
  static override styles = [
    cardStyles,
    css`
      a.li[aria-current="page"] {
        margin: 0 calc(-1 * var(--voltgate-space-2));
        padding-inline: var(--voltgate-space-2);
        background: var(--voltgate-color-tint-primary);
      }
    `,
  ];
  declare users: UserInfo[];
  /** ID des gewählten Benutzers, 0 = keiner */
  declare selected: number;

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, { users: [], selected: 0 });
  }

  override render() {
    return html`<voltgate-card heading=${t("shell.nav.users")} data-testid="users">
      <voltgate-button slot="actions" size="sm" icon="plus" @click=${this.onCreate}
        >${t("shell.users.create")}</voltgate-button
      >
      <div class="list">${this.users.map((user) => this.renderUser(user))}</div>
    </voltgate-card>`;
  }

  private renderUser(user: UserInfo) {
    const own = store.info?.session.user?.id === user.id;
    const last = lastLoginText(user.lastLogin, Date.now(), timezone(), t, store.i18n.locale);
    return html`<a
      class="li"
      href="#${userPath(user.id)}"
      data-user=${user.login}
      aria-current=${this.selected === user.id ? "page" : "false"}
    >
      ${userAvatar(user)}
      <div class="t">
        <span class="name">${user.name}${own ? t("shell.users.you") : ""}</span>
        <small>${grantSummary(user, t)} · ${last}</small>
      </div>
      <voltgate-badge variant=${user.role === "admin" ? "info" : "consumer"}
        >${t(`shell.user.role.${user.role}`)}</voltgate-badge
      >
    </a>`;
  }

  private readonly onCreate = () => this.dispatchEvent(new CustomEvent("create"));
}

customElements.define("voltgate-user-list-card", UserListCard);
