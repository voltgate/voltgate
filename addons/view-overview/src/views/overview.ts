// Seite „Übersicht“ (Entwurf A, „scr_overview“): Seitenkopf mit Datum, Uhrzeit, Wetter und Schattenbetrieb, Pause-Banner,
// Kennzahlen, Energiefluss neben „Favoriten & Aktiv“, darunter „Heute“ und die Karten des Slots
// `dashboard.card`. Mobil dieselbe Reihenfolge untereinander, Kennzahlen als Leiste, Geräte kompakt;
// für User der Titel „Hallo <Vorname>“. Ohne Anmeldung die Pille „Nur lesen“. Mit Anmeldung am Desktop
// „Anordnen“: Kennzahlen, die Karten der zweiten und dritten Zeile und die Geräte oben in „Favoriten &
// Aktiv“ lassen sich in ihrer Zeile ziehen; die Anordnung gilt je Benutzer (`layout.ts`).
import type {
  Asset,
  AssetList,
  ConsumerList,
  ControlSummary,
  FavoriteList,
  FeedInRate,
  HouseInfo,
  ShadowStatus,
  SiteLive,
} from "@voltgate/sdk/schema";
import {
  apiErrorText,
  LiveController,
  mergeDatapoints,
  timeOfDay,
  type CardOptionsChange,
  type ViewContext,
} from "@voltgate/sdk/view";
import { applyOrder, DragSortController, type ReorderDetail } from "@voltgate/ui";
import { css, html, LitElement, nothing } from "lit";
import { repeat } from "lit/directives/repeat.js";
import "../favorites-card.js";
import { firstName } from "../favorites-model.js";
import { LayoutController } from "../layout.js";
import { forecastSeries, priceSeries, type Datapoints } from "../datapoints.js";
import "../flow.js";
import { kpiFormat, percentText, powerText } from "../format.js";
import { kpisOf, type Kpi } from "../kpis.js";
import "../today-card.js";
import { conditionKey, weatherIcon, weatherOf } from "../weather.js";

const KPI_ICONS: Record<Kpi["id"], [string, string]> = {
  pv: ["sun", "pv"],
  consumption: ["home", "home"],
  battery: ["battery", "battery"],
  grid: ["grid", "grid"],
};
const NARROW = "(max-width: 899px)";
/** Karten der zweiten Zeile in der Standard-Reihenfolge */
const MAIN_KEYS = ["flow", "active"] as const;

type Reorder = CustomEvent<ReorderDetail>;
type OptionsChange = CustomEvent<CardOptionsChange>;

export class OverviewPage extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    shadow: { state: true },
    assets: { state: true },
    favorites: { state: true },
    rooms: { state: true },
    feedIn: { state: true },
    narrow: { state: true },
    error: { state: true },
  };
  declare ctx: ViewContext;
  declare shadow: ShadowStatus | null;
  declare assets: Asset[];
  /** Favoriten der Sitzung bzw. ohne Anmeldung die des ältesten Admins */
  declare favorites: string[];
  /** Räume für die Statuszeile in „Favoriten & Aktiv“ */
  declare rooms: HouseInfo["rooms"];
  /** Vergütung für Einspeisung am Netzanschluss */
  declare feedIn: FeedInRate[];
  /** Telefon: Kennzahlen-Leiste, „Aktiv“ kompakt, andere Reihenfolge */
  declare narrow: boolean;
  declare error: string;
  private loadingShadow = false;
  private offEnv: (() => void) | undefined;
  private stopTopics: (() => void)[] = [];
  private media: MediaQueryList | undefined;
  private readonly onMedia = () => (this.narrow = this.media?.matches ?? false);
  private readonly live = this.topic<SiteLive>("site.live");
  private readonly control = this.topic<ControlSummary | null>("control");
  private readonly consumers = this.topic<ConsumerList>("consumers");
  private readonly forecast = this.datapoints("forecast.pv@1");
  private readonly prices = this.datapoints("tariff.prices@1");
  private readonly weather = this.datapoints("weather@1");
  private readonly layout = new LayoutController(
    this,
    (err) => (this.error = apiErrorText(this.ctx.t, err)),
    // Andere Sitzung (Anmelden, Abmelden): ihre Favoriten und Geräte
    () => {
      void this.loadDevices();
      void this.loadFavorites();
    },
  );

  static override styles = css`
    :host {
      display: grid;
      /* Ohne feste Spalte wüchse sie mit nicht umbrechendem Inhalt („Außerdem an“) über den Bildschirm */
      grid-template-columns: minmax(0, 1fr);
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
      /* Gleiche Höhe: Energiefluss gibt sie vor, „Favoriten & Aktiv“ passt sich an */
      align-items: stretch;
    }
    p {
      margin: 0 0 var(--voltgate-space-3);
      color: var(--voltgate-color-muted);
    }
    a {
      color: var(--voltgate-color-primary);
    }
    a.source {
      color: var(--voltgate-color-muted);
      vertical-align: -2px;
    }
    a.source:hover {
      color: var(--voltgate-color-primary);
    }
    .error {
      color: var(--voltgate-color-danger);
    }
    [draggable="true"] {
      cursor: grab;
    }
  `;

  constructor() {
    super();
    new DragSortController(this, {
      ...{ group: "kpis", axis: "x" },
      onReorder: (kpis) => void this.layout.save({ kpis }),
    });
    new DragSortController(this, {
      ...{ group: "main", axis: "x" },
      onReorder: (main) => void this.layout.save({ main }),
    });
    this.shadow = null;
    this.assets = [];
    this.favorites = [];
    this.rooms = [];
    this.feedIn = [];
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
    this.watchDevices();
  }

  /** Geräte und Favoriten laden; nach dem Snapshot bei Änderungen neu (auch aus einem anderen Fenster) */
  private watchDevices(): void {
    void this.loadDevices();
    void this.loadFavorites();
    const reload = (topic: "favorites" | "site", load: () => Promise<void>) =>
      this.ctx.subscribe(
        topic,
        undefined,
        afterFirst(() => void load()),
      );
    this.stopTopics = [
      reload("favorites", () => this.loadFavorites()),
      reload("site", () => this.loadDevices()),
    ];
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.offEnv?.();
    this.media?.removeEventListener("change", this.onMedia);
    this.stopTopics.forEach((stop) => stop());
    this.stopTopics = [];
  }

  /** Schattenbetrieb neu laden, wenn er ein- oder ausgeschaltet wurde (`dryRun`) */
  protected override willUpdate(): void {
    const dryRun = this.control.value?.dryRun;
    if (dryRun === undefined || dryRun === this.shadow?.dryRun || this.loadingShadow) return;
    if (this.error === "") void this.loadShadow();
  }

  override render() {
    return html`${this.renderHeader()} ${this.renderPause()}
    ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
    ${this.renderKpis()} ${this.renderMain()} ${this.renderCards()}`;
  }

  /** Energiefluss und „Favoriten & Aktiv“ in der gespeicherten Reihenfolge, mobil untereinander */
  private renderMain() {
    const main = applyOrder(MAIN_KEYS, (key) => key, this.layout.layout.main);
    const cards = repeat(
      main,
      (key) => key,
      (key) => (key === "flow" ? this.renderFlow() : this.renderActive()),
    );
    return this.narrow ? cards : html`<div class="row">${cards}</div>`;
  }

  /** Karten der dritten Zeile mit „Heute“; beim Anordnen ziehbar und mit Einstellungen */
  private renderCards() {
    const { layout } = this.layout;
    return html`<voltgate-slot
      name="dashboard.card"
      .order=${layout.cards}
      .cardOptions=${layout.cardOptions}
      ?arranging=${this.arranging()}
      @voltgate-reorder=${(e: Reorder) => void this.layout.save({ cards: e.detail.order })}
      @voltgate-card-options=${(e: OptionsChange) => this.saveCardOptions(e.detail)}
      >${this.renderToday()}</voltgate-slot
    >`;
  }

  /** Einstellungen einer Karte (z. B. 1 oder 2 Tage) für den Benutzer speichern */
  private saveCardOptions({ key, options }: CardOptionsChange): void {
    const cardOptions = { ...this.layout.layout.cardOptions, [key]: options };
    void this.layout.save({ cardOptions });
  }

  /** Anordnen nur am Desktop */
  private arranging(): boolean {
    return this.layout.arranging && !this.narrow;
  }

  /** `draggable` der Karten und Kennzahlen */
  private dragAttr() {
    return this.arranging() ? "true" : nothing;
  }

  /** „Anordnen“ bzw. „Fertig“ im Seitenkopf: mit Anmeldung, nicht auf dem Telefon */
  private renderArrange() {
    if (this.narrow || !this.layout.canArrange()) return nothing;
    const active = this.layout.arranging;
    return html`<voltgate-button
      slot="actions"
      icon=${active ? "check" : "grip"}
      variant=${active ? "primary" : "secondary"}
      data-testid="arrange"
      @click=${() => this.layout.toggle()}
      >${this.ctx.t(active ? "view-overview.arrangeDone" : "view-overview.arrange")}</voltgate-button
    >`;
  }

  /**
   * Titel (mobil für User „Hallo <Vorname>“), darunter Hausname, Datum und Uhrzeit der Anlage, im
   * Schattenbetrieb mit der Zahl der Tage; ohne Anmeldung die Pille „Nur lesen“
   */
  private renderHeader() {
    const { t } = this.ctx;
    const user = this.ctx.session().user;
    const hello = this.narrow && user?.role === "user";
    const heading = hello
      ? t("view-overview.hello", { name: firstName(user.name) })
      : t("view-overview.nav");
    return html`<voltgate-page-header heading=${heading} theme=${this.ctx.theme()}
      ><span slot="subtitle"
        >${hello ? this.renderHello() : this.renderDate()}${this.renderShadow()}${this.readOnlyText()}</span
      >${this.renderReadOnly()}${this.renderArrange()}</voltgate-page-header
    >`;
  }

  /** „Haus Lindenweg · 12:40 · ☀ Sonnig, 17 °C ⓘ · User“ */
  private renderHello() {
    const ts = this.live.value?.ts;
    const time = ts === undefined ? undefined : timeOfDay(ts, this.ctx.timezone());
    const text = [this.ctx.houseName(), time].filter(Boolean).join(" · ");
    return html`${text}${this.renderWeather()} · ${this.ctx.t("view-overview.role.user")}`;
  }

  private renderDate() {
    return html`${this.dateText()}${this.renderWeather()}`;
  }

  /** „ · ☀ Sonnig, 17 °C ⓘ“ (ⓘ = Link zur Quelle); ohne gültiges Wetter nichts */
  private renderWeather() {
    const weather = weatherOf(this.weather.value);
    if (!weather) return nothing;
    const { t } = this.ctx;
    const icon = weatherIcon(weather);
    const key = conditionKey(weather);
    const value = new Intl.NumberFormat(this.ctx.locale(), { maximumFractionDigits: 0 });
    const temperature = t("view-overview.temperature", {
      value: value.format(weather.temperature),
    });
    return html`<span data-testid="weather">
      · ${icon ? html`<voltgate-icon name=${icon} size="14"></voltgate-icon>` : nothing}
      ${key ? `${t(key)}, ` : ""}${temperature}${this.renderSource(weather)}</span
    >`;
  }

  /** Quelle mit Link als kleines Info-Icon direkt neben dem Wetter (Open-Meteo verlangt den Link
   *  neben jeder Anzeige); ohne Link als Text */
  private renderSource({ source, sourceUrl }: { source: string | null; sourceUrl: string | null }) {
    if (source === null) return nothing;
    if (sourceUrl === null) return html` · ${source}`;
    const label = this.ctx.t("view-overview.weatherSource", { source });
    return html` <a
      class="source"
      href=${sourceUrl}
      target="_blank"
      rel="noopener noreferrer"
      title=${label}
      aria-label=${label}
      ><voltgate-icon name="info" size="13"></voltgate-icon
    ></a>`;
  }

  private anonymous(): boolean {
    return !this.ctx.session().authenticated;
  }

  private readOnlyText(): string {
    return this.anonymous() ? ` · ${this.ctx.t("view-overview.readOnlyText")}` : "";
  }

  private renderReadOnly() {
    if (!this.anonymous()) return nothing;
    return html`<voltgate-badge slot="actions" variant="neutral" data-testid="read-only"
      >${this.ctx.t("view-overview.readOnly")}</voltgate-badge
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

  /** „· Schattenbetrieb seit N Tagen“ (die Checkliste für den Umstieg verlinkt das Addon „Umstieg von evcc“) */
  private renderShadow() {
    if (!this.control.value?.dryRun || !this.shadow?.dryRun) return nothing;
    const { days } = this.shadow;
    return html`<span data-testid="shadow">
      · ${this.ctx.t("view-overview.shadow", { days })}</span
    >`;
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
      feedIn: this.feedIn,
      timezone: this.ctx.timezone(),
    };
    return kpisOf(input, kpiFormat(this.ctx.locale()));
  }

  /** Vier Kacheln in der gespeicherten Reihenfolge, mobil eine Leiste in einer Karte */
  private renderKpis() {
    const kpis = applyOrder(this.kpis(), (kpi) => kpi.id, this.layout.layout.kpis);
    if (kpis.length === 0) return nothing;
    const label = this.ctx.t("view-overview.kpis");
    if (this.narrow) {
      return html`<voltgate-card aria-label=${label}
        ><div class="strip">${kpis.map((kpi) => this.renderKpi(kpi))}</div></voltgate-card
      >`;
    }
    return html`<div class="kpis" aria-label=${label}>
      ${repeat(
        kpis,
        (kpi) => kpi.id,
        (kpi) => this.renderKpiCard(kpi),
      )}
    </div>`;
  }

  private renderKpiCard(kpi: Kpi) {
    return html`<voltgate-card
      data-sort-group="kpis"
      data-sort-key=${kpi.id}
      draggable=${this.dragAttr()}
      >${this.renderKpi(kpi)}</voltgate-card
    >`;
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
      warning=${kpi.stale ? t("view-overview.stale") : ""}
    ></voltgate-kpi>`;
  }

  private kpiValue(kpi: Kpi): string {
    if (kpi.value === null) return "–";
    const locale = this.ctx.locale();
    return kpi.unit === "%" ? percentText(kpi.value, locale) : powerText(kpi.value, locale);
  }

  /** Energiefluss mit Pille „Regelung aktiv“ bzw. „Schattenbetrieb“; ohne Netzanschluss der Hinweis */
  private renderFlow() {
    const live = this.live.value;
    const hasGrid = live?.nodes.some((node) => node.type === "grid") ?? false;
    return html`<voltgate-card
      heading=${this.ctx.t("view-overview.flow.title")}
      data-sort-group="main"
      data-sort-key="flow"
      draggable=${this.dragAttr()}
    >
      ${this.renderStatus()} ${hasGrid ? this.renderFlowChart(live) : this.renderEmpty()}
    </voltgate-card>`;
  }

  private renderFlowChart(live: SiteLive | undefined) {
    return html`<view-overview-flow
      .live=${live}
      .consumers=${this.consumers.value?.consumers ?? []}
      .t=${this.ctx.t}
      locale=${this.ctx.locale()}
      ?interactive=${!this.narrow}
    ></view-overview-flow>`;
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

  /** „Favoriten & Aktiv“; die Reihenfolge der Geräte oben gilt je Benutzer */
  private renderActive() {
    return html`<view-overview-favorites
      data-sort-group="main"
      data-sort-key="active"
      draggable=${this.dragAttr()}
      .ctx=${this.ctx}
      .assets=${this.assets}
      .favorites=${this.favorites}
      .consumers=${this.consumers.value?.consumers ?? []}
      .live=${this.live.value}
      .rooms=${this.rooms}
      .order=${this.layout.layout.devices}
      ?arranging=${this.arranging()}
      ?compact=${this.narrow}
      @voltgate-reorder=${(e: Reorder) => void this.layout.save({ devices: e.detail.order })}
    ></view-overview-favorites>`;
  }

  private renderToday() {
    return html`<view-overview-today
      slot="lead"
      .ctx=${this.ctx}
      now=${this.live.value?.ts ?? 0}
    ></view-overview-today>`;
  }

  /** Geräte, Räume und Vergütung; Fehler erscheinen über der Seite */
  private async loadDevices(): Promise<void> {
    await this.guard(async () => {
      const [assets, house] = await Promise.all([
        this.ctx.api<AssetList>("/api/v1/assets"),
        this.ctx.api<HouseInfo>("/api/v1/house"),
      ]);
      this.assets = assets.assets;
      this.rooms = house.rooms ?? [];
      this.feedIn = house.feedIn ?? [];
    });
  }

  private async loadFavorites(): Promise<void> {
    await this.guard(async () => {
      this.favorites = (await this.ctx.api<FavoriteList>("/api/v1/favorites")).assets;
    });
  }

  private async guard(action: () => Promise<void>): Promise<void> {
    try {
      await action();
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

/** Überspringt den Snapshot eines Themas und ruft danach bei jedem Ereignis */
function afterFirst(action: () => void): () => void {
  let seen = false;
  return () => {
    if (seen) action();
    seen = true;
  };
}

customElements.define("view-overview-page", OverviewPage);
