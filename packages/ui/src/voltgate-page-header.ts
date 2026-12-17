// Kopf einer Seite: Titel, Unterzeile, Rückweg, Aktionen rechts und Reiter darunter.
// Desktop nach `.a-top`, mobil (< 900 px) nach `.a-mh` mit Knopf Sonne/Mond (Ereignis `voltgate-theme-toggle`).
import { css, html, LitElement, nothing } from "lit";
import { defineElement } from "./define.js";
import { uiTexts } from "./texts.js";
import "./voltgate-icon.js";

export class VoltgatePageHeader extends LitElement {
  static override properties = {
    heading: { type: String },
    subtitle: { type: String },
    backHref: { type: String, attribute: "back-href" },
    backLabel: { type: String, attribute: "back-label" },
    theme: { type: String, reflect: true },
    slotted: { state: true },
  };
  declare heading: string;
  declare subtitle: string;
  /** Ziel des Rückwegs „‹ …“, z. B. `#/addons` */
  declare backHref: string;
  declare backLabel: string;
  /** Wirksame Darstellung (`light`, `dark`): zeigt Mond bzw. Sonne */
  declare theme: "light" | "dark";
  declare slotted: { subtitle: boolean; tabs: boolean };

  static override styles = css`
    :host {
      display: block;
      margin: 0 calc(-1 * var(--voltgate-layout-page-x));
    }
    header {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      grid-template-areas: "crumb acts" "title acts" "sub acts";
      column-gap: 16px;
      padding: 22px var(--voltgate-layout-page-x) 14px;
    }
    .crumb {
      grid-area: crumb;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      margin-bottom: 4px;
      justify-self: start;
      color: var(--voltgate-color-primary);
      font-size: var(--voltgate-font-size-meta);
      text-decoration: none;
    }
    h1 {
      grid-area: title;
      margin: 0;
      font-size: var(--voltgate-font-size-title);
      font-weight: var(--voltgate-font-weight-heavy);
      letter-spacing: -0.4px;
      line-height: 1.2;
    }
    .sub {
      grid-area: sub;
      margin: 2px 0 0;
      color: var(--voltgate-color-muted);
      font-size: var(--voltgate-font-size-meta);
    }
    .acts {
      grid-area: acts;
      align-self: end;
      display: flex;
      gap: 8px;
      align-items: center;
    }
    .theme {
      display: none;
      width: 30px;
      height: 30px;
      padding: 0;
      align-items: center;
      justify-content: center;
      border: 1px solid var(--voltgate-color-border);
      border-radius: var(--voltgate-radius-control);
      background: var(--voltgate-color-surface);
      color: var(--voltgate-color-muted);
      cursor: pointer;
    }
    .theme:focus-visible,
    .crumb:focus-visible {
      outline: 3px solid var(--voltgate-color-focus-ring);
      outline-offset: 1px;
    }
    .tabs {
      padding: 0 var(--voltgate-layout-page-x);
      margin-bottom: 16px;
      border-bottom: 1px solid var(--voltgate-color-border);
    }
    [hidden] {
      display: none !important;
    }
    @media (max-width: 899px) {
      :host {
        margin: calc(-1 * var(--voltgate-space-3)) calc(-1 * var(--voltgate-layout-gap))
          var(--voltgate-space-3);
        background: var(--voltgate-color-surface);
        border-bottom: 1px solid var(--voltgate-color-border);
      }
      header {
        grid-template-areas: "crumb crumb" "title acts" "sub sub";
        column-gap: 10px;
        padding: 16px 18px 10px;
      }
      .crumb {
        font-size: var(--voltgate-font-size-sm);
        margin-bottom: 6px;
      }
      h1 {
        font-size: var(--voltgate-font-size-title-mobile);
        letter-spacing: -0.3px;
      }
      .sub {
        font-size: var(--voltgate-font-size-label);
      }
      .acts {
        align-self: center;
      }
      .theme {
        display: inline-flex;
      }
      .tabs {
        padding: 0 18px;
        margin-bottom: 0;
        border-bottom: none;
        overflow-x: auto;
      }
    }
    @media (max-width: 899px) and (pointer: coarse) {
      .theme {
        width: var(--voltgate-layout-touch);
        height: var(--voltgate-layout-touch);
      }
    }
  `;

  constructor() {
    super();
    this.heading = "";
    this.subtitle = "";
    this.backHref = "";
    this.backLabel = "";
    this.theme = "light";
    this.slotted = { subtitle: false, tabs: false };
  }

  override render() {
    return html`<header>
        ${this.renderBack()}
        <h1>${this.heading}</h1>
        <p class="sub" ?hidden=${!this.subtitle && !this.slotted.subtitle}>
          ${this.subtitle}<slot name="subtitle" @slotchange=${this.onSlot}></slot>
        </p>
        <div class="acts"><slot name="actions"></slot>${this.renderTheme()}</div>
      </header>
      <div class="tabs" ?hidden=${!this.slotted.tabs}>
        <slot name="tabs" @slotchange=${this.onSlot}></slot>
      </div>`;
  }

  /** Nur mobil sichtbar; am Desktop schaltet die Seitenleiste */
  private renderTheme() {
    const icon = this.theme === "dark" ? "sun" : "moon";
    return html`<button
      class="theme"
      type="button"
      aria-label=${uiTexts().themeToggle}
      @click=${this.toggleTheme}
    >
      <voltgate-icon name=${icon} size="17"></voltgate-icon>
    </button>`;
  }

  private renderBack() {
    if (!this.backHref) return nothing;
    return html`<a class="crumb" href=${this.backHref}>
      <voltgate-icon name="chev-l" size="14"></voltgate-icon>${this.backLabel || uiTexts().back}
    </a>`;
  }

  private onSlot(event: Event): void {
    const slot = event.target as HTMLSlotElement;
    const filled = slot.assignedNodes({ flatten: true }).length > 0;
    this.slotted = { ...this.slotted, [slot.name]: filled };
  }

  private toggleTheme(): void {
    this.dispatchEvent(new CustomEvent("voltgate-theme-toggle", { bubbles: true, composed: true }));
  }
}

defineElement("voltgate-page-header", VoltgatePageHeader);
