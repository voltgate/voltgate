// Karte „Verbrauch nach Raum“ bzw. „Verbrauch nach Gerät“: Energie der Verbraucher je Raum bzw. je
// Gerät im gewählten Zeitraum, höchstens sechs Einträge und „Übrige“; ohne Eintrag ist das Element
// verborgen (`hidden`), damit die Sitzungen daneben die ganze Breite bekommen. Geräte und Räume lädt
// sie einmal (`GET /api/v1/assets`, `GET /api/v1/house`, beide Scope `read`).
import type { Asset, AssetList, EnergyReport, HouseInfo, Room } from "@voltgate/sdk/schema";
import { apiErrorText, type ViewContext } from "@voltgate/sdk/view";
import type { BarItem } from "@voltgate/ui";
import { html, LitElement, nothing } from "lit";
import { deviceEnergy, roomEnergy, type EnergyShare, type Scope } from "./model.js";
import { historyStyles } from "./styles.js";

/** Schlüssel der Texte und Test-ID je Ansicht */
const NAMESPACE: Record<Scope, string> = { house: "rooms", devices: "devices" };

export class HistoryBreakdown extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    report: { attribute: false },
    scope: { attribute: false },
    assets: { state: true },
    rooms: { state: true },
    error: { state: true },
  };
  static override styles = historyStyles;
  declare ctx: ViewContext;
  declare report: EnergyReport;
  declare scope: Scope;
  declare assets: Asset[];
  declare rooms: Room[];
  declare error: string;
  private share: EnergyShare | null = null;

  constructor() {
    super();
    this.scope = "house";
    this.assets = [];
    this.rooms = [];
    this.error = "";
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.load();
  }

  protected override willUpdate(): void {
    const totals = this.report.totals;
    this.share =
      this.scope === "house"
        ? roomEnergy(totals, this.assets, this.rooms)
        : deviceEnergy(totals, this.assets);
    this.hidden = !this.share && !this.error;
  }

  override render() {
    if (this.error) return html`<p class="error" role="alert">${this.error}</p>`;
    if (!this.share) return nothing;
    const namespace = NAMESPACE[this.scope];
    const title = this.ctx.t(`view-history.${namespace}.title`);
    return html`<voltgate-card heading=${title} data-testid=${namespace}>
      <voltgate-bar-list
        .items=${this.items(this.share, namespace)}
        .decimals=${1}
        locale=${this.ctx.locale()}
        label=${title}
      ></voltgate-bar-list>
    </voltgate-card>`;
  }

  /** Einträge und „Übrige“ in kWh */
  private items(share: EnergyShare, namespace: string): BarItem[] {
    const kwh = (wh: number) => ({ value: wh / 1000, unit: "kWh" });
    const rest = { label: this.ctx.t(`view-history.${namespace}.rest`), ...kwh(share.rest) };
    return [...share.entries.map((entry) => ({ label: entry.name, ...kwh(entry.wh) })), rest];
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

customElements.define("view-history-breakdown", HistoryBreakdown);
