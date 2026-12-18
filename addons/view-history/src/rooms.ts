// Karte „Verbrauch nach Raum“: Energie der Verbraucher je Raum im gewählten Zeitraum, höchstens
// sechs Räume und „Übrige“; ohne Verbraucher in einem Raum entfällt die Karte. Geräte und Räume
// lädt sie einmal (`GET /api/v1/assets`, `GET /api/v1/house`, beide Scope `read`).
import type { Asset, AssetList, EnergyReport, HouseInfo, Room } from "@voltgate/sdk/schema";
import { apiErrorText, type ViewContext } from "@voltgate/sdk/view";
import type { BarItem } from "@voltgate/ui";
import { html, LitElement, nothing } from "lit";
import { roomEnergy, type RoomEnergy } from "./model.js";
import { historyStyles } from "./styles.js";

export class HistoryRooms extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    report: { attribute: false },
    assets: { state: true },
    rooms: { state: true },
    error: { state: true },
  };
  static override styles = historyStyles;
  declare ctx: ViewContext;
  declare report: EnergyReport;
  declare assets: Asset[];
  declare rooms: Room[];
  declare error: string;

  constructor() {
    super();
    this.assets = [];
    this.rooms = [];
    this.error = "";
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.load();
  }

  override render() {
    if (this.error) return html`<p class="error" role="alert">${this.error}</p>`;
    const energy = roomEnergy(this.report.totals, this.assets, this.rooms);
    if (!energy) return nothing;
    const title = this.ctx.t("view-history.rooms.title");
    return html`<voltgate-card heading=${title} data-testid="rooms">
      <voltgate-bar-list
        .items=${this.items(energy)}
        .decimals=${1}
        locale=${this.ctx.locale()}
        label=${title}
      ></voltgate-bar-list>
    </voltgate-card>`;
  }

  /** Räume und „Übrige“ in kWh */
  private items(energy: RoomEnergy): BarItem[] {
    const kwh = (wh: number) => ({ value: wh / 1000, unit: "kWh" });
    const rest = { label: this.ctx.t("view-history.rooms.rest"), ...kwh(energy.rest) };
    return [...energy.rooms.map((room) => ({ label: room.name, ...kwh(room.wh) })), rest];
  }

  /** Fehlergrenze: Geräte und Räume laden */
  private async load(): Promise<void> {
    try {
      const [assets, house] = await Promise.all([
        this.ctx.api<AssetList>("/api/v1/assets"),
        this.ctx.api<HouseInfo>("/api/v1/house"),
      ]);
      Object.assign(this, { assets: assets.assets, rooms: house.rooms, error: "" });
    } catch (err) {
      this.error = apiErrorText(this.ctx.t, err);
    }
  }
}

customElements.define("view-history-rooms", HistoryRooms);
