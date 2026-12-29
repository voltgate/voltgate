// „Wer darf schalten“ im Gerätedetail (nur Admin, nur freigebbare Geräte): Admins „immer“, User mit
// „freigegeben“ bzw. „nicht freigegeben“; „In Benutzer ändern“ führt zur Seite „Benutzer“ (bei einem
// einzigen User zu dessen Karte). Abschnitt „Darf schalten“ in der Karte „Im Haus“, ohne eigene Karte.
import type { Asset, UserInfo, UserList } from "@voltgate/sdk/schema";
import { css, html, LitElement, nothing, type PropertyValues } from "lit";
import { api } from "../../api.js";
import { cardStyles } from "../../card-styles.js";
import { guarded } from "../../errors.js";
import { USERS_PATH, userPath } from "../../routes.js";
import { userAvatar } from "../../shell/user-block.js";
import { StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";

const NS = "shell.devices.who";

export class WhoCard extends LitElement {
  static override properties = {
    asset: { attribute: false },
    users: { state: true },
    error: { state: true },
  };
  static override styles = [
    pageStyles,
    cardStyles,
    css`
      .head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--voltgate-space-2);
      }
    `,
  ];
  declare asset: Asset;
  declare users: UserInfo[] | undefined;
  declare error: string;

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, { users: undefined, error: "" });
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("asset") && this.users === undefined) void guarded(this, () => this.load());
  }

  override render() {
    const users = this.users ?? [];
    return html`<div data-testid="who">
      <div class="head">
        <b>${t("shell.devices.house.who")}</b>
        <voltgate-button variant="link" size="sm" href="#${this.usersHref(users)}"
          >${t(`${NS}.change`)}</voltgate-button
        >
      </div>
      ${this.asset.switchable ? nothing : html`<p class="hint">${t(`${NS}.notAllowed`)}</p>`}
      <div class="list">${users.map((user) => this.renderUser(user))}</div>
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
    </div>`;
  }

  private renderUser(user: UserInfo) {
    return html`<div class="li" data-user=${user.login}>
      ${userAvatar(user)}
      <span class="t name">${user.name}</span>
      ${this.renderBadge(user)}
    </div>`;
  }

  private renderBadge(user: UserInfo) {
    if (user.role === "admin") return html`<small>${t(`${NS}.always`)}</small>`;
    const granted = user.grants.includes(this.asset.id);
    return html`<voltgate-badge variant=${granted ? "success" : "neutral"}
      >${t(granted ? `${NS}.granted` : `${NS}.notGranted`)}</voltgate-badge
    >`;
  }

  /** Bei genau einem User dessen Karte, sonst die Liste */
  private usersHref(users: readonly UserInfo[]): string {
    const plain = users.filter((user) => user.role === "user");
    return plain.length === 1 ? userPath(plain[0].id) : USERS_PATH;
  }

  private async load(): Promise<void> {
    this.users = (await api<UserList>("/api/v1/users")).users;
  }
}

customElements.define("voltgate-who-card", WhoCard);
