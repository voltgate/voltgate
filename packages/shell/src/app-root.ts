// Rahmen der Shell: Setup bzw. Anmeldung, sonst Kopfzeile, Navigation (unten bzw. links ab 900 px) und Seite.
// Seiten kommen als Views (Slot `page`) unter `#/a/<addon>/<pfad>`; die erste ist die Startseite.
import type { ViewIcon, ViewInfo } from "@voltgate/sdk/schema";
import { css, html, LitElement } from "lit";
import { viewStore } from "./addon-loader.js";
import { api } from "./api.js";
import { errorText } from "./errors.js";
import { preferredLocale } from "./i18n.js";
import { navigate, RouteController } from "./router.js";
import { store, StoreController, t } from "./store.js";
import "./pages/login.js";
import "./pages/setup.js";
import "./pages/settings/index.js";
import "./slot-host.js";

interface NavItem {
  path: string;
  label: string;
  icon: string;
}

const ICONS: Record<ViewIcon, string> = {
  home: "⌂",
  list: "≡",
  chart: "▤",
  tree: "◫",
  bolt: "ϟ",
  star: "★",
};

const SETTINGS: NavItem = { path: "/settings", label: "shell.nav.settings", icon: "⚙" };

/** Route einer Seite: `/a/<addon>` bzw. `/a/<addon>/<pfad>` */
export function pagePath(view: Pick<ViewInfo, "addon" | "path">): string {
  return `/a/${view.addon}${view.path ? `/${view.path}` : ""}`;
}

/** `/a/<addon>/<pfad>` → Addon und Pfad, sonst `undefined` */
export function parsePagePath(path: string): { addon: string; path: string } | undefined {
  const match = /^\/a\/([a-z][a-z0-9-]*)(?:\/([a-z0-9-]+))?\/?$/.exec(path);
  return match ? { addon: match[1] ?? "", path: match[2] ?? "" } : undefined;
}

export class AppRoot extends LitElement {
  static override properties = { error: { state: true } };
  static override styles = css`
    :host {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: auto 1fr auto;
      grid-template-areas: "header" "main" "nav";
      min-height: 100dvh;
      background: var(--voltgate-color-bg);
      color: var(--voltgate-color-text);
      font-family: var(--voltgate-font-family);
    }
    header {
      grid-area: header;
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: var(--voltgate-space-3) var(--voltgate-space-4);
      background: var(--voltgate-color-surface);
      border-bottom: 1px solid var(--voltgate-color-border);
    }
    header strong {
      font-size: var(--voltgate-font-size-lg);
    }
    main {
      grid-area: main;
      padding: var(--voltgate-space-4);
      width: 100%;
      max-width: 960px;
      box-sizing: border-box;
      margin: 0 auto;
    }
    nav {
      grid-area: nav;
      position: sticky;
      bottom: 0;
      display: flex;
      justify-content: space-around;
      background: var(--voltgate-color-surface);
      border-top: 1px solid var(--voltgate-color-border);
      padding-bottom: env(safe-area-inset-bottom);
    }
    nav a {
      display: grid;
      justify-items: center;
      gap: 2px;
      flex: 1 1 0;
      min-width: 0;
      padding: var(--voltgate-space-2) var(--voltgate-space-1);
      color: var(--voltgate-color-muted);
      text-decoration: none;
      font-size: var(--voltgate-font-size-sm);
    }
    /* Beschriftung kürzen statt die Seite zu verbreitern */
    nav a .label {
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    nav a .icon {
      font-size: var(--voltgate-font-size-lg);
    }
    nav a[aria-current="page"] {
      color: var(--voltgate-color-primary);
    }
    .center {
      max-width: 420px;
      margin: 10vh auto 0;
      padding: var(--voltgate-space-4);
    }
    .link {
      background: none;
      border: none;
      color: var(--voltgate-color-primary);
      font: inherit;
      cursor: pointer;
    }
    @media (min-width: 900px) {
      :host {
        grid-template-columns: 200px minmax(0, 1fr);
        grid-template-rows: auto 1fr;
        grid-template-areas: "header header" "nav main";
      }
      nav {
        position: static;
        flex-direction: column;
        justify-content: flex-start;
        border-top: none;
        border-right: 1px solid var(--voltgate-color-border);
        padding: var(--voltgate-space-3) 0;
      }
      nav a {
        grid-template-columns: 24px 1fr;
        justify-items: start;
        align-items: center;
        gap: var(--voltgate-space-2);
        flex: none;
        padding: var(--voltgate-space-2) var(--voltgate-space-4);
        font-size: var(--voltgate-font-size-md);
      }
    }
  `;
  declare error: string;
  private readonly route = new RouteController(this);

  private readonly onViews = () => this.requestUpdate();

  constructor() {
    super();
    new StoreController(this);
    this.error = "";
  }

  override connectedCallback(): void {
    super.connectedCallback();
    viewStore.addEventListener("change", this.onViews);
    void this.boot();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    viewStore.removeEventListener("change", this.onViews);
  }

  override render() {
    const info = store.info;
    if (!info)
      return html`<div class="center">
        ${this.error ? html`<p role="alert">${this.error}</p>` : t("shell.loading")}
      </div>`;
    if (info.setupRequired)
      return html`<div class="center"><voltgate-setup-page></voltgate-setup-page></div>`;
    if (info.session.scope === null || this.route.path === "/login") {
      return html`<div class="center"><voltgate-login-page></voltgate-login-page></div>`;
    }
    if (!viewStore.loaded && !this.error) void this.loadViews();
    return html`${this.renderHeader()}
      <main>${this.renderPage()}</main>
      <nav aria-label=${t("shell.appName")}>
        ${this.nav().map((item) => this.renderNavItem(item))}
      </nav>`;
  }

  private renderHeader() {
    const authenticated = store.info?.session.authenticated;
    return html`<header>
      <strong>${t("shell.appName")}</strong>
      ${
        authenticated
          ? html`<button class="link" @click=${this.logout}>${t("shell.login.logout")}</button>`
          : html`<a class="link" href="#/login">${t("shell.login.title")}</a>`
      }
    </header>`;
  }

  private nav(): NavItem[] {
    const pages = viewStore.pages().map((view) => ({
      path: pagePath(view),
      label: view.label ?? view.element,
      icon: view.icon ? ICONS[view.icon] : "•",
    }));
    return [...pages, SETTINGS];
  }

  private renderPage() {
    const path = this.route.path;
    if (path.startsWith("/settings"))
      return html`<voltgate-settings-page></voltgate-settings-page>`;
    if (this.error) return html`<p role="alert">${this.error}</p>`;
    if (!viewStore.loaded) return html`<p>${t("shell.loading")}</p>`;
    const page = parsePagePath(path);
    if (page)
      return html`<voltgate-slot
        name="page"
        addon=${page.addon}
        path=${page.path}
      ></voltgate-slot>`;
    // Startseite: erste Seite, ohne Seiten die Einstellungen
    const start = viewStore.pages()[0];
    navigate(start ? pagePath(start) : "/settings");
    return html``;
  }

  private renderNavItem(item: NavItem) {
    const path = this.route.path;
    const active = path === item.path || path.startsWith(`${item.path}/`);
    return html`<a href="#${item.path}" aria-current=${active ? "page" : "false"}>
      <span class="icon" aria-hidden="true">${item.icon}</span
      ><span class="label">${t(item.label)}</span>
    </a>`;
  }

  private viewsLoading = false;

  /** Fehlergrenze der Views: Meldung statt Seite; Änderungen an Addons und Anlage laden neu */
  private async loadViews(): Promise<void> {
    if (this.viewsLoading) return;
    this.viewsLoading = true;
    try {
      await viewStore.refresh();
      viewStore.watch((err) => (this.error = errorText(err)));
    } catch (err) {
      this.error = t("shell.loadFailed", { message: errorText(err) });
    } finally {
      this.viewsLoading = false;
    }
  }

  /** Fehlergrenze des Starts: Meldung statt leerer Seite */
  private async boot(): Promise<void> {
    try {
      await store.setLocale(preferredLocale());
      await store.refresh();
    } catch (err) {
      this.error = t("shell.loadFailed", { message: errorText(err) });
    }
  }

  private async logout(): Promise<void> {
    try {
      await api("/api/v1/auth/logout", { method: "POST" });
      await store.refresh();
    } catch (err) {
      this.error = errorText(err);
    }
  }
}

customElements.define("voltgate-app", AppRoot);
