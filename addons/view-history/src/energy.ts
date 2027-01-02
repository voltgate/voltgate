// Energie des Zeitraums: sechs Kennzahlen (PV, Verbrauch, Netzbezug, Einspeisung, Autarkie, Kosten),
// mit eingetragener Vergütung als siebte der Erlös, bei Woche, Monat und Jahr darunter Balken pro Tag bzw. Monat (`view-history-bars`)
import type { EnergyReport } from "@voltgate/sdk/schema";
import type { ViewContext } from "@voltgate/sdk/view";
import { formatValue, toneColor } from "@voltgate/ui";
import { html, LitElement, nothing } from "lit";
import { styleMap } from "lit/directives/style-map.js";
import "./bars.js";
import { earningsText, money, percent } from "./model.js";
import { dragHint, historyStyles } from "./styles.js";

/** Kennzahl, Wert und Farb-Token */
type Tile = [key: string, value: string, color: string];

export class HistoryEnergy extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    report: { attribute: false },
    today: { attribute: false },
  };
  static override styles = historyStyles;
  declare ctx: ViewContext;
  declare report: EnergyReport;
  /** Heute laut Core, `null` solange unbekannt */
  declare today: string | null;

  constructor() {
    super();
    this.today = null;
  }

  override render() {
    const bars = this.report.period !== "day";
    return html`<voltgate-card heading=${this.ctx.t("view-history.energy.title")}>
      ${bars ? dragHint(this.ctx.t) : nothing}
      <div class="stack">${this.renderTiles()} ${bars ? this.renderBars() : nothing}</div>
    </voltgate-card>`;
  }

  private renderBars() {
    return html`<view-history-bars
      data-testid="energy-bars"
      .ctx=${this.ctx}
      .report=${this.report}
      .today=${this.today}
    ></view-history-bars>`;
  }

  private energy(wh: number): string {
    const value = formatValue(wh, "Wh", this.ctx.locale());
    return `${value.number} ${value.unit}`;
  }

  private tiles(): Tile[] {
    const { totals, autarky, currency } = this.report;
    const locale = this.ctx.locale();
    const earnings = earningsText(totals, currency, locale);
    return [
      ["pv", this.energy(totals.pv), "pv"],
      ["consumption", this.energy(totals.consumption), "home"],
      ["gridImport", this.energy(totals.gridImport), "grid"],
      ["gridExport", this.energy(totals.gridExport), "grid"],
      ["autarky", percent(autarky, locale), "battery"],
      ["cost", money(totals.cost, currency, locale), "text"],
      ...(earnings === null ? [] : [["earnings", earnings, "text"] satisfies Tile]),
    ];
  }

  private renderTiles() {
    const tiles = this.tiles();
    const layout = tiles.some(([key]) => key === "earnings") ? "with-earnings" : "";
    return html`<dl class="tiles ${layout}" data-testid="energy-totals">
      ${tiles.map(
        ([key, value, color]) =>
          html`<div data-testid=${`total-${key}`}>
            <dt>${this.ctx.t(`view-history.energy.${key}`)}</dt>
            <dd style=${styleMap({ color: toneColor(color) })}>${value}</dd>
          </div>`,
      )}
    </dl>`;
  }
}

customElements.define("view-history-energy", HistoryEnergy);
