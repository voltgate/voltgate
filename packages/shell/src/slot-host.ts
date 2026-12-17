// Slot-Host `<voltgate-slot name="…">`: rendert die Elemente der Views eines Slots, setzt `ctx` und weitere
// Properties und begrenzt Fehler auf das einzelne Element. Dashboard-Karten lassen sich (als Admin)
// per Drag-and-Drop anordnen; die Reihenfolge speichert der Core in `dashboard.order`. `dashboard.card`
// legt die Karten in ein Raster mit drei Spalten; die erste Zelle füllt die Seite über den Eingang `lead`.
import type { ViewInfo, ViewSlot } from "@voltgate/sdk/schema";
import type { ReorderDetail } from "@voltgate/ui";
import { css, html, LitElement, nothing } from "lit";
import { cardKey, viewStore } from "./addon-loader.js";
import { errorText } from "./errors.js";
import { store, StoreController, t } from "./store.js";
import { createViewContext } from "./view-context.js";

export class VoltgateSlot extends LitElement {
  static override properties = {
    name: { type: String },
    addon: { type: String },
    path: { type: String },
    props: { attribute: false },
    arranging: { state: true },
    error: { state: true },
  };
  static override styles = css`
    :host {
      display: grid;
      gap: var(--voltgate-space-4);
    }
    .bar {
      display: flex;
      justify-content: flex-end;
      margin-bottom: calc(-1 * var(--voltgate-space-2));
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
    .error {
      color: var(--voltgate-color-danger);
      margin: 0;
    }
  `;
  declare name: ViewSlot;
  /** Nur Views dieses Addons (Seiten) */
  declare addon: string;
  /** Pfad einer Seite unter `#/a/<addon>/` */
  declare path: string;
  /** Weitere Properties des Slots, z. B. `{device}` bei `device.detail` */
  declare props: Record<string, unknown>;
  declare arranging: boolean;
  declare error: string;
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
    this.arranging = false;
    this.error = "";
  }

  override connectedCallback(): void {
    super.connectedCallback();
    viewStore.addEventListener("change", this.onViews);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    viewStore.removeEventListener("change", this.onViews);
  }

  override render() {
    const views = this.views();
    const grid = this.name === "dashboard.card";
    if (views.length === 0 && !grid) return nothing;
    const cards = views.map((view) => this.renderView(view));
    return html`${views.length > 0 ? this.renderBar() : nothing}
    ${this.arranging ? this.renderArrange(views) : grid ? this.renderGrid(cards) : cards}
    ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}`;
  }

  /** Raster der Dashboard-Karten; der Eingang `lead` (z. B. „Heute“ der Übersicht) steht vorn */
  private renderGrid(cards: unknown[]) {
    return html`<div class="grid"><slot name="lead"></slot>${cards}</div>`;
  }

  /** Views des Slots; Seiten nur für Addon und Pfad */
  views(): ViewInfo[] {
    const views = viewStore.forSlot(this.name);
    if (this.name !== "page") return views;
    return views.filter((v) => v.addon === this.addon && (v.path ?? "") === this.path);
  }

  private renderBar() {
    const canArrange = this.name === "dashboard.card" && store.info?.session.scope === "admin";
    if (!canArrange) return nothing;
    return html`<div class="bar">
      <voltgate-button variant="link" size="sm" @click=${() => (this.arranging = !this.arranging)}
        >${t(this.arranging ? "shell.dashboard.done" : "shell.dashboard.arrange")}</voltgate-button
      >
    </div>`;
  }

  private renderArrange(views: ViewInfo[]) {
    return html`<voltgate-sortable-list
      handle-label=${t("shell.dashboard.move")}
      .items=${views}
      .keyOf=${cardKey}
      .renderItem=${(view: ViewInfo) => this.renderView(view)}
      @voltgate-reorder=${(event: CustomEvent<ReorderDetail>) => void this.saveOrder(event.detail.order)}
    ></voltgate-sortable-list>`;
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

  /** Fehlergrenze des Anordnens: Meldung unter den Karten */
  private async saveOrder(order: string[]): Promise<void> {
    try {
      this.error = "";
      await viewStore.saveOrder(order);
    } catch (err) {
      this.error = errorText(err);
    }
  }
}

customElements.define("voltgate-slot", VoltgateSlot);
