// Slot-Host `<voltgate-slot name="…">`: rendert die Elemente der Views eines Slots, setzt `ctx` und weitere
// Properties und begrenzt Fehler auf das einzelne Element. `dashboard.card` legt die Karten in ein
// Raster mit drei Spalten; der Eingang `lead` ist eine Zelle der Seite selbst („Heute“). Reihenfolge
// (`order`) und Anordnen (`arranging`) gibt die Seite vor: Beim Anordnen lassen sich die Zellen mit
// der Maus ziehen, das Ereignis `voltgate-reorder` meldet die neue Reihenfolge.
import type { ViewInfo, ViewSlot } from "@voltgate/sdk/schema";
import { DragSortController, type ReorderDetail } from "@voltgate/ui";
import { css, html, LitElement, nothing } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { cardKey, cardKeys, LEAD_KEY, viewStore } from "./addon-loader.js";
import { errorText } from "./errors.js";
import { StoreController, t } from "./store.js";
import { createViewContext } from "./view-context.js";

export class VoltgateSlot extends LitElement {
  static override properties = {
    name: { type: String },
    addon: { type: String },
    path: { type: String },
    props: { attribute: false },
    order: { attribute: false },
    arranging: { type: Boolean },
  };
  static override styles = css`
    :host {
      display: grid;
      gap: var(--voltgate-space-4);
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: var(--voltgate-layout-gap);
      align-items: start;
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
        (key) => {
          const view = byKey.get(key);
          return html`<div
            data-sort-group="cards"
            data-sort-key=${key}
            draggable=${this.arranging ? "true" : nothing}
          >
            ${view ? this.renderView(view) : html`<slot name=${LEAD_KEY}></slot>`}
          </div>`;
        },
      )}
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
      Object.assign(element, { ...this.props, ctx: (element as { ctx?: unknown }).ctx ?? ctx });
      return element;
    } catch (err) {
      this.fail(key, err);
      return undefined;
    }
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
