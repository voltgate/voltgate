// „Benutzer“ (`#/users`, `#/users/<id>`, nur Admin). Desktop: links Benutzer, „Ohne Anmeldung“ und
// Programme (API-Tokens), rechts der gewählte Benutzer (ohne Auswahl der eigene). Mobil: `#/users` mit
// Liste und Karten, `#/users/<id>` als eigene Seite mit Rückweg „Benutzer“.
import type { UserInfo, UserList } from "@voltgate/sdk/schema";
import { css, html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import { guarded } from "../../errors.js";
import { WideController } from "../../media.js";
import { navigate, RouteController } from "../../router.js";
import { resolveRoute, USERS_PATH } from "../../routes.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { currentTheme, EnvController } from "../../view-context.js";
import "../login.js";
import type { GrantsCard } from "./grants-card.js";
import "./grants-card.js";
import "./public-read-card.js";
import "./tokens-card.js";
import "./user-card.js";
import "./user-dialog.js";
import "./user-list-card.js";

export class UsersPage extends LitElement {
  static override properties = {
    users: { state: true },
    creating: { state: true },
    error: { state: true },
  };
  static override styles = [
    pageStyles,
    css`
      .cols {
        display: grid;
        gap: var(--voltgate-layout-gap);
        align-items: start;
      }
      @media (min-width: 900px) {
        .cols {
          grid-template-columns: 400px minmax(0, 1fr);
        }
      }
      .stack {
        max-width: var(--voltgate-layout-column);
      }
    `,
  ];
  declare users: UserInfo[] | undefined;
  declare creating: boolean;
  declare error: string;
  private readonly route = new RouteController(this);
  private readonly media = new WideController(this);
  private shownId = this.routeId();

  constructor() {
    super();
    new StoreController(this);
    new EnvController(this);
    Object.assign(this, { users: undefined, creating: false, error: "" });
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void guarded(this, () => this.load());
  }

  /** Zurück zur Liste: neu laden; nicht beim Öffnen eines Benutzers, das verwirft begonnene Freigaben */
  protected override willUpdate(): void {
    const id = this.routeId();
    if (id === this.shownId) return;
    this.shownId = id;
    if (id === 0) this.reload();
  }

  override render() {
    if (store.info?.session.scope !== "admin")
      return html`<voltgate-login-page></voltgate-login-page>`;
    const selected = this.selected();
    if (!this.media.wide && this.routeId() !== 0) return this.renderUserPage(selected);
    return html`${this.renderHeader()}
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      <div class="cols">
        <div class="stack">${this.renderColumn(selected)}</div>
        ${this.media.wide && selected ? this.renderCard(selected) : nothing}
      </div>
      <voltgate-user-dialog
        ?open=${this.creating}
        @voltgate-close=${() => (this.creating = false)}
        @created=${this.reload}
      ></voltgate-user-dialog>`;
  }

  private renderHeader() {
    return html`<voltgate-page-header
      heading=${t("shell.nav.users")}
      subtitle=${t("shell.users.subtitle")}
      theme=${currentTheme()}
    ></voltgate-page-header>`;
  }

  private renderColumn(selected: UserInfo | undefined) {
    return html`<voltgate-user-list-card
        .users=${this.users ?? []}
        selected=${this.media.wide ? (selected?.id ?? 0) : 0}
        @create=${() => (this.creating = true)}
      ></voltgate-user-list-card>
      <voltgate-public-read-card></voltgate-public-read-card>
      <voltgate-tokens-card></voltgate-tokens-card>`;
  }

  /** Mobil: ein Benutzer als eigene Seite */
  private renderUserPage(selected: UserInfo | undefined) {
    return html`<voltgate-page-header
        heading=${selected?.name ?? t("shell.nav.users")}
        back-href="#${USERS_PATH}"
        back-label=${t("shell.nav.users")}
        theme=${currentTheme()}
      ></voltgate-page-header>
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      ${selected ? this.renderCard(selected) : html`<p class="hint">${t("shell.loading")}</p>`}`;
  }

  private renderCard(user: UserInfo) {
    const admins = (this.users ?? []).filter((u) => u.role === "admin").length;
    return html`<voltgate-user-card
      .user=${user}
      admins=${admins}
      @save=${this.onSave}
      @changed=${this.reload}
      @deleted=${this.onDeleted}
      >${
        user.role === "user"
          ? html`<voltgate-grants-card .user=${user}></voltgate-grants-card>`
          : nothing
      }</voltgate-user-card
    >`;
  }

  /** „Speichern“ der Karte speichert auch die Freigaben (eigener Aufruf) */
  private readonly onSave = (event: CustomEvent<{ wait: Promise<void>[] }>) => {
    const grants = this.renderRoot.querySelector<GrantsCard>("voltgate-grants-card");
    if (grants) event.detail.wait.push(grants.save());
  };

  /** ID aus `#/users/<id>`, sonst 0 */
  private routeId(): number {
    const route = resolveRoute(this.route.path);
    return route.kind === "user" ? route.id : 0;
  }

  /** Gewählter Benutzer; ohne Auswahl der eigene */
  private selected(): UserInfo | undefined {
    const id = this.routeId() || (store.info?.session.user?.id ?? 0);
    return this.users?.find((user) => user.id === id);
  }

  private readonly reload = () => void guarded(this, () => this.load());

  private readonly onDeleted = () => {
    navigate(USERS_PATH);
    this.reload();
  };

  private async load(): Promise<void> {
    if (store.info?.session.scope !== "admin") return;
    this.users = (await api<UserList>("/api/v1/users")).users;
  }
}

customElements.define("voltgate-users-page", UsersPage);
