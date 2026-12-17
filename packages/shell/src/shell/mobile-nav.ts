// Mobile Reiter unter 900 px nach Entwurf A („.a-mn“): Übersicht · erste Addon-Seite · Verlauf · Mehr
import { css, html, LitElement } from "lit";
import { isActive, type NavItem } from "../nav.js";
import { StoreController, t } from "../store.js";

export class VoltgateMobileNav extends LitElement {
  static override properties = { items: { attribute: false }, path: { type: String } };
  declare items: NavItem[];
  declare path: string;

  static override styles = css`
    :host {
      display: block;
      position: sticky;
      bottom: 0;
      z-index: 10;
    }
    nav {
      display: flex;
      padding: 6px 4px calc(6px + env(safe-area-inset-bottom));
      background: var(--voltgate-color-surface);
      border-top: 1px solid var(--voltgate-color-border);
    }
    a {
      display: flex;
      flex: 1 1 0;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 2px;
      min-width: 0;
      min-height: var(--voltgate-layout-touch);
      color: var(--voltgate-color-muted);
      font-size: var(--voltgate-font-size-caption);
      text-decoration: none;
    }
    a[aria-current="page"] {
      color: var(--voltgate-color-primary);
      font-weight: var(--voltgate-font-weight-bold);
    }
    a:focus-visible {
      outline: 3px solid var(--voltgate-color-focus-ring);
      outline-offset: -3px;
    }
    /* Beschriftung kürzen statt die Seite zu verbreitern */
    .label {
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  `;

  constructor() {
    super();
    new StoreController(this);
    this.items = [];
    this.path = "";
  }

  override render() {
    // Seiten ohne eigenen Reiter (z. B. Verwaltung) gehören zu „Mehr“
    const elsewhere = !this.items.some((item) => isActive(item, this.path));
    return html`<nav aria-label=${t("shell.nav.tabs")}>
      ${this.items.map((item) => this.renderItem(item, elsewhere && item.path === "/more"))}
    </nav>`;
  }

  private renderItem(item: NavItem, fallback: boolean) {
    const active = fallback || isActive(item, this.path);
    return html`<a href="#${item.path}" aria-current=${active ? "page" : "false"}>
      <voltgate-icon name=${item.icon} size="22"></voltgate-icon>
      <span class="label">${t(item.label)}</span>
    </a>`;
  }
}

customElements.define("voltgate-mobile-nav", VoltgateMobileNav);
