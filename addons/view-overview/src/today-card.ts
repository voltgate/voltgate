// Karte „Heute“ der Übersicht: Autarkie groß in der Farbe der Batterie, daneben PV-Erzeugung,
// Verbrauch, Netzbezug und Einspeisung des Tages aus `GET /api/v1/history/energy?period=day`.
// Neu geladen, sobald die Zeit der Anlage (`now` aus `site.live`) fünf Minuten weiter ist; „bis“
// nennt die Anlagenzeit des Ladens, nicht die aktuelle.
import type { EnergyReport } from "@voltgate/sdk/schema";
import { apiErrorText, timeOfDay, type ViewContext } from "@voltgate/sdk/view";
import { css, html, LitElement, nothing } from "lit";
import { energyText, percentText } from "./format.js";

const RELOAD_MS = 5 * 60_000;
const ROWS = ["pv", "consumption", "gridImport", "gridExport"] as const;

export class TodayCard extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    now: { type: Number },
    report: { state: true },
    error: { state: true },
  };
  declare ctx: ViewContext;
  /** Zeit der Anlage in ms (`site.live.ts`), `0` solange unbekannt */
  declare now: number;
  declare report: EnergyReport | null;
  declare error: string;
  private loadedAt = 0;

  static override styles = css`
    .body {
      display: flex;
      align-items: center;
      gap: var(--voltgate-space-4);
    }
    .autarky {
      text-align: center;
    }
    .autarky b {
      display: block;
      color: var(--voltgate-color-battery);
      font-size: var(--voltgate-font-size-xl);
      font-weight: var(--voltgate-font-weight-heavy);
      font-variant-numeric: tabular-nums;
    }
    .autarky span,
    dt {
      color: var(--voltgate-color-muted);
    }
    dl {
      display: grid;
      grid-template-columns: auto 1fr;
      gap: var(--voltgate-space-1) var(--voltgate-space-3);
      margin: 0;
      font-size: var(--voltgate-font-size-label);
    }
    dd {
      margin: 0;
      font-weight: var(--voltgate-font-weight-bold);
      white-space: nowrap;
    }
    .error {
      margin: 0;
      color: var(--voltgate-color-danger);
    }
  `;

  constructor() {
    super();
    this.now = 0;
    this.report = null;
    this.error = "";
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.load();
  }

  /** Erste bekannte Zeit merken (geladen wurde schon beim Einhängen), danach alle fünf Minuten */
  protected override willUpdate(): void {
    if (this.now === 0) return;
    if (this.loadedAt === 0) this.loadedAt = this.now;
    else if (this.now - this.loadedAt >= RELOAD_MS) void this.load();
  }

  override render() {
    const { t } = this.ctx;
    const until = this.loadedAt > 0 ? t("view-overview.today.until", { time: this.until() }) : "";
    return html`<voltgate-card heading=${t("view-overview.today.title")} data-testid="today">
      ${until ? html`<span slot="actions">${until}</span>` : nothing}
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      ${this.report ? this.renderReport(this.report) : nothing}
    </voltgate-card>`;
  }

  /** Stand des Berichts: Anlagenzeit beim Laden (beim ersten Laden die erste bekannte) */
  private until(): string {
    return timeOfDay(this.loadedAt, this.ctx.timezone());
  }

  private renderReport(report: EnergyReport) {
    const { t } = this.ctx;
    const locale = this.ctx.locale();
    const autarky = report.autarky === null ? "–" : percentText(report.autarky * 100, locale);
    return html`<div class="body">
      <div class="autarky">
        <b data-testid="autarky">${autarky}</b><span>${t("view-overview.today.autarky")}</span>
      </div>
      <dl>
        ${ROWS.map(
          (key) =>
            html`<dt>${t(`view-overview.today.${key}`)}</dt>
              <dd data-testid=${`today-${key}`}>${energyText(report.totals[key], locale)}</dd>`,
        )}
      </dl>
    </div>`;
  }

  /** Fehlergrenze der Karte: Meldung statt Zahlen */
  private async load(): Promise<void> {
    this.loadedAt = this.now;
    try {
      this.report = await this.ctx.api<EnergyReport>("/api/v1/history/energy?period=day");
      this.error = "";
    } catch (err) {
      this.error = apiErrorText(this.ctx.t, err);
    }
  }
}

if (!customElements.get("view-overview-today"))
  customElements.define("view-overview-today", TodayCard);
