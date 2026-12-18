// Seite „Übersicht“ (Entwurf A, „scr_overview“): Seitenkopf mit Datum, Uhrzeit und Probelauf, Pause-Banner,
// Kennzahlen, Energiefluss neben „Aktiv“, darunter „Heute“ und die Karten des Slots `dashboard.card`.
// Mobil: Kennzahlen-Leiste, „Aktiv“ kompakt, Karten der Addons, Energiefluss, „Heute“.
import type {
  ConsumerList,
  ControlSummary,
  ShadowStatus,
  SiteLive,
  SystemInfo,
} from "@voltgate/sdk/schema";
import { apiErrorText, LiveController, timeOfDay, type ViewContext } from "@voltgate/sdk/view";
import { css, html, LitElement, nothing } from "lit";
import "../active-card.js";
import { forecastSeries, mergeDatapoints, priceSeries, type Datapoints } from "../datapoints.js";
import "../flow.js";
import { kpiFormat, percentText, powerText } from "../format.js";
import { kpisOf, type Kpi } from "../kpis.js";
import "../today-card.js";

const KPI_ICONS: Record<Kpi["id"], [string, string]> = {
  pv: ["sun", "pv"],
  consumption: ["home", "home"],
  battery: ["battery", "battery"],
  grid: ["grid", "grid"],
};
const NARROW = "(max-width: 899px)";

export class OverviewPage extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    shadow: { state: true },
    canControl: { state: true },
    narrow: { state: true },
    error: { state: true },
  };
  declare ctx: ViewContext;
  declare shadow: ShadowStatus | null;
  declare canControl: boolean;
  /** Telefon: Kennzahlen-Leiste, „Aktiv“ kompakt, andere Reihenfolge */
  declare narrow: boolean;
  declare error: string;
  private loadingShadow = false;
  private offEnv: (() => void) | undefined;
  private media: MediaQueryList | undefined;
  private readonly onMedia = () => (this.narrow = this.media?.matches ?? false);
  private readonly live = this.topic<SiteLive>("site.live");
  private readonly control = this.topic<ControlSummary | null>("control");
  private readonly consumers = this.topic<ConsumerList>("consumers");
  private readonly forecast = this.datapoints("forecast.pv@1");
  private readonly prices = this.datapoints("tariff.prices@1");

  static override styles = css`
    :host {
      display: grid;
      gap: var(--voltgate-layout-gap);
    }
    .kpis {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: var(--voltgate-layout-gap);
    }
    .strip {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
    .row {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr);
      gap: var(--voltgate-layout-gap);
      align-items: start;
    }
    p {
      margin: 0 0 var(--voltgate-space-3);
      color: var(--voltgate-color-muted);
    }
    a {
      color: var(--voltgate-color-primary);
    }
    .error {
      color: var(--voltgate-color-danger);
    }
  `;

  constructor() {
    super();
    this.shadow = null;
    this.canControl = false;
    this.narrow = false;
    this.error = "";
  }

  private topic<T>(topic: "site.live" | "control" | "consumers") {
    return new LiveController<T>(this, { topic, ctx: () => this.ctx });
  }

  /** Anlagenweite Datenpunkte einer Capability (Snapshot, danach Änderungen) */
  private datapoints(capability: string) {
    return new LiveController<Datapoints>(this, {
      topic: "datapoints",
      filter: { capability },
      ctx: () => this.ctx,
      reduce: mergeDatapoints,
    });
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.offEnv = this.ctx.onEnvChange(() => this.requestUpdate());
    this.media = window.matchMedia(NARROW);
    this.media.addEventListener("change", this.onMedia);
    this.onMedia();
    void this.loadScope();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.offEnv?.();
    this.media?.removeEventListener("change", this.onMedia);
  }

  /** Schattenbetrieb neu laden, wenn der Probelauf ein- oder ausgeschaltet wurde */
  protected override willUpdate(): void {
    const dryRun = this.control.value?.dryRun;
    if (dryRun === undefined || dryRun === this.shadow?.dryRun || this.loadingShadow) return;
    if (this.error === "") void this.loadShadow();
  }

  override render() {
    return html`${this.renderHeader()} ${this.renderPause()}
    ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
    ${this.narrow ? this.renderNarrow() : this.renderWide()}`;
  }

  private renderWide() {
    return html`${this.renderKpis()}
      <div class="row">${this.renderFlow()} ${this.renderActive()}</div>
      <voltgate-slot name="dashboard.card">${this.renderToday("lead")}</voltgate-slot>`;
  }

  private renderNarrow() {
    return html`${this.renderKpis()} ${this.renderActive()}
      <voltgate-slot name="dashboard.card"></voltgate-slot>
      ${this.renderFlow()} ${this.renderToday()}`;
  }

  /** Titel, darunter Hausname, Datum und Uhrzeit der Anlage, im Probelauf mit Schattenbetrieb und Checkliste */
  private renderHeader() {
    const { t } = this.ctx;
    return html`<voltgate-page-header heading=${t("view-overview.nav")} theme=${this.ctx.theme()}
      ><span slot="subtitle">${this.dateText()}${this.renderShadow()}</span></voltgate-page-header
    >`;
  }

  /** „Haus Lindenweg · Sa., 18. April · 12:40“; ohne Hausnamen nur Datum und Uhrzeit */
  private dateText(): string {
    const house = this.ctx.houseName();
    const ts = this.live.value?.ts;
    if (ts === undefined) return house ?? "";
    const timeZone = this.ctx.timezone();
    const options = { weekday: "short", day: "numeric", month: "long", timeZone } as const;
    const date = new Intl.DateTimeFormat(this.ctx.locale(), options).format(ts);
    const text = this.ctx.t("view-overview.subtitle", { date, time: timeOfDay(ts, timeZone) });
    return house ? `${house} · ${text}` : text;
  }

  /** „· Probelauf · Schattenbetrieb seit N Tagen · Checkliste für den Umstieg“ */
  private renderShadow() {
    if (!this.control.value?.dryRun || !this.shadow?.dryRun) return nothing;
    const { t } = this.ctx;
    const { days, guide } = this.shadow;
    return html`<span data-testid="shadow">
      · ${t("view-overview.dryRun")} · ${t("view-overview.shadow", { days })} ·
      <a href=${guide} target="_blank" rel="noopener noreferrer">${t("view-overview.guide")}</a>
    </span>`;
  }

  /** Banner „Regelung pausiert: <Gerät> seit <Alter> ohne Daten“ (fehlender Netzwert) */
  private renderPause() {
    const pause = this.control.value?.pause;
    if (pause?.key !== "core.reason.gridStale") return nothing;
    return html`<voltgate-banner variant="danger" data-testid="pause-banner"
      >${this.ctx.t(pause.key, pause.params)}</voltgate-banner
    >`;
  }

  private kpis(): Kpi[] {
    const live = this.live.value;
    if (!live?.nodes.some((node) => node.type === "grid")) return [];
    const input = {
      live,
      forecasts: forecastSeries(this.forecast.value),
      prices: priceSeries(this.prices.value),
      timezone: this.ctx.timezone(),
    };
    return kpisOf(input, kpiFormat(this.ctx.locale()));
  }

  /** Vier Kacheln, mobil eine Leiste in einer Karte */
  private renderKpis() {
    const kpis = this.kpis();
    if (kpis.length === 0) return nothing;
    const tiles = kpis.map((kpi) => this.renderKpi(kpi));
    const label = this.ctx.t("view-overview.kpis");
    if (this.narrow) {
      return html`<voltgate-card aria-label=${label}
        ><div class="strip">${tiles}</div></voltgate-card
      >`;
    }
    return html`<div class="kpis" aria-label=${label}>
      ${tiles.map((tile) => html`<voltgate-card>${tile}</voltgate-card>`)}
    </div>`;
  }

  private renderKpi(kpi: Kpi) {
    const { t } = this.ctx;
    const [icon, tone] = KPI_ICONS[kpi.id];
    return html`<voltgate-kpi
      data-kpi=${kpi.id}
      variant=${this.narrow ? "strip" : "card"}
      icon=${icon}
      tone=${tone}
      label=${t(`view-overview.kpi.${kpi.id}`)}
      value=${this.kpiValue(kpi)}
      note=${kpi.note ? t(kpi.note.key, kpi.note.params) : ""}
    ></voltgate-kpi>`;
  }

  private kpiValue(kpi: Kpi): string {
    if (kpi.value === null) return "–";
    const locale = this.ctx.locale();
    return kpi.unit === "%" ? percentText(kpi.value, locale) : powerText(kpi.value, locale);
  }

  /** Energiefluss mit Pille „Regelung aktiv“ bzw. „Probelauf“; ohne Netzanschluss der Hinweis */
  private renderFlow() {
    const { t } = this.ctx;
    const live = this.live.value;
    const hasGrid = live?.nodes.some((node) => node.type === "grid") ?? false;
    return html`<voltgate-card heading=${t("view-overview.flow.title")}>
      ${this.renderStatus()}
      ${
        hasGrid
          ? html`<view-overview-flow
              .live=${live}
              .t=${t}
              locale=${this.ctx.locale()}
            ></view-overview-flow>`
          : this.renderEmpty()
      }
    </voltgate-card>`;
  }

  private renderStatus() {
    const control = this.control.value;
    if (!control) return nothing;
    const dryRun = control.dryRun;
    return html`<voltgate-badge
      slot="actions"
      data-testid="control-status"
      variant=${dryRun ? "warning" : "success"}
      >${this.ctx.t(dryRun ? "view-overview.status.dryRun" : "view-overview.status.active")}</voltgate-badge
    >`;
  }

  private renderEmpty() {
    return html`<p data-testid="no-site">${this.ctx.t("view-overview.noSite")}</p>
      <voltgate-button data-testid="add-device" @click=${() => this.ctx.navigate("/devices/new")}
        >${this.ctx.t("view-overview.addDevice")}</voltgate-button
      >`;
  }

  private renderActive() {
    return html`<view-overview-active
      .ctx=${this.ctx}
      .consumers=${this.consumers.value?.consumers ?? []}
      .live=${this.live.value}
      ?canControl=${this.canControl}
      ?compact=${this.narrow}
    ></view-overview-active>`;
  }

  private renderToday(slot?: string) {
    return html`<view-overview-today
      slot=${slot ?? nothing}
      .ctx=${this.ctx}
      now=${this.live.value?.ts ?? 0}
    ></view-overview-today>`;
  }

  /** Schalten nur mit Stufe `control` oder `admin`; sonst zeigt „Aktiv“ den Modus mit Schloss */
  private async loadScope(): Promise<void> {
    try {
      const info = await this.ctx.api<SystemInfo>("/api/v1/system/info");
      const scope = info.session.scope;
      this.canControl = scope === "control" || scope === "admin";
    } catch (err) {
      this.error = apiErrorText(this.ctx.t, err);
    }
  }

  private async loadShadow(): Promise<void> {
    this.loadingShadow = true;
    try {
      this.shadow = await this.ctx.api<ShadowStatus>("/api/v1/control/shadow");
    } catch (err) {
      this.error = apiErrorText(this.ctx.t, err);
    } finally {
      this.loadingShadow = false;
    }
  }
}

customElements.define("view-overview-page", OverviewPage);
