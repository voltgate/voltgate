// Karte „Vorschau · nächste 24 h“ im Gerätedetail (über die ganze Breite): rechts im Kopf ein Hinweis
// zum Entwurf, Kennzahlen (Lädt, Dauer, Energie, Ø Preis, Kosten; ohne Zeiten mit „–“), 96
// Viertelstundenbalken (`voltgate-outlook-chart`) und Legende. Folgt dem Entwurf der Karte
// „Strategien“ (Ausblick von der Seite); mit Entwurf gestrichelt der gespeicherte Stand. Hinweise
// ohne „Schalten erlauben“, im Modus Aus/An und bei Fehlern.
import type { AssetOutlook, StrategyInfo } from "@voltgate/sdk/schema";
import { css, html, LitElement, nothing } from "lit";
import { cardStyles } from "../../card-styles.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { timezone } from "../../view-context.js";
import { lockBanner, type LockHint } from "./lock-banner.js";
import { deadlineOf, quarterBars, statsOf, statTexts, type OutlookStats } from "./outlook-model.js";

const NS = "shell.devices.outlook";

export class OutlookCard extends LitElement {
  static override properties = {
    outlook: { attribute: false },
    saved: { attribute: false },
    drafted: { type: Boolean },
    editable: { type: Boolean },
    strategies: { attribute: false },
    lock: { attribute: false },
    muted: { type: Boolean },
    error: { type: String },
  };
  static override styles = [
    pageStyles,
    cardStyles,
    css`
      .stats {
        display: flex;
        flex-wrap: wrap;
        gap: var(--voltgate-space-2) var(--voltgate-space-6);
        margin: 0 0 var(--voltgate-space-3);
      }
      .stats div {
        display: flex;
        flex-direction: column;
      }
      .stats dt {
        font-size: 11px;
        font-weight: 600;
        letter-spacing: 0.06em;
        text-transform: uppercase;
      }
      .stats dd {
        margin: 0;
        font-size: 20px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
      }
      .head-hint {
        font-size: var(--voltgate-font-size-hint);
      }
      .legend {
        display: flex;
        flex-wrap: wrap;
        gap: var(--voltgate-space-1) var(--voltgate-space-3);
        margin-top: var(--voltgate-space-2);
      }
      .swatch {
        display: inline-block;
        width: 10px;
        height: 10px;
        margin-right: var(--voltgate-space-1);
        border-radius: 2px;
        vertical-align: middle;
      }
      /* Striche 4 px, Lücken 3 px wie im Diagramm; einen so kurzen dashed-Rahmen zeichnet Chrome durchgezogen */
      .dash {
        width: 18px;
        height: 2px;
        border-radius: 0;
        background: repeating-linear-gradient(
          90deg,
          var(--voltgate-color-text) 0 4px,
          transparent 4px 7px
        );
      }
      voltgate-banner {
        margin-bottom: var(--voltgate-space-2);
      }
    `,
  ];
  /** Ausblick mit Entwurf; `null` bis zur ersten Antwort */
  declare outlook: AssetOutlook | null;
  /** Gespeicherter Stand (für die gestrichelte Linie) */
  declare saved: AssetOutlook | null;
  /** Es gibt einen Entwurf */
  declare drafted: boolean;
  /** Die Sitzung darf die Strategien ändern (Hinweis im Kopf) */
  declare editable: boolean;
  /** Passende Strategien des Geräts in der Reihenfolge des Hauses (Farben 1…4) */
  declare strategies: StrategyInfo[];
  declare lock: LockHint;
  /** Grau ohne „Schalten erlauben“ */
  declare muted: boolean;
  /** Fehler der letzten Anfrage; der letzte Stand bleibt */
  declare error: string;

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, { outlook: null, saved: null, drafted: false, strategies: [] });
    Object.assign(this, { editable: false });
    Object.assign(this, { lock: null, muted: false, error: "" });
  }

  override render() {
    return html`<voltgate-card heading=${t(`${NS}.title`)} data-testid="outlook">
      ${this.renderHint()} ${lockBanner(this.lock, "outlook-locked", this)} ${this.renderMode()}
      ${
        this.error
          ? html`<voltgate-banner variant="warning">${t(`${NS}.failed`)}</voltgate-banner>`
          : nothing
      }
      ${this.outlook ? this.renderBody(this.outlook) : html`<p class="hint">${t("shell.loading")}</p>`}
    </voltgate-card>`;
  }

  private renderBody(outlook: AssetOutlook) {
    const keys = this.strategies.map((each) => each.key);
    const saved = this.drafted ? this.saved : null;
    return html`${this.renderStats(statsOf(outlook, timezone()))}
      <voltgate-outlook-chart
        .bars=${quarterBars(outlook, saved, keys, timezone())}
        .labels=${this.strategies.map((each) => t(each.name))}
        .deadline=${deadlineOf(outlook)}
        ?muted=${this.muted}
        locale=${store.i18n.locale}
      ></voltgate-outlook-chart>
      ${this.renderLegend(outlook)}`;
  }

  /** Rechts im Kopf: mit Entwurf „zeigt deine ungespeicherten Änderungen“, sonst wie man ändert */
  private renderHint() {
    if (!this.drafted && !this.editable) return nothing;
    const text = t(`${NS}.${this.drafted ? "hintDraft" : "hintEdit"}`);
    return html`<span slot="actions" class="head-hint muted" data-testid="outlook-hint"
      >${text}</span
    >`;
  }

  /** Im Modus Aus/An: „Gerade fest Aus. Im Modus Smart gilt:“ */
  private renderMode() {
    const mode = this.outlook?.mode;
    if (mode !== "on" && mode !== "off") return nothing;
    const text = t(`${NS}.modeFixed`, { mode: t(`core.control.mode.${mode}`) });
    return html`<p class="note" data-testid="outlook-mode">${text}</p>`;
  }

  /** Kennzahlen, ohne geplante Zeiten mit „–“ und Hinweis darunter */
  private renderStats(stats: OutlookStats) {
    return html`<dl class="stats" data-testid="outlook-stats">
        ${statTexts(stats, store.i18n.locale).map(([key, text]) => this.stat(key, text))}
      </dl>
      ${stats.verb === null ? html`<p class="hint">${t(`${NS}.empty`)}</p>` : nothing}`;
  }

  private stat(key: string, text: string) {
    return html`<div>
      <dt class="muted">${t(`${NS}.${key}`)}</dt>
      <dd>${text}</dd>
    </div>`;
  }

  /** Strategien mit Ausblick in der Reihenfolge, Preis und PV mit Daten, „bisher gespeichert“ nur mit Entwurf */
  private renderLegend(outlook: AssetOutlook) {
    const shown = this.strategies
      .map((strategy, index) => ({ strategy, index }))
      .filter(({ strategy }) => outlook.strategies.some((each) => each.key === strategy.key));
    return html`<div class="legend muted" data-testid="outlook-legend">
      ${shown.map(({ strategy, index }) => this.swatch(this.colorOf(index), t(strategy.name)))}
      ${this.seriesSwatch(outlook.prices, "var(--voltgate-color-neutral-strong)", "price")}
      ${this.seriesSwatch(outlook.pv, "var(--voltgate-color-pv)", "pv")}
      ${
        this.drafted
          ? html`<span data-testid="outlook-saved"
              ><span class="swatch dash"></span>${t(`${NS}.legend.saved`)}</span
            >`
          : nothing
      }
    </div>`;
  }

  /** Eintrag für Preis bzw. PV, nur mit Werten in den 24 h */
  private seriesSwatch(series: AssetOutlook["pv"], color: string, key: "price" | "pv") {
    return series?.slots.length ? this.swatch(color, t(`${NS}.legend.${key}`)) : nothing;
  }

  private swatch(color: string, label: string) {
    return html`<span><span class="swatch" style="background: ${color}"></span>${label}</span>`;
  }

  private colorOf(index: number): string {
    if (this.muted) return "var(--voltgate-color-muted)";
    return `var(--voltgate-color-strategy-${(index % 4) + 1})`;
  }
}

customElements.define("voltgate-device-outlook", OutlookCard);
