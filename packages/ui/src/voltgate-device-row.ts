// Zeile eines Geräts oder Verbrauchers („.a-li“): Icon in der Farbe der Funktion, Name, Status,
// die Steuerung im Slot `control` und ganz rechts die Leistung (tabellarisch). Zeilen untereinander
// trennt eine Linie in `divider`. Favoriten (`favorite`) tragen oben rechts am Icon einen kleinen Stern.
// Mit `name-action` ist der Name ein Knopf, der im Ruhezustand wie Text aussieht (nur der Mauszeiger
// und der Fokusrahmen per Tastatur zeigen ihn) und `voltgate-name-click` meldet. Der Status bricht um; mit
// `white-space: nowrap` am Element bleibt er einzeilig und endet mit „…“ (ganz im Tooltip).
import { css, html, LitElement, nothing } from "lit";
import { defineElement } from "./define.js";
import { uiTexts } from "./texts.js";
import { toneColor } from "./tone.js";
import "./voltgate-icon.js";
import "./voltgate-star.js";

export type DeviceFunction =
  "grid" | "producer" | "storage" | "consumer" | "measurement" | "service";

/** Farb-Token je Funktion (wie im Energiefluss) */
export const FUNCTION_TONES: Record<DeviceFunction, string> = {
  grid: "grid",
  producer: "pv",
  storage: "battery",
  consumer: "consumer",
  measurement: "home",
  service: "muted",
};

export class VoltgateDeviceRow extends LitElement {
  static override properties = {
    fn: { type: String },
    icon: { type: String },
    name: { type: String },
    status: { type: String },
    power: { type: String },
    favorite: { type: Boolean, reflect: true },
    nameAction: { type: Boolean, attribute: "name-action" },
    nameLabel: { type: String, attribute: "name-label" },
  };
  declare fn: DeviceFunction;
  /** Name eines Icons aus `voltgate-icon` */
  declare icon: string;
  declare name: string;
  /** Zweite Zeile, z. B. die Begründung der Regelung */
  declare status: string;
  /** Leistung als fertiger Text, z. B. „3,7 kW“ */
  declare power: string;
  /** Favorit der Sitzung: Stern am Icon */
  declare favorite: boolean;
  /** Name als Knopf, der `voltgate-name-click` meldet */
  declare nameAction: boolean;
  /** Zugänglicher Name des Knopfs, z. B. „Trockner: Verhalten im Modus Smart“ */
  declare nameLabel: string;

  static override styles = css`
    :host {
      display: flex;
      align-items: center;
      gap: 11px;
      padding: 8px 0;
      border-top: 1px solid var(--voltgate-color-divider);
    }
    :host(:first-child) {
      border-top: 0;
    }
    .icon {
      position: relative;
      display: flex;
      flex: none;
      align-items: center;
      justify-content: center;
      width: 30px;
      height: 30px;
      border-radius: var(--voltgate-radius-control);
      background: color-mix(in srgb, var(--tone) 10%, transparent);
      color: var(--tone);
    }
    /* Stern auf einem Kreis in der Kartenfarbe, damit er sich vom getönten Icon abhebt */
    .favorite {
      position: absolute;
      top: -5px;
      right: -5px;
      display: flex;
      padding: 1px;
      border-radius: var(--voltgate-radius-full);
      background: var(--voltgate-color-surface);
    }
    .text {
      display: flex;
      flex: 1;
      flex-direction: column;
      min-width: 0;
      line-height: 1.3;
    }
    .name {
      overflow: hidden;
      font-weight: var(--voltgate-font-weight-bold);
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    /* Knopf ohne eigenes Aussehen: gleiche Schrift wie der Name, nur so breit wie der Text */
    button.name {
      align-self: flex-start;
      max-width: 100%;
      padding: 0;
      border: 0;
      border-radius: var(--voltgate-radius-control);
      background: none;
      color: inherit;
      font: inherit;
      font-weight: var(--voltgate-font-weight-bold);
      text-align: left;
      cursor: pointer;
    }
    button.name:focus {
      outline: none;
    }
    button.name:focus-visible {
      outline: 3px solid var(--voltgate-color-focus-ring);
      outline-offset: 2px;
    }
    .status {
      overflow: hidden;
      text-overflow: ellipsis;
      color: var(--voltgate-color-muted);
      font-size: var(--voltgate-font-size-hint);
    }
    .power {
      min-width: 58px;
      font-size: var(--voltgate-font-size-control);
      font-variant-numeric: tabular-nums;
      font-weight: var(--voltgate-font-weight-bold);
      text-align: right;
    }
  `;

  constructor() {
    super();
    this.fn = "consumer";
    this.icon = "plug";
    this.name = "";
    this.status = "";
    this.power = "";
    this.favorite = false;
    this.nameAction = false;
    this.nameLabel = "";
  }

  override render() {
    const tone = toneColor(FUNCTION_TONES[this.fn] ?? "consumer");
    return html`<span class="icon" style="--tone: ${tone}"
        ><voltgate-icon name=${this.icon} size="17"></voltgate-icon>${this.renderFavorite()}</span
      >
      <span class="text">
        ${this.renderName()}
        ${this.status ? html`<span class="status" title=${this.status}>${this.status}</span>` : nothing}
      </span>
      <slot name="control"></slot>
      ${this.power ? html`<span class="power">${this.power}</span>` : nothing}`;
  }

  private renderName() {
    if (!this.nameAction) return html`<span class="name">${this.name}</span>`;
    return html`<button
      type="button"
      class="name"
      aria-label=${this.nameLabel || nothing}
      @click=${this.onName}
    >
      ${this.name}
    </button>`;
  }

  /** Klick auf den Namen: eigenes Ereignis, der Klick selbst geht nicht weiter */
  private onName(event: Event): void {
    event.stopPropagation();
    this.dispatchEvent(new CustomEvent("voltgate-name-click", { bubbles: true, composed: true }));
  }

  private renderFavorite() {
    if (!this.favorite) return nothing;
    const label = uiTexts().favorite;
    return html`<span class="favorite" role="img" aria-label=${label} title=${label}
      ><voltgate-star static pressed size="11"></voltgate-star
    ></span>`;
  }
}

defineElement("voltgate-device-row", VoltgateDeviceRow);
