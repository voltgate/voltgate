// Seite „Addons“ (#/addons, nur Admin): Kopf mit „Addon hochladen“ und „Nach Updates suchen“, Reiter
// Installiert, Marketplace, Strategien und Kataloge (mobil als Chips) sowie die Seite je Addon.
// Die Seite hält die Liste der Addons (Status live über WS) und die Zahl der Geräte je Addon.
import type {
  AddonInfo,
  AddonList,
  AddonStatusEntry,
  AddonStatusList,
  CatalogList,
  DeviceList,
} from "@voltgate/sdk/schema";
import { css, html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import { errorText } from "../../errors.js";
import { navigate, RouteController } from "../../router.js";
import { addonsTabPath, ADDONS_TABS, resolveRoute, type AddonsTab } from "../../routes.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { currentTheme, EnvController } from "../../view-context.js";
import { subscribe } from "../../ws.js";
import "../login.js";
import "./addon-page.js";
import { showToast } from "../../toast.js";
import { checkResult, deviceCounts, withLiveStatus } from "./addon-model.js";
import { cardStyles } from "../../card-styles.js";
import "./catalogs.js";
import "./installed.js";
import "./marketplace.js";
import "./marketplace-entry.js";
import "./strategies.js";
import "./upload-dialog.js";

export class AddonsPage extends LitElement {
  static override properties = {
    addons: { state: true },
    counts: { state: true },
    loaded: { state: true },
    uploading: { state: true },
    checking: { state: true },
    message: { state: true },
    error: { state: true },
  };
  static override styles = [
    pageStyles,
    cardStyles,
    css`
      .mobile-tabs {
        display: none;
      }
      @media (max-width: 899px) {
        voltgate-tabs {
          display: none;
        }
        .mobile-tabs {
          display: flex;
        }
      }
    `,
  ];
  declare addons: AddonInfo[];
  declare counts: Map<string, number>;
  declare loaded: boolean;
  declare uploading: boolean;
  declare checking: boolean;
  declare message: string;
  declare error: string;
  private readonly route = new RouteController(this);
  private unsubscribe: (() => void) | undefined;
  /** Zuletzt über WS gemeldeter Status je Addon; gilt vor dem Status einer REST-Antwort */
  private liveStatus = new Map<string, AddonStatusEntry>();
  private shownPath = this.route.path;

  constructor() {
    super();
    new StoreController(this);
    new EnvController(this);
    Object.assign(this, { addons: [], counts: new Map(), loaded: false, uploading: false });
    this.checking = false;
    Object.assign(this, { message: "", error: "" });
    this.addEventListener("voltgate-addon-replace", (e) =>
      this.replace((e as CustomEvent<AddonInfo>).detail),
    );
    this.addEventListener("voltgate-addons-reload", () => void this.run(() => this.load()));
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.run(() => this.load());
    this.unsubscribe = subscribe("addons", (payload) =>
      this.applyStatus(payload as AddonStatusList),
    );
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.unsubscribe?.();
    // Ohne Abo veraltet der Stand; ein neues Abo liefert zuerst einen frischen Snapshot
    this.liveStatus = new Map();
  }

  /**
   * Meldungen gelten für die Seite, auf der sie entstanden sind. Beim Öffnen eines Addons und zurück
   * in der Liste kommt der Stand neu vom Core.
   */
  protected override willUpdate(): void {
    const path = this.route.path;
    if (path === this.shownPath) return;
    const isAddon = (each: string) => resolveRoute(each).kind === "addon";
    const switched = isAddon(path) !== isAddon(this.shownPath);
    this.shownPath = path;
    Object.assign(this, { message: "", error: "" });
    if (switched) void this.run(() => this.load());
  }

  override render() {
    if (store.info?.session.scope !== "admin")
      return html`<voltgate-login-page></voltgate-login-page>`;
    const route = resolveRoute(this.route.path);
    if (route.kind === "addon") return this.renderAddon(route.id);
    const tab = route.kind === "addons" ? route.tab : "installed";
    return html`${this.renderHeader(tab)}
      <div class="stack">${this.renderMessages()} ${this.renderTab(tab)}</div>
      <voltgate-addon-upload-dialog
        ?open=${this.uploading}
        @voltgate-close=${() => (this.uploading = false)}
        @installed=${(e: CustomEvent<string>) => this.onInstalled(e.detail)}
      ></voltgate-addon-upload-dialog>`;
  }

  private renderHeader(tab: AddonsTab) {
    return html`<voltgate-page-header
        heading=${t("shell.addons.pageTitle")}
        subtitle=${t("shell.addons.subtitle")}
        theme=${currentTheme()}
      >
        ${this.renderUpload()} ${tab === "marketplace" ? nothing : this.renderCheck()}
        <voltgate-tabs
          slot="tabs"
          .tabs=${this.tabLinks(tab)}
          label=${t("shell.addons.pageTitle")}
        ></voltgate-tabs>
      </voltgate-page-header>
      ${this.renderChips(tab)}`;
  }

  private renderUpload() {
    return html`<voltgate-button
      slot="actions"
      icon="upload"
      collapse
      @click=${() => (this.uploading = true)}
      >${t("shell.addons.upload")}</voltgate-button
    >`;
  }

  private renderCheck() {
    return html`<voltgate-button
      slot="actions"
      icon="refresh"
      collapse
      ?busy=${this.checking}
      @click=${() => void this.check()}
      >${t("shell.addons.checkUpdates")}</voltgate-button
    >`;
  }

  private tabLinks(active: AddonsTab) {
    return ADDONS_TABS.map((id) => ({
      href: `#${addonsTabPath(id)}`,
      label: this.tabLabel(id),
      active: id === active,
    }));
  }

  private tabLabel(id: AddonsTab): string {
    const label = t(`shell.addons.tabs.${id}`);
    return id === "installed" && this.loaded ? `${label} (${this.addons.length})` : label;
  }

  /** Mobil: Chips statt Reiter */
  private renderChips(active: AddonsTab) {
    return html`<div
      class="chips mobile-tabs"
      role="group"
      aria-label=${t("shell.addons.pageTitle")}
    >
      ${ADDONS_TABS.map(
        (id) =>
          html`<voltgate-chip ?selected=${id === active} @click=${() => navigate(addonsTabPath(id))}
            >${this.tabLabel(id)}</voltgate-chip
          >`,
      )}
    </div>`;
  }

  private renderMessages() {
    return html`${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
    ${this.message ? html`<p class="success" role="status">${this.message}</p>` : nothing}`;
  }

  private renderTab(tab: AddonsTab) {
    switch (tab) {
      case "marketplace":
        return html`<voltgate-addons-marketplace></voltgate-addons-marketplace>`;
      case "strategies":
        return html`<voltgate-addons-strategies
          .addons=${this.addons}
        ></voltgate-addons-strategies>`;
      case "catalogs":
        return html`<voltgate-addons-catalogs></voltgate-addons-catalogs>`;
      default:
        return html`<voltgate-addons-installed
          .addons=${this.addons}
          .counts=${this.counts}
        ></voltgate-addons-installed>`;
    }
  }

  private renderAddon(id: string) {
    const addon = this.addons.find((each) => each.id === id);
    if (!addon)
      return html`<voltgate-page-header
          heading=${t("shell.addons.pageTitle")}
          back-href="#/addons"
          back-label=${t("shell.nav.addons")}
          theme=${currentTheme()}
        ></voltgate-page-header>
        ${this.renderMessages()}
        <p class="hint">${this.loaded ? t("shell.addons.notFound") : t("shell.loading")}</p>`;
    return html`${this.renderMessages()}
      <voltgate-addon-page
        .addon=${addon}
        deviceCount=${this.counts.get(id) ?? 0}
      ></voltgate-addon-page>`;
  }

  private onInstalled(text: string): void {
    this.uploading = false;
    void this.run(async () => {
      await this.load();
      this.message = text;
    });
  }

  /** „Nach Updates suchen“ mit drehendem Icon; Fehler zeigt `run` über der Seite */
  private async check(): Promise<void> {
    this.checking = true;
    await this.run(() => this.checkUpdates());
    this.checking = false;
  }

  /**
   * Kataloge neu laden, dann die Liste mit den Updates (Banner unter „Installiert“). Ohne Update eine
   * Meldung als Popup, denn die Suche war ausdrücklich gewünscht; mit einem nicht erreichbaren Katalog
   * als Warnung, weil dessen Addons ungeprüft bleiben.
   */
  private async checkUpdates(): Promise<void> {
    const { catalogs } = await api<CatalogList>("/api/v1/catalogs/refresh", { method: "POST" });
    await this.load();
    const result = checkResult(this.addons, catalogs);
    if (result === "up-to-date") showToast(t("shell.addons.upToDate"));
    if (result === "unchecked") showToast(t("shell.addons.upToDateUnchecked"), "warning");
  }

  private async load(): Promise<void> {
    const [addons, devices] = await Promise.all([
      api<AddonList>("/api/v1/addons"),
      api<DeviceList>("/api/v1/devices"),
    ]);
    this.addons = withLiveStatus(addons.addons, this.liveStatus);
    this.counts = deviceCounts(devices.devices);
    this.loaded = true;
  }

  private replace(updated: AddonInfo): void {
    const addons = this.addons.map((addon) => (addon.id === updated.id ? updated : addon));
    this.addons = withLiveStatus(addons, this.liveStatus);
  }

  /** Status aus dem WS-Thema `addons` übernehmen */
  private applyStatus(list: AddonStatusList): void {
    this.liveStatus = new Map(list.addons.map((entry) => [entry.id, entry]));
    this.addons = withLiveStatus(this.addons, this.liveStatus);
  }

  /** Fehlergrenze der Seite: Laden und „Nach Updates suchen“ */
  private async run(action: () => Promise<void>): Promise<void> {
    try {
      this.error = "";
      this.message = "";
      await action();
    } catch (err) {
      this.error = errorText(err);
    }
  }
}

customElements.define("voltgate-addons-page", AddonsPage);
