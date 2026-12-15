// Sitzungen der Verbraucher im gewählten Zeitraum mit Filter nach Verbraucher und CSV-Export
import type {
  ConsumerSession,
  ConsumerStatus,
  EnergyReport,
  SessionList,
} from "@voltgate/sdk/schema";
import { apiErrorText, type ViewContext } from "@voltgate/sdk/view";
import { formatValue } from "@voltgate/ui";
import { html, LitElement, nothing, type PropertyValues } from "lit";
import { duration, money, percent, sessionQuery, startText } from "./model.js";
import { historyStyles } from "./styles.js";

const COLUMNS = ["consumer", "start", "duration", "energy", "solar", "cost", "price"] as const;

export class HistorySessions extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    report: { attribute: false },
    consumers: { attribute: false },
    consumer: { state: true },
    list: { state: true },
    error: { state: true },
  };
  static override styles = historyStyles;
  declare ctx: ViewContext;
  declare report: EnergyReport;
  declare consumers: ConsumerStatus[];
  /** Filter; leer = alle */
  declare consumer: string;
  declare list: SessionList | null;
  declare error: string;

  constructor() {
    super();
    this.consumers = [];
    this.consumer = "";
    this.list = null;
    this.error = "";
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("report") || changed.has("consumer")) void this.load();
  }

  override render() {
    const t = this.ctx.t;
    return html`<voltgate-card heading=${t("view-history.sessions.title")}>
      <div class="stack">
        <div class="toolbar">${this.renderFilter()} ${this.renderDownload()}</div>
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
        ${this.renderTable()}
      </div>
    </voltgate-card>`;
  }

  private query(): string {
    return sessionQuery(this.consumer, this.report.from, this.report.to);
  }

  private renderFilter() {
    const t = this.ctx.t;
    const controlled = this.consumers.filter((c) => c.kind !== "meter");
    return html`<label class="hint">
      ${t("view-history.sessions.filter")}
      <select
        data-testid="session-filter"
        @change=${(e: Event) => (this.consumer = (e.target as HTMLSelectElement).value)}
      >
        <option value="">${t("view-history.sessions.all")}</option>
        ${controlled.map((c) => html`<option value=${c.id} ?selected=${c.id === this.consumer}>${c.name}</option>`)}
      </select>
    </label>`;
  }

  /** Download über einen Link (gleiche Herkunft, Sitzungs-Cookie) */
  private renderDownload() {
    return html`<a
      class="download"
      data-testid="sessions-csv"
      href=${`/api/v1/history/sessions.csv${this.query()}`}
      download="voltgate-sessions.csv"
      >${this.ctx.t("view-history.sessions.csv")}</a
    >`;
  }

  private renderTable() {
    const sessions = this.list?.sessions ?? [];
    if (sessions.length === 0)
      return html`<p class="hint" data-testid="no-sessions">
        ${this.ctx.t("view-history.sessions.empty")}
      </p>`;
    return html`<div class="table">
      <table data-testid="sessions">
        <thead>
          <tr>
            ${COLUMNS.map((c) => html`<th class=${c === "consumer" || c === "start" ? "" : "number"}>${this.ctx.t(`view-history.sessions.${c}`)}</th>`)}
          </tr>
        </thead>
        <tbody>
          ${sessions.map((s) => this.renderRow(s))}
        </tbody>
      </table>
    </div>`;
  }

  private renderRow(session: ConsumerSession) {
    const locale = this.ctx.locale();
    const energy = formatValue(session.energy, "Wh", locale, 2);
    const currency = this.list?.currency ?? null;
    const price =
      session.avgPrice === null
        ? "–"
        : `${formatValue(session.avgPrice, "", locale, 1).number} ct/kWh`;
    return html`<tr data-consumer=${session.consumer}>
      <td>
        ${session.name}${session.end === null ? html` <voltgate-badge variant="success">${this.ctx.t("view-history.sessions.running")}</voltgate-badge>` : nothing}
      </td>
      <td>${startText(session, locale)}</td>
      <td class="number">${duration(session.duration)}</td>
      <td class="number">${energy.number} ${energy.unit}</td>
      <td class="number">${percent(session.solarShare, locale)}</td>
      <td class="number">${money(session.cost, currency, locale)}</td>
      <td class="number">${price}</td>
    </tr>`;
  }

  /** Fehlergrenze: Sitzungen des Zeitraums laden */
  private async load(): Promise<void> {
    try {
      this.error = "";
      this.list = await this.ctx.api<SessionList>(`/api/v1/history/sessions${this.query()}`);
    } catch (err) {
      this.error = apiErrorText(this.ctx.t, err);
    }
  }
}

customElements.define("view-history-sessions", HistorySessions);
