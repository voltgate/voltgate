// Karte „Favoriten & Aktiv“ (Entwurf D), für alle Rollen gleich: oben die Favoriten der Sitzung (ohne
// Anmeldung die des ältesten Admins) in der gespeicherten Reihenfolge (`order`, beim Anordnen ziehbar
// über `voltgate-reorder`), ohne Favoriten die geregelten Verbraucher und mit Anmeldung der Hinweis auf
// den Stern; unter einer Linie die übrigen laufenden Verbraucher nach Leistung. Am Desktop ist die Karte
// so hoch wie ihre Zeile (Energiefluss), mobil passen `NARROW_ROWS` Zeilen. Was keinen Platz hat, steht
// ganz unten in „Außerdem an“; Favoriten ohne Platz erreicht „Alle Favoriten“.
import type { Asset, ConsumerStatus, HouseInfo, SiteLive } from "@voltgate/sdk/schema";
import { applyOrder, DragSortController, type ReorderDetail } from "@voltgate/ui";
import { css, html, nothing, type CSSResultGroup } from "lit";
import { DeviceRowsCard, ROW_STYLES } from "./device-rows.js";
import {
  controlledRows,
  favoriteRows,
  fitRows,
  rowOf,
  runningDevices,
  type DeviceRowData,
  type RowAsset,
} from "./favorites-model.js";
import { CARD_MIN_HEIGHT, NARROW_ROWS, RowFitController, rowCapacity } from "./fit.js";

const byAsset = (row: DeviceRowData) => row.asset.id;

/** Zeilen der Karte vor dem Einpassen */
interface CardRows {
  top: DeviceRowData[];
  active: DeviceRowData[];
  /** Oben stehen Favoriten (ziehbar), sonst die geregelten Verbraucher */
  pinned: boolean;
  hint: boolean;
}

export class FavoritesCard extends DeviceRowsCard {
  static override properties = {
    ...DeviceRowsCard.properties,
    assets: { attribute: false },
    favorites: { attribute: false },
    consumers: { attribute: false },
    live: { attribute: false },
    rooms: { attribute: false },
    order: { attribute: false },
  };
  static override styles: CSSResultGroup = [
    ROW_STYLES,
    css`
      :host {
        display: block;
      }
      /* Desktop: Die Höhe gibt die Zeile des Rasters vor, nicht der Inhalt */
      :host(:not([compact])) {
        contain: size;
        min-height: ${CARD_MIN_HEIGHT}px;
      }
      :host(:not([compact])) voltgate-card {
        height: 100%;
        overflow: hidden;
      }
      /* Kräftiger als die Linien zwischen den Zeilen, damit die Gruppen zu erkennen sind */
      hr {
        margin: var(--voltgate-space-2) 0;
        border: 0;
        border-top: 2px solid var(--voltgate-color-border);
      }
      hr + voltgate-device-row {
        border-top: 0;
      }
      .list {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
    `,
  ];
  declare assets: readonly Asset[];
  declare favorites: readonly string[];
  declare consumers: readonly ConsumerStatus[];
  declare live: SiteLive | undefined;
  /** Räume des Hauses für die Statuszeile („Kein Fahrzeug angesteckt · Garage“) */
  declare rooms: HouseInfo["rooms"];
  /** Gespeicherte Reihenfolge der Favoriten */
  declare order: readonly string[];
  private readonly fit = new RowFitController(this, () => this.renderRoot.querySelector(".rows"));

  constructor() {
    super();
    Object.assign(this, { assets: [], favorites: [], consumers: [], live: undefined });
    this.rooms = [];
    this.order = [];
    new DragSortController(this, {
      group: "devices",
      axis: "y",
      onReorder: (order) => {
        const detail: ReorderDetail = { order };
        this.dispatchEvent(new CustomEvent("voltgate-reorder", { detail }));
      },
    });
  }

  override render() {
    const { t } = this.ctx;
    return html`<voltgate-card heading=${t("view-overview.favorites.title")} data-testid="active">
        <voltgate-button
          slot="actions"
          variant="link"
          size="sm"
          @click=${() => this.ctx.navigate("/devices")}
          >${t("view-overview.active.all")}</voltgate-button
        >
        <div class="rows" @voltgate-name-click=${(e: Event) => this.openOutlook(e, this.assets)}>
          ${this.renderError()} ${this.renderRows(this.cardRows())}
        </div>
      </voltgate-card>
      ${this.renderOutlook(this.outlookRow(), this.roomOf(this.outlookAsset))}`;
  }

  /** Gerät des offenen Popups mit Live-Werten (`asset` bleibt dieselbe Referenz) */
  private outlookRow(): DeviceRowData | null {
    const sources = { consumers: this.consumers, live: this.live };
    return this.outlookAsset && rowOf(this.outlookAsset, sources);
  }

  /** Favoriten bzw. geregelte Verbraucher oben, darunter die übrigen laufenden Verbraucher */
  private cardRows(): CardRows {
    const sources = { consumers: this.consumers, live: this.live };
    const favorites = favoriteRows(this.assets, this.favorites, sources);
    const pinned = favorites.length > 0;
    const top = pinned
      ? applyOrder(favorites, byAsset, this.order)
      : controlledRows(this.assets, sources);
    const running = runningDevices(this.assets, top.map(byAsset), this.live);
    const active = running.map((asset) => rowOf(asset, sources));
    return { top, active, pinned, hint: !pinned && Boolean(this.ctx.session().user) };
  }

  private renderRows({ top, active, pinned, hint }: CardRows) {
    const fitted = fitRows(top, active, this.capacity(hint));
    const divider = fitted.top.length > 0 && fitted.active.length > 0;
    const row = (each: DeviceRowData, sortable: boolean) =>
      this.renderRow(each, {
        status: this.rowStatus(each),
        sortable,
        favorite: this.favorites.includes(each.asset.id),
      });
    return html`${hint ? this.renderHint() : nothing}
    ${top.length + active.length === 0 && !hint ? this.renderEmpty() : nothing}
    ${fitted.top.map((each) => row(each, pinned))}
    ${divider ? html`<hr data-testid="active-divider" />` : nothing}
    ${fitted.active.map((each) => row(each, false))}
    ${this.renderOverflow(fitted.others, pinned ? fitted.hiddenTop : 0)}`;
  }

  /** Telefon: feste Zahl; Desktop: was in die gemessene Höhe passt */
  private capacity(hint: boolean): number {
    return this.compact ? NARROW_ROWS : rowCapacity(this.fit.available, hint);
  }

  /** „Kein Fahrzeug angesteckt · Garage“: Begründung bzw. Ladestand und Raum */
  private rowStatus(row: DeviceRowData): string {
    return [this.statusOf(row), this.roomOf(row.asset)].filter(Boolean).join(" · ");
  }

  private roomOf(asset: RowAsset | null): string | undefined {
    return this.rooms.find((each) => each.id === asset?.room)?.name;
  }

  private renderEmpty() {
    return html`<p>${this.ctx.t("view-overview.active.empty")}</p>`;
  }

  private renderHint() {
    return html`<p class="hint" data-testid="favorites-hint">
      ${this.ctx.t("view-overview.favorites.hint")}
    </p>`;
  }

  /** „Außerdem an: Trockner 640 W · Handtuchheizung 120 W“, dahinter „Alle Favoriten“ */
  private renderOverflow(others: readonly DeviceRowData[], hiddenTop: number) {
    if (others.length === 0) return this.renderMore(hiddenTop);
    const list = others.map((row) => `${row.asset.name} ${this.powerOf(row)}`).join(" · ");
    return html`<div class="note">
      <voltgate-icon name="bolt" size="15"></voltgate-icon>
      <span class="list" data-testid="others"
        >${this.ctx.t("view-overview.active.others", { list })}</span
      >${this.renderMore(hiddenTop)}
    </div>`;
  }

  /** „Alle Favoriten“, wenn nicht alle Favoriten Platz haben */
  private renderMore(hidden: number) {
    if (hidden <= 0) return nothing;
    return html`<voltgate-button
      variant="link"
      size="sm"
      data-testid="all-favorites"
      @click=${() => this.ctx.navigate("/devices")}
      >${this.ctx.t("view-overview.favorites.all")}</voltgate-button
    >`;
  }
}

if (!customElements.get("view-overview-favorites"))
  customElements.define("view-overview-favorites", FavoritesCard);
