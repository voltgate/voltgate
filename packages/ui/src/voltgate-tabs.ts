// Reiter als Navigation zwischen Unterseiten (Links, `aria-current="page"` am aktiven); nach `.a-tabs`
import { css, html, LitElement } from "lit";
import { defineElement } from "./define.js";

export interface TabLink {
  href: string;
  label: string;
  active?: boolean;
}

export class VoltgateTabs extends LitElement {
  static override properties = { tabs: { attribute: false }, label: { type: String } };
  declare tabs: TabLink[];
  /** Name der Navigation für Screenreader */
  declare label: string;

  static override styles = css`
    :host {
      display: block;
    }
    nav {
      display: flex;
      gap: 4px;
      overflow-x: auto;
      scrollbar-width: none;
    }
    a {
      padding: 8px 12px;
      margin-bottom: -1px;
      border-bottom: 2px solid transparent;
      color: var(--voltgate-color-muted);
      font-size: var(--voltgate-font-size-sm);
      text-decoration: none;
      white-space: nowrap;
    }
    a[aria-current="page"] {
      color: var(--voltgate-color-text);
      border-bottom-color: var(--voltgate-color-primary);
      font-weight: var(--voltgate-font-weight-bold);
    }
    a:focus-visible {
      outline: 3px solid var(--voltgate-color-focus-ring);
      outline-offset: -3px;
    }
    @media (pointer: coarse) {
      a {
        display: inline-flex;
        align-items: center;
        min-height: var(--voltgate-layout-touch);
        box-sizing: border-box;
      }
    }
  `;

  constructor() {
    super();
    this.tabs = [];
    this.label = "";
  }

  override render() {
    return html`<nav aria-label=${this.label}>
      ${this.tabs.map(
        (tab) =>
          html`<a href=${tab.href} aria-current=${tab.active ? "page" : "false"}>${tab.label}</a>`,
      )}
    </nav>`;
  }
}

defineElement("voltgate-tabs", VoltgateTabs);
