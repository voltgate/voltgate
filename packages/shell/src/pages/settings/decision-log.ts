// Entscheidungs-Log (`#/settings/decisions`): pro Zyklus Zeit, Eingangswerte, Vorgaben und
// Entscheidungen mit übersetzter Begründung als Tabelle, Filter nach Verbraucher
import type {
  AppliedDirective,
  BatteryDecision,
  Decision,
  DecisionEntry,
} from "@voltgate/sdk/schema";
import { formatValue, tableStyles } from "@voltgate/ui";
import { css, html, LitElement, nothing } from "lit";
import { guarded } from "../../errors.js";
import { SETTINGS_PATH } from "../../routes.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { currentTheme, EnvController } from "../../view-context.js";
import { decisionText, loadDecisions } from "./decision-text.js";

/** Höchstens so viele Einträge anzeigen (neueste zuerst) */
const MAX_ROWS = 200;

export class DecisionLogPage extends LitElement {
  static override properties = {
    entries: { state: true },
    names: { state: true },
    consumers: { state: true },
    consumer: { state: true },
    error: { state: true },
  };
  static override styles = [
    pageStyles,
    tableStyles,
    css`
      .toolbar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--voltgate-space-3);
      }
      /* Feste Breite: Gerätenamen sind unterschiedlich lang, das Feld soll beim Wechsel nicht springen */
      .toolbar select {
        width: 16rem;
        max-width: 100%;
      }
      td.time {
        white-space: nowrap;
      }
      .inputs {
        color: var(--voltgate-color-muted);
        font-size: var(--voltgate-font-size-hint);
      }
      ul {
        margin: 0;
        padding-left: var(--voltgate-space-4);
      }
    `,
  ];
  declare entries: DecisionEntry[];
  /** Namen aller Knoten; die Filterliste zeigt nur Verbraucher */
  declare names: Map<string, string>;
  declare consumers: string[];
  declare consumer: string;
  declare error: string;

  constructor() {
    super();
    new StoreController(this);
    new EnvController(this);
    this.entries = [];
    this.names = new Map();
    this.consumers = [];
    this.consumer = "";
    this.error = "";
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.load();
  }

  override render() {
    return html`<voltgate-page-header
        heading=${t("shell.control.decisions")}
        back-href="#${SETTINGS_PATH}"
        back-label=${t("shell.settings.title")}
        theme=${currentTheme()}
      ></voltgate-page-header>
      <voltgate-card>
        <div class="stack">
          ${this.renderToolbar()}
          ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
          ${this.entries.length === 0 ? html`<p class="hint">${t("shell.control.noDecisions")}</p>` : this.renderTable()}
        </div>
      </voltgate-card>`;
  }

  private renderTable() {
    return html`<div class="table-wrap">
      <table class="table" data-testid="decisions">
        <thead>
          <tr>
            <th>${t("shell.control.column.time")}</th>
            <th>${t("shell.control.column.inputs")}</th>
            <th>${t("shell.control.column.decisions")}</th>
          </tr>
        </thead>
        <tbody>
          ${this.entries.slice(0, MAX_ROWS).map((e) => this.renderEntry(e))}
        </tbody>
      </table>
    </div>`;
  }

  private renderToolbar() {
    const onFilter = (event: Event) => {
      this.consumer = (event.target as HTMLSelectElement).value;
      void this.load();
    };
    return html`<div class="toolbar">
      <label>
        ${t("shell.control.filter")}
        <select @change=${onFilter}>
          <option value="">${t("shell.control.allConsumers")}</option>
          ${this.consumers.map((id) => html`<option value=${id} ?selected=${id === this.consumer}>${this.nameOf(id)}</option>`)}
        </select>
      </label>
      <voltgate-button @click=${() => void this.load()}
        >${t("shell.control.refresh")}</voltgate-button
      >
    </div>`;
  }

  private renderEntry(entry: DecisionEntry) {
    const time = new Date(entry.ts).toLocaleTimeString(store.i18n.locale);
    const repeats =
      entry.repeats > 0 ? ` · ${t("shell.control.repeats", { count: entry.repeats })}` : "";
    return html`<tr data-cycle=${entry.cycle}>
      <td class="time">
        <span class="strong">${time}</span>${repeats}
        ${entry.dryRun ? html`<voltgate-badge variant="warning">dry-run</voltgate-badge>` : nothing}
      </td>
      <td class="inputs">${this.inputsText(entry)}</td>
      <td>
        <ul>
          ${entry.directives.map((directive) => this.renderDirective(directive))}
          ${entry.decisions.map((decision) => this.renderDecision(decision))}
          ${entry.batteries.map((battery) => this.renderBattery(battery))}
        </ul>
      </td>
    </tr>`;
  }

  /** „Vorgabe Strompreis für Heizstab: Einschalten bis 13:15 – Günstige Stunde …“ */
  private renderDirective(directive: AppliedDirective) {
    const value = typeof directive.value === "number" ? ` ${directive.value} W` : "";
    const kind =
      directive.kind === "battery-mode" ? `mode.${String(directive.value)}` : directive.kind;
    const params = {
      strategy: t(directive.name),
      target: this.nameOf(directive.target),
      action: `${t(`shell.control.directive.${kind}`)}${value}`,
      time: new Date(directive.until).toLocaleTimeString(store.i18n.locale),
    };
    return html`<li class="hint" data-directive=${directive.target}>
      ${t("shell.control.directive.text", params)} –
      ${t(directive.reason.key, directive.reason.params)}
    </li>`;
  }

  private renderBattery(battery: BatteryDecision) {
    const marker = battery.changed ? "▶ " : "";
    const mode = t(`shell.control.directive.mode.${battery.mode}`);
    return html`<li data-storage=${battery.storage}>
      ${marker}<strong>${this.nameOf(battery.storage)}</strong>: ${mode} –
      ${t(battery.reason.key, battery.reason.params)}
    </li>`;
  }

  private nameOf(id: string): string {
    return this.names.get(id) ?? id;
  }

  private renderDecision(decision: Decision) {
    const marker = decision.changed ? "▶ " : "";
    return html`<li data-consumer=${decision.consumer}>
      ${marker}<strong>${this.nameOf(decision.consumer)}</strong>: ${decisionText(decision)}
    </li>`;
  }

  private inputsText(entry: DecisionEntry): string {
    const watts = (value: number | null) => {
      const formatted = formatValue(value, "W", store.i18n.locale);
      return `${formatted.number} ${formatted.unit}`;
    };
    const { grid, pv, battery, available } = entry.inputs;
    const parts = [
      t("shell.control.input.grid", { value: watts(grid) }),
      t("shell.control.input.pv", { value: watts(pv) }),
      t("shell.control.input.available", { value: watts(available) }),
    ];
    if (battery)
      parts.push(
        t("shell.control.input.battery", {
          value: watts(battery.power),
          soc: Math.round(battery.soc),
        }),
      );
    return parts.join(" · ");
  }

  /** Fehlergrenze: Log und Namen der Knoten laden */
  private async load(): Promise<void> {
    await guarded(this, async () => {
      const { log, names, site } = await loadDecisions(this.consumer);
      this.entries = log.entries;
      this.names = names;
      this.consumers = site.nodes.filter((n) => n.type === "consumer").map((n) => n.id);
    });
  }
}

customElements.define("voltgate-decision-log", DecisionLogPage);
