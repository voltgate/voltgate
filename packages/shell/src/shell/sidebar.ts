// Seitenleiste ab 900 px nach Entwurf A („.a-side“): Logo mit Einklappen rechts daneben, Haus-Chip mit
// Symbol für den Schattenbetrieb, Gruppen „Betrieb“ und „Verwaltung“, unten der Benutzerblock mit Hell/Dunkel.
// Eingeklappt (64 px) nur Symbole mit Tooltip; ein Klick auf das Logo klappt die Leiste wieder aus.
import type { ControlSummary } from "@voltgate/sdk/schema";
import type { Theme } from "@voltgate/sdk/view";
import { html, LitElement, nothing } from "lit";
import { isActive, type NavItem, type NavModel } from "../nav.js";
import { store, StoreController, t } from "../store.js";
import { subscribe } from "../ws.js";
import { sidebarStyles } from "./sidebar-styles.js";
import "./user-block.js";

/** Schattenbetrieb läuft, solange die Regelung nur entscheidet und nicht schaltet (`dryRun`) */
export function isShadowMode(summary: unknown): boolean {
  return (summary as ControlSummary | null)?.dryRun === true;
}

export class VoltgateSidebar extends LitElement {
  static override properties = {
    model: { attribute: false },
    path: { type: String },
    collapsed: { type: Boolean, reflect: true },
    theme: { type: String },
    authenticated: { type: Boolean },
    shadowMode: { state: true },
  };
  static override styles = sidebarStyles;
  declare model: NavModel;
  declare path: string;
  declare collapsed: boolean;
  declare theme: Theme;
  declare authenticated: boolean;
  declare shadowMode: boolean;
  private stopControl: (() => void) | undefined;

  constructor() {
    super();
    new StoreController(this);
    this.model = { run: [], admin: [], mobile: [] };
    this.path = "";
    this.collapsed = false;
    this.theme = "light";
    this.authenticated = false;
    this.shadowMode = false;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    // Gleicher Socket wie die übrigen Themen der Shell
    this.stopControl = subscribe("control", (summary) => {
      this.shadowMode = isShadowMode(summary);
    });
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stopControl?.();
    this.stopControl = undefined;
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
      <voltgate-user-block ?authenticated=${this.authenticated} ?collapsed=${this.collapsed}
        >${this.renderThemeToggle()}</voltgate-user-block
      >
    </nav>`;
  }

  /** Ausgeklappt: Logo, Name und Einklappen ganz rechts; eingeklappt ist das Logo der Knopf zum Ausklappen */
  private renderLogo() {
    const mark = html`<span class="mark"
      ><voltgate-icon name="bolt" size="18"></voltgate-icon
    ></span>`;
    if (this.collapsed) return this.collapseButton("logo logo-button", mark);
    return html`<div class="logo">
      ${mark}<span class="app-name">${t("shell.appName")}</span>
      ${this.collapseButton(
        "icon-button",
        html`<voltgate-icon name="panel-l" size="17"></voltgate-icon>`,
      )}
    </div>`;
  }

  /** Ein Knopf für beide Richtungen: Beschriftung und `aria-expanded` folgen dem Zustand */
  private collapseButton(className: string, content: unknown) {
    return html`<button
      class=${className}
      aria-label=${t(this.collapsed ? "shell.nav.expand" : "shell.nav.collapse")}
      aria-expanded=${!this.collapsed}
      @click=${this.toggleCollapsed}
    >
      ${content}
    </button>`;
  }

  /** Haus-Chip: führt immer zur Übersicht; der Name unterscheidet ihn vom Menüpunkt „Haus“ */
  private renderHouse() {
    const name = store.info?.houseName ?? t("shell.house.chip");
    const label = [t("shell.house.overview", { name })];
    if (this.shadowMode) label.push(t("shell.house.shadow"));
    return html`<a
      class="house"
      href="#/overview"
      aria-label=${label.join(". ")}
      data-testid="house-chip"
    >
      <voltgate-icon name="home" size="16"></voltgate-icon>
      <span class="name" data-testid="house-name">${name}</span>
      ${this.shadowMode ? this.renderShadowMark() : nothing}
    </a>`;
  }

  /** Symbol statt Text: voltgate beobachtet nur und schaltet nicht */
  private renderShadowMark() {
    const label = t("shell.house.shadow");
    return html`<span
      class="shadow-mark"
      role="img"
      aria-label=${label}
      title=${label}
      data-testid="shadow-mode"
    >
      <voltgate-icon name="eye" size="14"></voltgate-icon>
    </span>`;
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

  /** Nur das Symbol: Mond im hellen, Sonne im dunklen Design (wie im Seitenkopf mobil) */
  private renderThemeToggle() {
    const next: Theme = this.theme === "dark" ? "light" : "dark";
    return html`<button
      slot="action"
      class="icon-button"
      aria-label=${t("shell.theme.toggle")}
      @click=${() => this.setTheme(next)}
    >
      <voltgate-icon name=${this.theme === "dark" ? "sun" : "moon"} size="16"></voltgate-icon>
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
