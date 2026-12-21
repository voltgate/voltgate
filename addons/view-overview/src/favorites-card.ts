// Karte „Favoriten & Aktiv“ (Entwurf A, `favorites_card`). Admin und ohne Anmeldung: die Favoriten
// der Sitzung (ohne Anmeldung die des ältesten Admins), egal ob sie laufen; ohne Favoriten die
// geregelten Verbraucher und ein Hinweis auf den Stern; darunter „Außerdem an“. Mobil höchstens drei
// Favoriten und „Alle Favoriten“. User: oben die eigenen Favoriten (ohne Favoriten der Hinweis auf
// den Stern), unter einer Linie die übrigen laufenden Verbraucher. Die Favoriten stehen in der
// gespeicherten Reihenfolge (`order`) und lassen sich beim Anordnen ziehen (`voltgate-reorder`).
import type { Asset, ConsumerStatus, HouseInfo, SiteLive } from "@voltgate/sdk/schema";
import { applyOrder, DragSortController, type ReorderDetail } from "@voltgate/ui";
import { css, html, nothing, type CSSResultGroup } from "lit";
import { DeviceRowsCard, ROW_STYLES } from "./device-rows.js";
import {
  controlledRows,
  favoriteRows,
  othersOn,
  rowOf,
  runningDevices,
  type DeviceRowData,
} from "./favorites-model.js";
import { powerText } from "./format.js";

/** Favoriten auf dem Telefon */
const COMPACT_LIMIT = 3;

const byAsset = (row: DeviceRowData) => row.asset.id;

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
      hr {
        margin: var(--voltgate-space-2) 0;
        border: 0;
        border-top: 1px solid var(--voltgate-color-divider);
      }
    `,
  ];
  declare assets: readonly Asset[];
  declare favorites: readonly string[];
  declare consumers: readonly ConsumerStatus[];
  declare live: SiteLive | undefined;
  /** Räume des Hauses für die Statuszeile der User („3,7 kW · Garage“) */
  declare rooms: HouseInfo["rooms"];
  /** Gespeicherte Reihenfolge der Geräte oben */
  declare order: readonly string[];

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
    const user = this.ctx.session().user?.role === "user";
    return html`<voltgate-card heading=${t("view-overview.favorites.title")} data-testid="active">
      <voltgate-button
        slot="actions"
        variant="link"
        size="sm"
        @click=${() => this.ctx.navigate("/devices")}
        >${t("view-overview.active.all")}</voltgate-button
      >
      ${user ? this.renderUser() : this.renderFavorites()} ${this.renderError()}
    </voltgate-card>`;
  }

  private sources() {
    return { consumers: this.consumers, live: this.live };
  }

  /** Admin und ohne Anmeldung: Favoriten bzw. geregelte Verbraucher, „Außerdem an“ */
  private renderFavorites() {
    const favorites = favoriteRows(this.assets, this.favorites, this.sources());
    const sortable = favorites.length > 0;
    const rows = sortable
      ? applyOrder(favorites, byAsset, this.order)
      : controlledRows(this.assets, this.sources());
    const shown = this.compact ? rows.slice(0, COMPACT_LIMIT) : rows;
    return html`${this.renderEmpty(rows)}
    ${shown.map((row) => this.renderRow(row, this.renderControl(row), { sortable }))}
    ${this.renderMore(rows.length - shown.length)} ${this.renderOthers(rows)}`;
  }

  /** User: eigene Favoriten (ohne sie der Hinweis), Linie, übrige laufende Verbraucher */
  private renderUser() {
    const all = favoriteRows(this.assets, this.favorites, this.sources());
    const favorites = applyOrder(all, byAsset, this.order);
    const running = runningDevices(this.assets, favorites.map(byAsset), this.live);
    const shown = this.compact ? favorites.slice(0, COMPACT_LIMIT) : favorites;
    const top = (row: DeviceRowData) => ({ status: this.favoriteStatus(row), power: "" });
    return html`${favorites.length === 0 ? this.renderHint() : nothing}
    ${shown.map((row) =>
      this.renderRow(row, this.renderControl(row), { ...top(row), sortable: true }),
    )}
    ${this.renderMore(favorites.length - shown.length)}
    ${favorites.length > 0 && running.length > 0 ? html`<hr data-testid="active-divider" />` : nothing}
    ${running.map((asset) => this.renderRunning(rowOf(asset, this.sources())))}`;
  }

  /** Laufender Verbraucher: Schalter, wenn die Sitzung ihn schalten darf, sonst Schloss */
  private renderRunning(row: DeviceRowData) {
    const control = this.ctx.canSwitch(row.asset.id) ? this.renderControl(row) : this.renderLock();
    return this.renderRow(row, control, { status: this.runningStatus(row), power: "" });
  }

  /** Ohne Favoriten der Hinweis auf den Stern (nur mit Sitzung), ohne Zeilen „keine Verbraucher“ */
  private renderEmpty(rows: readonly DeviceRowData[]) {
    const { t } = this.ctx;
    if (rows.length === 0) return html`<p>${t("view-overview.active.empty")}</p>`;
    if (this.favorites.length > 0 || !this.ctx.session().user) return nothing;
    return this.renderHint();
  }

  private renderHint() {
    return html`<p class="hint" data-testid="favorites-hint">
      ${this.ctx.t("view-overview.favorites.hint")}
    </p>`;
  }

  /** Mobil: „Alle Favoriten“, wenn mehr als drei gesetzt sind */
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

  /** „Außerdem an: Trockner 640 W · Handtuchheizung 120 W“ */
  private renderOthers(rows: readonly DeviceRowData[]) {
    const ids = rows.map(byAsset);
    const others = othersOn(this.live, ids, this.compact ? 2 : 3);
    if (others.length === 0) return nothing;
    const locale = this.ctx.locale();
    const list = others.map((node) => `${node.name} ${powerText(node.power ?? 0, locale)}`);
    return html`<div class="note" data-testid="others">
      <voltgate-icon name="bolt" size="15"></voltgate-icon>
      <span>${this.ctx.t("view-overview.active.others", { list: list.join(" · ") })}</span>
    </div>`;
  }

  /** „3,7 kW · Garage“ (Speicher mit Ladestand) */
  private favoriteStatus(row: DeviceRowData): string {
    const room = this.rooms.find((each) => each.id === row.asset.room)?.name;
    const soc = typeof row.node?.soc === "number" ? `${Math.round(row.node.soc)} %` : "";
    return [this.powerOf(row), soc, room].filter(Boolean).join(" · ");
  }

  /** „520 W · läuft“ bzw. mit der Begründung der Regelung */
  private runningStatus(row: DeviceRowData): string {
    return [this.powerOf(row), this.statusOf(row)].filter(Boolean).join(" · ");
  }
}

if (!customElements.get("view-overview-favorites"))
  customElements.define("view-overview-favorites", FavoritesCard);
