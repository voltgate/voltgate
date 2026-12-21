// Mobile Reiter unter 900 px: Übersicht · erste Addon-Seite · Verlauf · Mehr als schwebende Pille mit
// Abstand zum Rand, durchscheinend; der aktive Reiter ist eine eigene Pille
import { css, html, LitElement } from "lit";
import { isActive, type NavItem } from "../nav.js";
import { StoreController, t } from "../store.js";

export class VoltgateMobileNav extends LitElement {
  static override properties = { items: { attribute: false }, path: { type: String } };
  declare items: NavItem[];
  declare path: string;

  static override styles = css`
    /* Schwebende Pille über dem Inhalt; der Rand ringsum lässt Tipps zum Inhalt durch */
    :host {
      display: block;
      position: sticky;
      bottom: 0;
      z-index: 10;
      padding: 0 var(--voltgate-space-3) calc(var(--voltgate-space-2) + env(safe-area-inset-bottom));
      pointer-events: none;
    }
    nav {
      display: flex;
      gap: 2px;
      padding: var(--voltgate-space-1);
      border: 1px solid var(--voltgate-color-border);
      border-radius: var(--voltgate-radius-full);
      background: color-mix(in srgb, var(--voltgate-color-surface) 82%, transparent);
      /* Dunkler Schatten in beiden Themen (die Textfarbe wäre im dunklen Thema ein heller Schein) */
      box-shadow: 0 6px 24px color-mix(in srgb, var(--voltgate-color-overlay) 45%, transparent);
      -webkit-backdrop-filter: blur(16px) saturate(180%);
      backdrop-filter: blur(16px) saturate(180%);
      pointer-events: auto;
    }
    a {
      display: flex;
      flex: 1 1 0;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 2px;
      min-width: 0;
      min-height: 52px;
      padding: 0 var(--voltgate-space-1);
      border-radius: var(--voltgate-radius-full);
      color: var(--voltgate-color-muted);
      font-size: var(--voltgate-font-size-caption);
      text-decoration: none;
      transition: background-color 0.15s ease;
    }
    a[aria-current="page"] {
      background: var(--voltgate-color-tint-primary);
      color: var(--voltgate-color-primary);
      font-weight: var(--voltgate-font-weight-bold);
    }
    a:focus-visible {
      outline: 3px solid var(--voltgate-color-focus-ring);
      outline-offset: -3px;
    }
    @media (prefers-reduced-motion: reduce) {
      a {
        transition: none;
      }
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
