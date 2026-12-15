// Energie des Zeitraums: Summen mit Autarkie, Eigenverbrauch und Kosten, darunter Balken pro
// Stunde, Tag oder Monat (PV und Verbrauch, aufgeteilt in Eigenversorgung und Netzbezug)
import type { EnergyReport } from "@voltgate/sdk/schema";
import type { ViewContext } from "@voltgate/sdk/view";
import { formatValue } from "@voltgate/ui";
import { html, LitElement, nothing } from "lit";
import { barsOf, money, percent, type Bar } from "./model.js";
import { historyStyles } from "./styles.js";

export class HistoryEnergy extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    report: { attribute: false },
  };
  static override styles = historyStyles;
  declare ctx: ViewContext;
  declare report: EnergyReport;

  override render() {
    return html`<voltgate-card heading=${this.ctx.t("view-history.energy.title")}>
      <div class="stack">${this.renderTotals()} ${this.renderBars()} ${this.renderLegend()}</div>
    </voltgate-card>`;
  }

  private energy(wh: number): string {
    const value = formatValue(wh, "Wh", this.ctx.locale());
    return `${value.number} ${value.unit}`;
  }

  private totalEntries(): [string, string][] {
    const { totals, autarky, selfConsumption, currency } = this.report;
    const locale = this.ctx.locale();
    const entries: [string, string][] = [
      ["pv", this.energy(totals.pv)],
      ["consumption", this.energy(totals.consumption)],
      ["gridImport", this.energy(totals.gridImport)],
      ["gridExport", this.energy(totals.gridExport)],
      ["autarky", percent(autarky, locale)],
      ["selfConsumption", percent(selfConsumption, locale)],
    ];
    if (totals.cost !== null) entries.push(["cost", money(totals.cost, currency, locale)]);
    return entries;
  }

  private renderTotals() {
    return html`<dl class="totals" data-testid="energy-totals">
      ${this.totalEntries().map(
        ([key, value]) =>
          html`<div data-testid=${`total-${key}`}>
            <dt>${this.ctx.t(`view-history.energy.${key}`)}</dt>
            <dd>${value}</dd>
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
