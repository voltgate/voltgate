// Slot-Host `<voltgate-slot name="…">`: rendert die Elemente der Views eines Slots, setzt `ctx` und weitere
// Properties und begrenzt Fehler auf das einzelne Element. `dashboard.card` legt die Karten in ein
// Raster mit drei Spalten und gleich hohen Zellen; der Eingang `lead` ist eine Zelle der Seite selbst
// („Heute“). Reihenfolge (`order`), Anordnen (`arranging`) und Einstellungen je Karte (`cardOptions`)
// gibt die Seite vor: Beim Anordnen lassen sich die Zellen mit der Maus ziehen, das Ereignis
// `voltgate-reorder` meldet die neue Reihenfolge. Jede Karte bekommt `arranging` und ihre `options`;
// ändert sie diese (`voltgate-card-options`), meldet der Slot dasselbe Ereignis mit ihrem Schlüssel.
import type { CardOptions, ViewInfo, ViewSlot } from "@voltgate/sdk/schema";
import {
  CARD_OPTIONS_EVENT,
  type CardOptionsChange,
  type CardOptionsDetail,
} from "@voltgate/sdk/view";
import { DragSortController, type ReorderDetail } from "@voltgate/ui";
import { css, html, LitElement, nothing } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { cardKey, cardKeys, LEAD_KEY, viewStore } from "./addon-loader.js";
import { errorText } from "./errors.js";
import { StoreController, t } from "./store.js";
import { createViewContext } from "./view-context.js";

const NO_OPTIONS: CardOptions = Object.freeze({});

export class VoltgateSlot extends LitElement {
  static override properties = {
    name: { type: String },
    addon: { type: String },
    path: { type: String },
    props: { attribute: false },
    order: { attribute: false },
    arranging: { type: Boolean },
    cardOptions: { attribute: false },
  };
  static override styles = css`
    :host {
      display: grid;
      /* Breiter Inhalt einer View (z. B. Text mit nowrap) darf die Seite nicht verbreitern */
      grid-template-columns: minmax(0, 1fr);
      gap: var(--voltgate-space-4);
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: var(--voltgate-layout-gap);
    }
    /*
     * Die Karte füllt ihre Zelle; gleich hoch wird sie mit voltgate-card fill. Die Spalte darf unter
     * die Mindestbreite des Inhalts schrumpfen: Diagramme mit fester Pixelbreite hielten die Karte
     * sonst nach dem Ausklappen der Seitenleiste auf der früheren, größeren Breite.
     */
    .grid > div {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      min-width: 0;
    }
    @media (max-width: 899px) {
      .grid {
        grid-template-columns: minmax(0, 1fr);
      }
    }
    [draggable="true"] {
      cursor: grab;
    }
  `;
  declare name: ViewSlot;
  /** Nur Views dieses Addons (Seiten) */
  declare addon: string;
  /** Pfad einer Seite unter `#/a/<addon>/` */
  declare path: string;
  /** Weitere Properties des Slots, z. B. `{device}` bei `device.detail` */
  declare props: Record<string, unknown>;
  /** Gespeicherte Reihenfolge der Zellen (`lead` und `<addon-id>/<element>`) */
  declare order: readonly string[];
  /** Zellen lassen sich mit der Maus ziehen */
  declare arranging: boolean;
  /** Gespeicherte Einstellungen je Karte (`<addon-id>/<element>`) */
  declare cardOptions: Readonly<Record<string, CardOptions>>;
  private readonly elements = new Map<string, HTMLElement>();
  private readonly failures = new Map<string, string>();
  private readonly onViews = () => this.requestUpdate();

  constructor() {
    super();
    new StoreController(this);
    this.name = "page";
    this.addon = "";
    this.path = "";
    this.props = {};
    this.order = [];
    this.arranging = false;
    this.cardOptions = {};
    new DragSortController(this, {
      group: "cards",
      axis: "x",
      onReorder: (order) => this.reordered(order),
    });
  }

  override connectedCallback(): void {
    super.connectedCallback();
    viewStore.addEventListener("change", this.onViews);
  }

  /**
   * Der Inhalt von `lead` gehört der Seite und liegt im DOM nicht in der Zelle: Der Browser beginnt
   * das Ziehen nur an einem Element, das selbst oder über seine DOM-Vorfahren `draggable` ist
   */
  protected override updated(): void {
    for (const lead of this.querySelectorAll(`:scope > [slot="${LEAD_KEY}"]`)) {
      if (this.arranging) lead.setAttribute("draggable", "true");
      else lead.removeAttribute("draggable");
    }
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    viewStore.removeEventListener("change", this.onViews);
  }

  override render() {
    const views = this.views();
    if (this.name === "dashboard.card") return this.renderGrid(views);
    return views.map((view) => this.renderView(view));
  }

  /** Raster der Dashboard-Karten in der gespeicherten Reihenfolge, je Karte eine Zelle */
  private renderGrid(views: ViewInfo[]) {
    const lead = this.querySelector(':scope > [slot="lead"]') !== null;
    const byKey = new Map(views.map((view) => [cardKey(view), view]));
    return html`<div class="grid">
      ${repeat(
        cardKeys(views, lead, this.order),
        (key) => key,
        (key) => this.renderCell(key, byKey.get(key)),
      )}
    </div>`;
  }

  /** Zelle einer Karte; ohne View der Eingang `lead` der Seite */
  private renderCell(key: string, view: ViewInfo | undefined) {
    return html`<div
      data-sort-group="cards"
      data-sort-key=${key}
      draggable=${this.arranging ? "true" : nothing}
      @voltgate-card-options=${(event: CustomEvent<CardOptionsDetail>) =>
        this.optionsChanged(key, event)}
    >
      ${view ? this.renderView(view) : html`<slot name=${LEAD_KEY}></slot>`}
    </div>`;
  }

  /** Views des Slots; Seiten nur für Addon und Pfad */
  views(): ViewInfo[] {
    const views = viewStore.forSlot(this.name);
    if (this.name !== "page") return views;
    return views.filter((v) => v.addon === this.addon && (v.path ?? "") === this.path);
  }

  private renderView(view: ViewInfo) {
    const key = cardKey(view);
    const failure = viewStore.failed.get(view.addon) ?? this.failures.get(key);
    if (failure) {
      return html`<voltgate-card data-view-error=${view.addon}>
        <p class="error">${t("shell.views.failed", { addon: view.addon, message: failure })}</p>
      </voltgate-card>`;
    }
    return this.elementFor(view, key) ?? nothing;
  }

  /** Element einmal anlegen, danach nur Properties setzen; Fehler beim Anlegen oder Rendern merken */
  private elementFor(view: ViewInfo, key: string): HTMLElement | undefined {
    let element = this.elements.get(key);
    try {
      if (!element) {
        element = document.createElement(view.element);
        this.elements.set(key, element);
        this.guard(element, key);
      }
      const ctx = createViewContext(view.addon, viewStore.settings[view.addon] ?? {});
      const own = (element as { ctx?: unknown }).ctx ?? ctx;
      Object.assign(element, { ...this.props, ...this.cardProps(key), ctx: own });
      return element;
    } catch (err) {
      this.fail(key, err);
      return undefined;
    }
  }

  /** Properties der Dashboard-Karten; die gespeicherten Einstellungen behalten ihre Identität */
  private cardProps(key: string): Record<string, unknown> {
    if (this.name !== "dashboard.card") return {};
    return { arranging: this.arranging, options: this.cardOptions[key] ?? NO_OPTIONS };
  }

  /** Einstellungen einer Karte mit ihrem Schlüssel an die Seite; sie speichert und setzt `cardOptions` */
  private optionsChanged(key: string, event: CustomEvent<CardOptionsDetail>): void {
    event.stopPropagation();
    const detail: CardOptionsChange = { key, options: event.detail.options };
    this.dispatchEvent(new CustomEvent(CARD_OPTIONS_EVENT, { detail }));
  }

  /** Fehler beim Rendern eines Lit-Elements lassen `updateComplete` scheitern */
  private guard(element: HTMLElement, key: string): void {
    const pending = (element as { updateComplete?: Promise<unknown> }).updateComplete;
    pending?.catch((err: unknown) => this.fail(key, err));
  }

  private fail(key: string, err: unknown): void {
    this.failures.set(key, errorText(err));
    this.elements.delete(key);
    this.requestUpdate();
  }

  /** Neue Reihenfolge an die Seite; sie speichert und setzt `order` */
  private reordered(order: string[]): void {
    const detail: ReorderDetail = { order };
    this.dispatchEvent(new CustomEvent("voltgate-reorder", { detail }));
  }
}

customElements.define("voltgate-slot", VoltgateSlot);
