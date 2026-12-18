// Karte „Favoriten & Aktiv“ (Entwurf A, `favorites_card`): die Favoriten der Sitzung (ohne Anmeldung
// die des ältesten Admins) in der Reihenfolge des Setzens, egal ob sie laufen; Verbraucher mit Modus,
// Speicher mit Ladestand, andere mit Leistung. Ohne Favoriten die geregelten Verbraucher und ein
// Hinweis auf den Stern. Darunter „Außerdem an“. Mobil höchstens drei Favoriten und „Alle Favoriten“.
import type { Asset, ConsumerStatus, SiteLive } from "@voltgate/sdk/schema";
import { html, nothing, type CSSResultGroup } from "lit";
import { DeviceRowsCard, ROW_STYLES } from "./device-rows.js";
import { controlledRows, favoriteRows, othersOn, type DeviceRowData } from "./favorites-model.js";
import { powerText } from "./format.js";

/** Favoriten auf dem Telefon */
const COMPACT_LIMIT = 3;

export class FavoritesCard extends DeviceRowsCard {
  static override properties = {
    ...DeviceRowsCard.properties,
    assets: { attribute: false },
    favorites: { attribute: false },
    consumers: { attribute: false },
    live: { attribute: false },
  };
  static override styles: CSSResultGroup = ROW_STYLES;
  declare assets: readonly Asset[];
  declare favorites: readonly string[];
  declare consumers: readonly ConsumerStatus[];
  declare live: SiteLive | undefined;

  constructor() {
    super();
    this.assets = [];
    this.favorites = [];
    this.consumers = [];
    this.live = undefined;
  }

  override render() {
    const { t } = this.ctx;
    const rows = this.rows();
    const shown = this.compact ? rows.slice(0, COMPACT_LIMIT) : rows;
    return html`<voltgate-card heading=${t("view-overview.favorites.title")} data-testid="active">
      <voltgate-button
        slot="actions"
        variant="link"
        size="sm"
        @click=${() => this.ctx.navigate("/devices")}
        >${t("view-overview.active.all")}</voltgate-button
      >
      ${this.renderEmpty(rows)} ${shown.map((row) => this.renderRow(row, this.renderControl(row)))}
      ${this.renderMore(rows.length - shown.length)} ${this.renderOthers(rows)}
      ${this.renderError()}
    </voltgate-card>`;
  }

  /** Favoriten; ohne Favoriten die geregelten Verbraucher nach Priorität */
  private rows(): DeviceRowData[] {
    const sources = { consumers: this.consumers, live: this.live };
    const favorites = favoriteRows(this.assets, this.favorites, sources);
    return favorites.length > 0 ? favorites : controlledRows(this.assets, sources);
  }

  /** Ohne Favoriten der Hinweis auf den Stern (nur mit Sitzung), ohne Zeilen „keine Verbraucher“ */
  private renderEmpty(rows: readonly DeviceRowData[]) {
    const { t } = this.ctx;
    if (rows.length === 0) return html`<p>${t("view-overview.active.empty")}</p>`;
    if (this.favorites.length > 0 || !this.ctx.session().user) return nothing;
    return html`<p class="hint" data-testid="favorites-hint">
      ${t("view-overview.favorites.hint")}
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
    const ids = rows.map((row) => row.asset.id);
    const others = othersOn(this.live, ids, this.compact ? 2 : 3);
    if (others.length === 0) return nothing;
    const locale = this.ctx.locale();
    const list = others.map((node) => `${node.name} ${powerText(node.power ?? 0, locale)}`);
    return html`<div class="note" data-testid="others">
      <voltgate-icon name="bolt" size="15"></voltgate-icon>
      <span>${this.ctx.t("view-overview.active.others", { list: list.join(" · ") })}</span>
    </div>`;
  }
}

if (!customElements.get("view-overview-favorites"))
  customElements.define("view-overview-favorites", FavoritesCard);
