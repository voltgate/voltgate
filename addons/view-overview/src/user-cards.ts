// Übersicht für User (Entwurf A, `m_user_view`): „Meine Geräte“ mit den freigegebenen Geräten
// (eigene Favoriten zuerst, dann nach Priorität; Leistung und Raum, Modus-Schalter) und „Andere
// Geräte“ (Favoriten ohne Freigabe und laufende Verbraucher, nur lesen mit Schloss)
import type { Asset, ConsumerStatus, HouseInfo, SiteLive } from "@voltgate/sdk/schema";
import { css, html, nothing, type CSSResultGroup } from "lit";
import { DeviceRowsCard, ROW_STYLES } from "./device-rows.js";
import { myDevices, otherDevices, rowOf, type DeviceRowData } from "./favorites-model.js";

export class UserCards extends DeviceRowsCard {
  static override properties = {
    ...DeviceRowsCard.properties,
    assets: { attribute: false },
    favorites: { attribute: false },
    consumers: { attribute: false },
    live: { attribute: false },
    rooms: { attribute: false },
  };
  static override styles: CSSResultGroup = [
    ROW_STYLES,
    css`
      :host {
        display: grid;
        gap: var(--voltgate-layout-gap);
      }
    `,
  ];
  declare assets: readonly Asset[];
  declare favorites: readonly string[];
  declare consumers: readonly ConsumerStatus[];
  declare live: SiteLive | undefined;
  /** Räume des Hauses für die Statuszeile („3,7 kW · Garage“) */
  declare rooms: HouseInfo["rooms"];

  constructor() {
    super();
    this.assets = [];
    this.favorites = [];
    this.consumers = [];
    this.live = undefined;
    this.rooms = [];
  }

  override render() {
    return html`${this.renderMine()} ${this.renderOthers()}`;
  }

  private renderMine() {
    const { t } = this.ctx;
    const canSwitch = (id: string) => this.ctx.canSwitch(id);
    const mine = myDevices(this.assets, canSwitch, this.favorites, this.consumers);
    const rows = mine.map((asset) => rowOf(asset, this.sources()));
    return html`<voltgate-card heading=${t("view-overview.mine.title")} data-testid="mine">
      <span slot="actions" class="hint"
        >${t("view-overview.mine.count", { count: mine.length })}</span
      >
      ${rows.length === 0 ? html`<p>${t("view-overview.mine.empty")}</p>` : nothing}
      ${rows.map((row) => this.renderRow(row, this.renderControl(row), this.mineStatus(row), ""))}
      ${this.renderError()}
    </voltgate-card>`;
  }

  private renderOthers() {
    const { t } = this.ctx;
    const canSwitch = (id: string) => this.ctx.canSwitch(id);
    const others = otherDevices(this.assets, canSwitch, this.favorites, this.live);
    if (others.length === 0) return nothing;
    const rows = others.map((asset) => rowOf(asset, this.sources()));
    return html`<voltgate-card heading=${t("view-overview.others.title")} data-testid="others-card">
      <span slot="actions" class="hint">${t("view-overview.others.readOnly")}</span>
      ${rows.map((row) => this.renderRow(row, this.renderLock(), this.otherStatus(row), ""))}
    </voltgate-card>`;
  }

  private sources() {
    return { consumers: this.consumers, live: this.live };
  }

  /** „3,7 kW · Garage“ (Speicher mit Ladestand) */
  private mineStatus(row: DeviceRowData): string {
    const room = this.rooms.find((each) => each.id === row.asset.room)?.name;
    return [this.powerOf(row), this.socOf(row), room].filter(Boolean).join(" · ");
  }

  /** „520 W · läuft“ bzw. mit der Begründung der Regelung */
  private otherStatus(row: DeviceRowData): string {
    return [this.powerOf(row), this.statusOf(row)].filter(Boolean).join(" · ");
  }

  private socOf({ node }: DeviceRowData): string {
    return typeof node?.soc === "number" ? `${Math.round(node.soc)} %` : "";
  }
}

if (!customElements.get("view-overview-user-cards"))
  customElements.define("view-overview-user-cards", UserCards);
