// Seitenleiste ab 900 px nach Entwurf A („.a-side“): Logo, Haus-Chip mit Uhrzeit, Gruppen „Betrieb“ und
// „Verwaltung“, unten Hell|Dunkel, Einklappen und der Benutzerblock. Eingeklappt (64 px) nur Symbole mit Tooltip.
import type { Theme } from "@voltgate/sdk/view";
import { html, LitElement, nothing } from "lit";
import { isActive, type NavItem, type NavModel } from "../nav.js";
import { store, StoreController, t } from "../store.js";
import { timezone } from "../view-context.js";
import { sidebarStyles } from "./sidebar-styles.js";
import "./user-block.js";

/** Uhrzeit HH:MM in der Zeitzone der Anlage */
export function clockText(now: Date, locale: string, timeZone: string): string {
  return new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", timeZone }).format(
    now,
  );
}

export class VoltgateSidebar extends LitElement {
  static override properties = {
    model: { attribute: false },
    path: { type: String },
    collapsed: { type: Boolean, reflect: true },
    theme: { type: String },
    authenticated: { type: Boolean },
  };
  static override styles = sidebarStyles;
  declare model: NavModel;
  declare path: string;
  declare collapsed: boolean;
  declare theme: Theme;
  declare authenticated: boolean;
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor() {
    super();
    new StoreController(this);
    this.model = { run: [], admin: [], mobile: [] };
    this.path = "";
    this.collapsed = false;
    this.theme = "light";
    this.authenticated = false;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    // Die Shell zeigt die Uhrzeit selbst (die Uhr-Regel des Cores gilt hier nicht)
    this.timer = setInterval(() => this.requestUpdate(), 10_000);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    clearInterval(this.timer);
  }

  override render() {
    return html`<nav aria-label=${t("shell.nav.label")}>
      ${this.renderLogo()} ${this.collapsed ? nothing : this.renderHouse()}
      ${this.renderGroup("shell.nav.run", this.model.run)}
      ${
        this.model.admin.length > 0
          ? this.renderGroup("shell.nav.admin", this.model.admin)
          : nothing
      }
      <div class="foot">${this.renderThemeSwitch()} ${this.renderCollapse()}</div>
      <voltgate-user-block
        ?authenticated=${this.authenticated}
        ?collapsed=${this.collapsed}
      ></voltgate-user-block>
    </nav>`;
  }

  private renderLogo() {
    return html`<div class="logo">
      <span class="mark"><voltgate-icon name="bolt" size="18"></voltgate-icon></span>
      ${this.collapsed ? nothing : html`<span>${t("shell.appName")}</span>`}
    </div>`;
  }

  private renderHouse() {
    const time = clockText(new Date(), store.i18n.locale, timezone());
    return html`<div class="house">
      <voltgate-icon name="home" size="16"></voltgate-icon>
      <span class="name" data-testid="house-name"
        >${store.info?.houseName ?? t("shell.house.chip")}</span
      >
      <span class="time" data-testid="clock">${time}</span>
    </div>`;
  }

  private renderGroup(label: string, items: NavItem[]) {
    const heading = this.collapsed
      ? html`<div class="sep" role="presentation"></div>`
      : html`<div class="group">${t(label)}</div>`;
    return html`${heading}${items.map((item) => this.renderItem(item))}`;
  }

  private renderItem(item: NavItem) {
    const active = isActive(item, this.path);
    const label = t(item.label);
    return html`<a
      class="item"
      href="#${item.path}"
      aria-current=${active ? "page" : "false"}
      aria-label=${this.collapsed ? label : nothing}
    >
      <voltgate-icon name=${item.icon} size=${this.collapsed ? 19 : 18}></voltgate-icon>
      ${this.collapsed ? this.renderMiniExtras(item, label) : this.renderLabel(item, label)}
    </a>`;
  }

  private renderLabel(item: NavItem, label: string) {
    const count = item.count ? html`<span class="count">${item.count}</span>` : nothing;
    return html`<span class="label">${label}</span>${count}`;
  }

  /** Eingeklappt: Punkt bei Hinweisen (Updates) und Tooltip bei Hover und Fokus */
  private renderMiniExtras(item: NavItem, label: string) {
    const dot = item.dot && item.count ? html`<span class="dot"></span>` : nothing;
    return html`${dot}<span class="tip" aria-hidden="true">${label}</span>`;
  }

  private renderThemeSwitch() {
    if (this.collapsed) {
      const next: Theme = this.theme === "dark" ? "light" : "dark";
      return html`<button
        class="icon-button"
        aria-label=${t("shell.theme.toggle")}
        @click=${() => this.setTheme(next)}
      >
        <voltgate-icon name=${this.theme === "dark" ? "sun" : "moon"} size="16"></voltgate-icon>
      </button>`;
    }
    return html`<span class="theme" role="group" aria-label=${t("shell.theme.label")}>
      ${this.themeButton("light", "sun")}${this.themeButton("dark", "moon")}
    </span>`;
  }

  private themeButton(theme: Theme, icon: string) {
    return html`<button aria-pressed=${this.theme === theme} @click=${() => this.setTheme(theme)}>
      <voltgate-icon name=${icon} size="14"></voltgate-icon>${t(`shell.theme.${theme}`)}
    </button>`;
  }

  private renderCollapse() {
    const label = t(this.collapsed ? "shell.nav.expand" : "shell.nav.collapse");
    return html`<button
      class="icon-button collapse"
      aria-label=${label}
      aria-expanded=${!this.collapsed}
      @click=${this.toggleCollapsed}
    >
      <voltgate-icon name=${this.collapsed ? "panel-r" : "panel-l"} size="17"></voltgate-icon>
    </button>`;
  }

  private setTheme(theme: Theme): void {
    this.dispatchEvent(
      new CustomEvent("voltgate-theme-set", { detail: { theme }, bubbles: true, composed: true }),
    );
  }

  private toggleCollapsed(): void {
    this.dispatchEvent(
      new CustomEvent("voltgate-sidebar-collapse", {
        detail: { collapsed: !this.collapsed },
        bubbles: true,
        composed: true,
      }),
    );
  }
}

customElements.define("voltgate-sidebar", VoltgateSidebar);
