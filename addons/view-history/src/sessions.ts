// Sitzungen der Verbraucher im gewählten Zeitraum: Filter per Chip, Tabelle und CSV-Export
import type {
  ConsumerSession,
  ConsumerStatus,
  EnergyReport,
  SessionList,
} from "@voltgate/sdk/schema";
import { apiErrorText, type ViewContext } from "@voltgate/sdk/view";
import { formatValue, tableStyles } from "@voltgate/ui";
import { html, LitElement, nothing, type PropertyValues } from "lit";
import { duration, money, percent, sessionFilters, sessionQuery, startText } from "./model.js";
import { historyStyles } from "./styles.js";

const COLUMNS = ["consumer", "start", "duration", "energy", "solar", "cost"] as const;
const TEXT_COLUMNS: readonly string[] = ["consumer", "start", "duration"];

export class HistorySessions extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    report: { attribute: false },
    consumers: { attribute: false },
    consumer: { state: true },
    list: { state: true },
    error: { state: true },
  };
  static override styles = [historyStyles, tableStyles];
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
    return html`<voltgate-card heading=${this.ctx.t("view-history.sessions.title")}>
      ${this.renderDownload()}
      <div class="stack">
        ${this.renderFilter()}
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
    const filters = sessionFilters(this.consumers, t("view-history.sessions.all"));
    return html`<div class="chips" role="group" aria-label=${t("view-history.sessions.filter")}>
      ${filters.map(
        (filter) =>
          html`<voltgate-chip
            data-filter=${filter.value}
            ?selected=${filter.value === this.consumer}
            @click=${() => (this.consumer = filter.value)}
            >${filter.label}</voltgate-chip
          >`,
      )}
    </div>`;
  }

  /** Download über einen Link (gleiche Herkunft, Sitzungs-Cookie) */
  private renderDownload() {
    return html`<voltgate-button
      slot="actions"
      variant="secondary"
      size="sm"
      icon="download"
      data-testid="sessions-csv"
      href=${`/api/v1/history/sessions.csv${this.query()}`}
      >${this.ctx.t("view-history.sessions.csv")}</voltgate-button
    >`;
  }

  private renderTable() {
    const sessions = this.list?.sessions ?? [];
    if (sessions.length === 0)
      return html`<p class="hint" data-testid="no-sessions">
        ${this.ctx.t("view-history.sessions.empty")}
      </p>`;
    return html`<div class="table-wrap">
      <table class="table" data-testid="sessions">
        <thead>
          <tr>
            ${COLUMNS.map((c) => html`<th class=${TEXT_COLUMNS.includes(c) ? "" : "num"}>${this.ctx.t(`view-history.sessions.${c}`)}</th>`)}
          </tr>
        </thead>
        <tbody>
          ${sessions.map((s) => this.renderRow(s))}
        </tbody>
      </table>
    </div>`;
  }

  private renderRow(session: ConsumerSession) {
    const t = this.ctx.t;
    const locale = this.ctx.locale();
    const env = { locale, timezone: this.ctx.timezone() };
    const energy = formatValue(session.energy, "Wh", locale, 2);
    const running = session.end === null;
    return html`<tr data-consumer=${session.consumer}>
      <td class="strong">
        ${session.name}${running ? html` <voltgate-badge variant="success">${t("view-history.sessions.running")}</voltgate-badge>` : nothing}
      </td>
      <td>${startText(session, this.report.period, env)}</td>
      <td>${duration(session.duration, t)}</td>
      <td class="num">${energy.number} ${energy.unit}</td>
      <td class="num">${percent(session.solarShare, locale)}</td>
      <td class="num">${money(session.cost, this.list?.currency ?? null, locale)}</td>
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
