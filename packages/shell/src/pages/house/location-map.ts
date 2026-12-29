// Karte mit Pin für Haus › Standort: Kacheln aus `tileUrl` (lädt der Browser, mit Referer `origin`
// nach den Regeln von OpenStreetMap), Zoom über +/−, Verschieben per Ziehen, Pin per Ziehen, Klick
// oder Pfeiltasten. Meldet `voltgate-pin {lat, lon}`; die Attribution steht immer sichtbar unten rechts.
import { css, html, LitElement, nothing, type PropertyValues } from "lit";
import { StoreController, t } from "../../store.js";
import {
  clampZoom,
  moveBy,
  offsetOf,
  pointAt,
  tilesFor,
  tileUrlOf,
  type LatLon,
  type Point,
} from "./map-math.js";

const NS = "shell.house.location";
/** Ohne Standort: Deutschland im Überblick */
const OVERVIEW = { center: { lat: 51.1657, lon: 10.4515 }, zoom: 5 };
const PIN_ZOOM = 16;
const KEY_STEP_PX = 10;
const DRAG_THRESHOLD_PX = 4;
const COPYRIGHT_URL = "https://www.openstreetmap.org/copyright";
const ARROWS: Record<string, Point> = {
  ArrowLeft: { x: -KEY_STEP_PX, y: 0 },
  ArrowRight: { x: KEY_STEP_PX, y: 0 },
  ArrowUp: { x: 0, y: -KEY_STEP_PX },
  ArrowDown: { x: 0, y: KEY_STEP_PX },
};

interface Drag {
  start: Point;
  center: LatLon;
  onPin: boolean;
  moved: boolean;
}

/** Gleich bis auf die Rundung der Seite (fünf Stellen) */
function near(a: LatLon, b: LatLon): boolean {
  return Math.abs(a.lat - b.lat) < 1e-5 && Math.abs(a.lon - b.lon) < 1e-5;
}

export interface PinDetail {
  lat: number;
  lon: number;
}

export class LocationMap extends LitElement {
  static override properties = {
    lat: { type: Number },
    lon: { type: Number },
    zoom: { type: Number },
    tileUrl: { type: String, attribute: "tile-url" },
    center: { state: true },
    size: { state: true },
    loaded: { state: true },
    failed: { state: true },
  };
  static override styles = css`
    :host {
      display: block;
    }
    .map {
      position: relative;
      height: 230px;
      overflow: hidden;
      border: 1px solid var(--voltgate-color-border);
      border-radius: var(--voltgate-radius-control);
      background: var(--voltgate-color-neutral-subtle);
      touch-action: none;
      cursor: grab;
      user-select: none;
    }
    .tile {
      position: absolute;
      width: 256px;
      height: 256px;
      pointer-events: none;
    }
    .zoom {
      position: absolute;
      top: var(--voltgate-space-2);
      left: var(--voltgate-space-2);
      display: grid;
      gap: var(--voltgate-space-1);
    }
    .zoom button,
    .pin {
      display: flex;
      align-items: center;
      justify-content: center;
      border: 1px solid var(--voltgate-color-border);
      background: var(--voltgate-color-surface);
      color: var(--voltgate-color-text);
      cursor: pointer;
    }
    .zoom button {
      width: 30px;
      height: 30px;
      border-radius: var(--voltgate-radius-control);
    }
    .pin {
      position: absolute;
      width: 32px;
      height: 32px;
      margin: -32px 0 0 -16px;
      padding: 0;
      border: 0;
      background: none;
      color: var(--voltgate-color-primary);
      cursor: grab;
    }
    :is(.zoom button, .pin):focus-visible {
      outline: 3px solid var(--voltgate-color-focus-ring);
    }
    .attribution {
      position: absolute;
      right: 0;
      bottom: 0;
      padding: var(--voltgate-space-0-5) var(--voltgate-space-1-5);
      background: var(--voltgate-color-surface);
      color: var(--voltgate-color-text);
      font-size: var(--voltgate-font-size-hint);
    }
    .unavailable {
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: var(--voltgate-space-3);
      color: var(--voltgate-color-muted);
      text-align: center;
      pointer-events: none;
    }
    @media (max-width: 899px) {
      .map {
        height: 240px;
      }
    }
  `;
  declare lat: number | null;
  declare lon: number | null;
  declare zoom: number;
  declare tileUrl: string;
  declare center: LatLon;
  declare size: { width: number; height: number };
  declare loaded: number;
  declare failed: number;
  private drag: Drag | undefined;
  /** Zuletzt selbst gemeldeter Pin: Die Antwort des Elternteils verschiebt die Karte nicht */
  private ownPin: PinDetail | undefined;
  private readonly resize = new ResizeObserver(([entry]) => this.measure(entry));

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, {
      lat: null,
      lon: null,
      zoom: PIN_ZOOM,
      tileUrl: "",
      loaded: 0,
      failed: 0,
    });
    Object.assign(this, { center: OVERVIEW.center, size: { width: 600, height: 230 } });
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.resize.observe(this);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.resize.disconnect();
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("tileUrl")) Object.assign(this, { loaded: 0, failed: 0 });
    if (!changed.has("lat") && !changed.has("lon")) return;
    const pin = this.pin;
    if (!pin) {
      if (!this.hasUpdated) Object.assign(this, OVERVIEW);
      return;
    }
    if (this.ownPin && near(this.ownPin, pin)) return;
    this.center = pin;
    if (!this.hasUpdated || this.zoom < PIN_ZOOM) this.zoom = PIN_ZOOM;
  }

  private get pin(): LatLon | undefined {
    const { lat, lon } = this;
    return typeof lat === "number" && typeof lon === "number" ? { lat, lon } : undefined;
  }

  override render() {
    return html`<div
      class="map"
      @pointerdown=${this.onDown}
      @pointermove=${this.onMove}
      @pointerup=${this.onUp}
      @pointercancel=${this.onCancel}
    >
      ${this.renderTiles()} ${this.renderPin()} ${this.renderZoom()}
      ${
        this.failed > 0 && this.loaded === 0
          ? html`<p class="unavailable" role="status">${t(`${NS}.mapUnavailable`)}</p>`
          : nothing
      }
      <a class="attribution" href=${COPYRIGHT_URL} target="_blank" rel="noopener noreferrer"
        >${t(`${NS}.attribution`)}</a
      >
    </div>`;
  }

  private renderTiles() {
    const { width, height } = this.size;
    return tilesFor(this.center, this.zoom, width, height).map(
      (tile) =>
        html`<img
          class="tile"
          src=${tileUrlOf(this.tileUrl, tile.z, tile.x, tile.y)}
          style="left:${tile.left}px;top:${tile.top}px"
          referrerpolicy="origin"
          alt=""
          loading="lazy"
          draggable="false"
          @load=${() => this.loaded++}
          @error=${() => this.failed++}
        />`,
    );
  }

  private renderPin() {
    const pin = this.pin;
    if (!pin) return nothing;
    const at = offsetOf(pin, this.center, this.zoom, this.size);
    return html`<button
      class="pin"
      data-pin
      style="left:${at.x}px;top:${at.y}px"
      aria-label=${t(`${NS}.pin`)}
      @keydown=${this.onPinKey}
    >
      <voltgate-icon name="pin" size="32" stroke="2"></voltgate-icon>
    </button>`;
  }

  private renderZoom() {
    return html`<div class="zoom">
      <button aria-label=${t(`${NS}.zoomIn`)} data-zoom="in" @click=${() => this.zoomBy(1)}>
        <voltgate-icon name="plus" size="16"></voltgate-icon>
      </button>
      <button aria-label=${t(`${NS}.zoomOut`)} data-zoom="out" @click=${() => this.zoomBy(-1)}>
        <voltgate-icon name="minus" size="16"></voltgate-icon>
      </button>
    </div>`;
  }

  private zoomBy(delta: number): void {
    this.zoom = clampZoom(this.zoom + delta);
  }

  private measure(entry: ResizeObserverEntry | undefined): void {
    const map = this.renderRoot.querySelector(".map");
    const width = entry?.contentRect.width ?? 0;
    if (width > 0) this.size = { width, height: map?.clientHeight || this.size.height };
  }

  private readonly onPinKey = (event: KeyboardEvent) => {
    const step = ARROWS[event.key];
    const pin = this.pin;
    if (!step || !pin) return;
    event.preventDefault();
    const at = offsetOf(pin, this.center, this.zoom, this.size);
    this.setPin({ x: at.x + step.x, y: at.y + step.y });
  };

  private readonly onDown = (event: PointerEvent) => {
    if ((event.target as Element).closest(".zoom, .attribution")) return;
    const onPin = Boolean((event.target as Element).closest("[data-pin]"));
    this.drag = { start: this.local(event), center: this.center, onPin, moved: false };
    (event.currentTarget as Element).setPointerCapture?.(event.pointerId);
  };

  private readonly onMove = (event: PointerEvent) => {
    const drag = this.drag;
    if (!drag) return;
    const at = this.local(event);
    const dx = at.x - drag.start.x;
    const dy = at.y - drag.start.y;
    if (!drag.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
    drag.moved = true;
    if (drag.onPin) this.setPin(at);
    else this.center = moveBy(drag.center, dx, dy, this.zoom);
  };

  /** Klick ohne Ziehen setzt den Pin */
  private readonly onUp = (event: PointerEvent) => {
    const drag = this.drag;
    this.drag = undefined;
    if (drag && !drag.moved && !drag.onPin) this.setPin(this.local(event));
  };

  private readonly onCancel = () => {
    this.drag = undefined;
  };

  private local(event: PointerEvent): Point {
    const box = this.renderRoot.querySelector(".map")?.getBoundingClientRect();
    return { x: event.clientX - (box?.left ?? 0), y: event.clientY - (box?.top ?? 0) };
  }

  private setPin(at: Point): void {
    const { lat, lon } = pointAt(at, this.center, this.zoom, this.size);
    this.ownPin = { lat, lon };
    Object.assign(this, { lat, lon });
    const detail: PinDetail = { lat, lon };
    this.dispatchEvent(new CustomEvent("voltgate-pin", { detail, bubbles: true, composed: true }));
  }
}

customElements.define("voltgate-location-map", LocationMap);
