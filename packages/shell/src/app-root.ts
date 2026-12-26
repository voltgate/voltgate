// Rahmen der Shell: Setup bzw. Anmeldung, sonst Seitenleiste (ab 900 px) bzw. mobile Reiter und die Seite der
// Route (routes.ts). Übersicht und Verlauf sind Pflicht-Views unter festen Routen, andere Seiten unter `#/a/…`.
import type { AddonList, AssetList } from "@voltgate/sdk/schema";
import type { Theme } from "@voltgate/sdk/view";
import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { viewStore } from "./addon-loader.js";
import { rememberAssets } from "./access.js";
import { api } from "./api.js";
import { errorText } from "./errors.js";
import { preferredLocale } from "./i18n.js";
import { navModel, type NavModel } from "./nav.js";
import { setSidebarCollapsed, setTheme, sidebarCollapsed } from "./preferences.js";
import { navigate, RouteController } from "./router.js";
import { resolveRoute, type Route } from "./routes.js";
import { store, StoreController, t } from "./store.js";
import { currentTheme, EnvController } from "./view-context.js";
import { afterSnapshot, SESSION_ENDED_EVENT, subscribe } from "./ws.js";
import "./pages/addons/index.js";
import "./pages/devices/device-page.js";
import "./pages/devices/index.js";
import "./pages/house/index.js";
import "./pages/login.js";
import "./pages/password-required.js";
import "./pages/more.js";
import "./pages/setup.js";
import "./pages/account/index.js";
import "./pages/settings/index.js";
import "./pages/users/index.js";
import "./shell/mobile-nav.js";
import "./shell/sidebar.js";
import "./slot-host.js";
import "./toast.js";

/** Liste und Dialog „Gerät hinzufügen“ teilen ein Element (Filter bleiben beim Öffnen erhalten) */
const devicesPage = () => html`<voltgate-devices-page></voltgate-devices-page>`;
/** Liste und einzelner Benutzer teilen ein Element: sonst leert der Neuaufbau begonnene Eingaben */
const usersPage = () => html`<voltgate-users-page></voltgate-users-page>`;
/** Liste, Reiter und Seite eines Addons teilen ein Element */
const addonsPage = () => html`<voltgate-addons-page></voltgate-addons-page>`;

/** Seiten der Shell; die Seiten lesen Unterpfade und Reiter selbst aus der Route */
const SHELL_PAGES: Partial<Record<Route["kind"], () => TemplateResult>> = {
  devices: devicesPage,
  "device-new": devicesPage,
  device: () => html`<voltgate-device-page></voltgate-device-page>`,
  settings: () => html`<voltgate-settings-page></voltgate-settings-page>`,
  house: () => html`<voltgate-house-page></voltgate-house-page>`,
  users: usersPage,
  user: usersPage,
  account: () => html`<voltgate-account-page></voltgate-account-page>`,
  addons: addonsPage,
  addon: addonsPage,
};

/** Addon der Pflicht-Views zu ihren festen Routen */
const REQUIRED_PAGES: Partial<Record<Route["kind"], string>> = {
  overview: "view-overview",
  history: "view-history",
};

export class AppRoot extends LitElement {
  static override properties = {
    error: { state: true },
    countsError: { state: true },
    collapsed: { state: true },
    deviceCount: { state: true },
    updateCount: { state: true },
  };
  static override styles = css`
    :host {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: 1fr auto;
      grid-template-areas: "main" "nav";
      min-height: 100dvh;
      background: var(--voltgate-color-bg);
      color: var(--voltgate-color-text);
      font-family: var(--voltgate-font-family);
      font-size: var(--voltgate-font-size-sm);
      line-height: 1.45;
    }
    voltgate-sidebar {
      display: none;
      grid-area: side;
    }
    voltgate-mobile-nav {
      grid-area: nav;
    }
    main {
      grid-area: main;
      min-width: 0;
      box-sizing: border-box;
      padding: var(--voltgate-space-3) var(--voltgate-layout-gap);
    }
    /* Ohne Rahmen über alle Spalten: die erste ist ab 900 px nur so breit wie die Seitenleiste */
    .center {
      grid-column: 1 / -1;
      padding: var(--voltgate-space-4);
    }
    .start {
      margin: 10vh 0 0;
      text-align: center;
    }
    .error {
      color: var(--voltgate-color-danger);
    }
    @media (min-width: 900px) {
      :host {
        grid-template-columns: auto minmax(0, 1fr);
        grid-template-rows: auto;
        grid-template-areas: "side main";
      }
      voltgate-sidebar {
        display: block;
      }
      voltgate-mobile-nav {
        display: none;
      }
      main {
        padding: 0 var(--voltgate-layout-page-x) var(--voltgate-space-5);
      }
    }
  `;
  declare error: string;
  declare countsError: string;
  declare collapsed: boolean;
  declare deviceCount: number;
  declare updateCount: number;
  private readonly route = new RouteController(this);
  private readonly onViews = () => this.requestUpdate();
  private stopTopics: (() => void)[] | undefined;
  private countedKey: string | undefined;
  private refreshedPath: string | undefined;
  private readonly onSessionEnded = () => void this.refreshInfo();

  constructor() {
    super();
    new StoreController(this);
    new EnvController(this);
    Object.assign(this, { error: "", countsError: "", deviceCount: 0, updateCount: 0 });
    this.collapsed = sidebarCollapsed();
    this.listen();
  }

  /** Ereignisse aus Seitenleiste, Seitenköpfen (auch in Views) und der Geräteseite */
  private listen(): void {
    this.addEventListener("voltgate-theme-toggle", () =>
      setTheme(currentTheme() === "dark" ? "light" : "dark"),
    );
    this.addEventListener("voltgate-theme-set", (event) =>
      setTheme((event as CustomEvent<{ theme: Theme }>).detail.theme),
    );
    this.addEventListener("voltgate-sidebar-collapse", (event) => {
      this.collapsed = (event as CustomEvent<{ collapsed: boolean }>).detail.collapsed;
      setSidebarCollapsed(this.collapsed);
    });
    this.addEventListener("voltgate-devices-changed", () => void this.loadCounts());
  }

  override connectedCallback(): void {
    super.connectedCallback();
    viewStore.addEventListener("change", this.onViews);
    window.addEventListener(SESSION_ENDED_EVENT, this.onSessionEnded);
    void this.boot();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    viewStore.removeEventListener("change", this.onViews);
    window.removeEventListener(SESSION_ENDED_EVENT, this.onSessionEnded);
    this.stopTopics?.forEach((stop) => stop());
  }

  override render() {
    const info = store.info;
    if (!info) return html`<div class="center">${this.renderStart()}</div>`;
    if (info.setupRequired)
      return html`<div class="center"><voltgate-setup-page></voltgate-setup-page></div>`;
    if (info.session.scope === null || this.route.path === "/login")
      return html`<div class="center"><voltgate-login-page></voltgate-login-page></div>`;
    if (info.session.user?.passwordChange)
      return html`<div class="center">
        <voltgate-password-required></voltgate-password-required>
      </div>`;
    if (!viewStore.loaded && !this.error) void this.loadViews();
    return this.renderFrame(this.navModel());
  }

  /** Bis zur ersten Antwort des Core: „Lade …“ bzw. warum der Start scheiterte */
  private renderStart() {
    if (this.error) return html`<p class="start" role="alert">${this.error}</p>`;
    return html`<p class="start">${t("shell.loading")}</p>`;
  }

  override updated(): void {
    this.refreshOnRoute();
    // Zähler bei jedem Routen- und Sitzungswechsel neu (es gibt kein WS-Thema für Geräte)
    const key = `${store.info?.session.scope ?? ""} ${this.route.path}`;
    if (this.countedKey === key) return;
    this.countedKey = key;
    void this.loadCounts();
  }

  /** Rolle und Freigaben können sich jederzeit ändern: Sitzung bei jedem Routenwechsel neu lesen */
  private refreshOnRoute(): void {
    const path = this.route.path;
    if (this.refreshedPath === path) return;
    const first = this.refreshedPath === undefined;
    this.refreshedPath = path;
    if (!first) void this.refreshInfo();
  }

  /** Fehlergrenze: Meldung über der Seite */
  private async refreshInfo(): Promise<void> {
    try {
      await store.refresh();
    } catch (err) {
      this.countsError = t("shell.loadFailed", { message: errorText(err) });
    }
  }

  private renderFrame(model: NavModel) {
    const path = this.route.path;
    // Reiter erst mit den Views: sonst rückt „Mehr“ nach dem Laden unter dem Finger weiter
    const tabs = viewStore.loaded || this.error ? model.mobile : [];
    return html`<voltgate-sidebar
        .model=${model}
        path=${path}
        ?collapsed=${this.collapsed}
        theme=${currentTheme()}
        ?authenticated=${store.info?.session.authenticated ?? false}
      ></voltgate-sidebar>
      <main>
        ${this.countsError ? html`<p class="error" role="alert">${this.countsError}</p>` : nothing}
        ${this.renderPage(resolveRoute(path), model)}
      </main>
      <voltgate-mobile-nav .items=${tabs} path=${path}></voltgate-mobile-nav>
      <voltgate-toast-host></voltgate-toast-host>`;
  }

  private navModel(): NavModel {
    return navModel({
      scope: store.info?.session.scope ?? null,
      role: store.info?.session.user?.role ?? null,
      pages: viewStore.loaded ? viewStore.pages() : [],
      deviceCount: this.deviceCount,
      updateCount: this.updateCount,
    });
  }

  private renderPage(route: Route, model: NavModel) {
    switch (route.kind) {
      case "redirect":
        navigate(route.to);
        return nothing;
      case "more":
        return html`<voltgate-more-page .model=${model}></voltgate-more-page>`;
      case "login":
        return nothing;
      default:
        return SHELL_PAGES[route.kind]?.() ?? this.renderViewPage(route);
    }
  }

  /** Seite aus einer View (Slot `page`); Pflicht-Views unter ihren festen Routen */
  private renderViewPage(route: Route) {
    if (this.error) return html`<p role="alert">${this.error}</p>`;
    if (!viewStore.loaded) return html`<p>${t("shell.loading")}</p>`;
    const addon = route.kind === "addon-page" ? route.addon : (REQUIRED_PAGES[route.kind] ?? "");
    const path = route.kind === "addon-page" ? route.path : "";
    return html`<voltgate-slot name="page" addon=${addon} path=${path}></voltgate-slot>`;
  }

  private viewsLoading = false;

  /** Fehlergrenze der Views: Meldung statt Seite; Änderungen an Addons und Anlage laden neu */
  private async loadViews(): Promise<void> {
    if (this.viewsLoading) return;
    this.viewsLoading = true;
    try {
      await viewStore.refresh();
      viewStore.watch((err) => (this.error = errorText(err)));
      // Updates ändern sich mit den Addons; Geräte (und ob sie schalten dürfen) mit dem Baum `site`
      this.stopTopics ??= [
        subscribe("addons", () => void this.loadCounts()),
        subscribe(
          "site",
          afterSnapshot(() => void this.loadCounts()),
        ),
      ];
    } catch (err) {
      this.error = t("shell.loadFailed", { message: errorText(err) });
    } finally {
      this.viewsLoading = false;
    }
  }

  /** Fehlergrenze der Zähler: Geräte für alle, verfügbare Updates nur für den Admin */
  private async loadCounts(): Promise<void> {
    const scope = store.info?.session.scope ?? null;
    if (scope === null) return;
    try {
      const [assets, updates] = await Promise.all([
        api<AssetList>("/api/v1/assets"),
        scope === "admin" ? this.countUpdates() : Promise.resolve(0),
      ]);
      this.deviceCount = assets.assets.length;
      rememberAssets(assets.assets);
      this.updateCount = updates;
      this.countsError = "";
    } catch (err) {
      this.countsError = t("shell.loadFailed", { message: errorText(err) });
    }
  }

  private async countUpdates(): Promise<number> {
    const addons = await api<AddonList>("/api/v1/addons");
    return addons.addons.filter((addon) => addon.update !== null).length;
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
}

customElements.define("voltgate-app", AppRoot);
