// Energie des Zeitraums: sechs Kennzahlen (PV, Verbrauch, Netzbezug, Einspeisung, Autarkie, Kosten),
// bei Woche, Monat und Jahr darunter Balken pro Tag bzw. Monat (PV und Verbrauch, aufgeteilt in
// Eigenversorgung und Netzbezug)
import type { EnergyReport } from "@voltgate/sdk/schema";
import type { ViewContext } from "@voltgate/sdk/view";
import { formatValue, toneColor } from "@voltgate/ui";
import { html, LitElement, nothing } from "lit";
import { styleMap } from "lit/directives/style-map.js";
import { barsOf, money, percent, type Bar } from "./model.js";
import { historyStyles } from "./styles.js";

/** Kennzahl, Wert und Farb-Token */
type Tile = [key: string, value: string, color: string];

export class HistoryEnergy extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    report: { attribute: false },
  };
  static override styles = historyStyles;
  declare ctx: ViewContext;
  declare report: EnergyReport;

  override render() {
    const bars = this.report.period !== "day";
    return html`<voltgate-card heading=${this.ctx.t("view-history.energy.title")}>
      <div class="stack">
        ${this.renderTiles()} ${bars ? this.renderBars() : nothing}
        ${bars ? this.renderLegend() : nothing}
      </div>
    </voltgate-card>`;
  }

  private energy(wh: number): string {
    const value = formatValue(wh, "Wh", this.ctx.locale());
    return `${value.number} ${value.unit}`;
  }

  private tiles(): Tile[] {
    const { totals, autarky, currency } = this.report;
    const locale = this.ctx.locale();
    return [
      ["pv", this.energy(totals.pv), "pv"],
      ["consumption", this.energy(totals.consumption), "home"],
      ["gridImport", this.energy(totals.gridImport), "grid"],
      ["gridExport", this.energy(totals.gridExport), "grid"],
      ["autarky", percent(autarky, locale), "battery"],
      ["cost", money(totals.cost, currency, locale), "text"],
    ];
  }

  private renderTiles() {
    return html`<dl class="tiles" data-testid="energy-totals">
      ${this.tiles().map(
        ([key, value, color]) =>
          html`<div data-testid=${`total-${key}`}>
            <dt>${this.ctx.t(`view-history.energy.${key}`)}</dt>
            <dd style=${styleMap({ color: toneColor(color) })}>${value}</dd>
          </div>`,
      )}
    </dl>`;
  }

  private renderBars() {
    const { bars, max } = barsOf(this.report, this.ctx.t, this.ctx.locale());
    return html`<div class="bars" role="list" data-testid="energy-bars">
      ${bars.map((bar) => this.renderBar(bar, max))}
    </div>`;
  }

  private renderBar(bar: Bar, max: number) {
    const pct = (wh: number) => `${(wh / max) * 100}%`;
    const title = `${bar.label}: ${this.ctx.t("view-history.energy.pv")} ${this.energy(bar.pv)}, ${this.ctx.t("view-history.energy.consumption")} ${this.energy(bar.consumption)}`;
    return html`<div class="bucket" role="listitem" title=${title} aria-label=${title}>
      <div class="columns">
        <div class="column" style="height: ${pct(bar.pv)}">
          <div class="pv" style="flex: 1"></div>
        </div>
        <div class="column" style="height: ${pct(bar.consumption)}">
          ${
            bar.consumption > 0
              ? html`<div class="self" style="flex: ${bar.self}"></div>
                  <div class="grid" style="flex: ${bar.grid}"></div>`
              : nothing
          }
        </div>
      </div>
      <span class="bucket-label">${bar.label}</span>
    </div>`;
  }

  private renderLegend() {
    const t = this.ctx.t;
    const items: [string, string][] = [
      ["pv", t("view-history.energy.pv")],
      ["self", t("view-history.energy.self")],
      ["grid", t("view-history.energy.gridImport")],
    ];
    return html`<ul class="legend">
      ${items.map(([cls, label]) => html`<li><span class=${cls}></span>${label}</li>`)}
    </ul>`;
  }
}

customElements.define("view-history-energy", HistoryEnergy);
