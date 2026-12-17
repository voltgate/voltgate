// „Mehr“ (#/more, mobil): Benutzerblock, Addon-Seiten ohne eigenen Reiter, Verwaltung (Admin) und Darstellung
import { css, html, LitElement, nothing } from "lit";
import { isActive, type NavItem, type NavModel } from "../nav.js";
import { setTheme } from "../preferences.js";
import { store, StoreController, t } from "../store.js";
import { pageStyles } from "../styles.js";
import { currentTheme, EnvController } from "../view-context.js";
import "../shell/user-block.js";

/** Einträge von „Betrieb“, die nicht schon als mobiler Reiter erscheinen */
export function moreRunItems(model: NavModel): NavItem[] {
  return model.run.filter((item) => !model.mobile.some((tab) => tab.path === item.path));
}

export class MorePage extends LitElement {
  static override properties = { model: { attribute: false } };
  static override styles = [
    pageStyles,
    css`
      .stack {
        gap: var(--voltgate-layout-gap);
      }
      .group {
        margin: 0 0 var(--voltgate-space-1);
        color: var(--voltgate-color-muted);
        font-size: var(--voltgate-font-size-caption);
        font-weight: var(--voltgate-font-weight-bold);
        letter-spacing: 0.8px;
        text-transform: uppercase;
      }
      ul {
        list-style: none;
        margin: 0;
        padding: 0;
      }
      li + li {
        border-top: 1px solid var(--voltgate-color-divider);
      }
      li a {
        display: flex;
        align-items: center;
        gap: var(--voltgate-space-3);
        min-height: var(--voltgate-layout-touch);
        padding: var(--voltgate-space-2) 0;
        color: var(--voltgate-color-text);
        text-decoration: none;
      }
      li a .label {
        flex: 1;
      }
      li a .chev {
        color: var(--voltgate-color-muted);
      }
      .appearance {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--voltgate-space-3);
      }
    `,
  ];
  declare model: NavModel;

  constructor() {
    super();
    new StoreController(this);
    new EnvController(this);
    this.model = { run: [], admin: [], mobile: [] };
  }

  override render() {
    const authenticated = store.info?.session.authenticated ?? false;
    return html`<voltgate-page-header
        heading=${t("shell.nav.more")}
        theme=${currentTheme()}
      ></voltgate-page-header>
      <div class="stack">
        <voltgate-card>
          <voltgate-user-block ?authenticated=${authenticated}></voltgate-user-block>
        </voltgate-card>
        ${this.renderGroup("shell.nav.run", moreRunItems(this.model))}
        ${this.renderGroup("shell.nav.admin", this.model.admin)} ${this.renderAppearance()}
      </div>`;
  }

  private renderGroup(label: string, items: NavItem[]) {
    if (items.length === 0) return nothing;
    return html`<voltgate-card>
      <p class="group">${t(label)}</p>
      <ul>
        ${items.map((item) => this.renderItem(item))}
      </ul>
    </voltgate-card>`;
  }

  private renderItem(item: NavItem) {
    const active = isActive(item, location.hash.slice(1));
    return html`<li>
      <a href="#${item.path}" aria-current=${active ? "page" : "false"}>
        <voltgate-icon name=${item.icon} size="20"></voltgate-icon>
        <span class="label">${t(item.label)}</span>
        ${item.count ? html`<voltgate-badge>${item.count}</voltgate-badge>` : nothing}
        <voltgate-icon class="chev" name="chev-r" size="16"></voltgate-icon>
      </a>
    </li>`;
  }

  private renderAppearance() {
    const options = (["light", "dark"] as const).map((value) => ({
      value,
      label: t(`shell.theme.${value}`),
    }));
    return html`<voltgate-card>
      <div class="appearance">
        <span>${t("shell.more.appearance")}</span>
        <voltgate-mode-switch
          .options=${options}
          value=${currentTheme()}
          label=${t("shell.more.appearance")}
          @voltgate-change=${(e: CustomEvent<{ value: "light" | "dark" }>) =>
            setTheme(e.detail.value)}
        ></voltgate-mode-switch>
      </div>
    </voltgate-card>`;
  }
}

customElements.define("voltgate-more-page", MorePage);
