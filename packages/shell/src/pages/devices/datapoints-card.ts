// Karte „Messwerte“ im Bereich „Technik“ des Gerätedetails: Tabelle je Capability der Verbindung
// (Gruppenzeile) mit Wert, Einheit, Qualität und Zeitpunkt der Messung; Quellen als Link.
import type { CapabilityDef, DatapointDef, DatapointEntry, DeviceInfo } from "@voltgate/sdk/schema";
import { tableStyles } from "@voltgate/ui";
import { html, LitElement, nothing } from "lit";
import { cardStyles } from "../../card-styles.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { timezone } from "../../view-context.js";
import { capabilityName, entryTemplate, qualityBadge } from "./device-view.js";

const NS = "shell.devices.datapoints";

export class DatapointsCard extends LitElement {
  static override properties = {
    device: { attribute: false },
    capabilities: { attribute: false },
    entries: { attribute: false },
  };
  static override styles = [pageStyles, cardStyles, tableStyles];
  declare device: DeviceInfo;
  declare capabilities: CapabilityDef[];
  /** Letzter Stand der Datenpunkte dieser Verbindung */
  declare entries: DatapointEntry[];

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, { capabilities: [], entries: [] });
  }

  override render() {
    return html`<voltgate-card heading=${t(`${NS}.title`)} data-testid="datapoints">
      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th>${t(`${NS}.label`)}</th>
              <th class="num">${t(`${NS}.value`)}</th>
              <th>${t(`${NS}.quality`)}</th>
              <th class="num">${t(`${NS}.time`)}</th>
            </tr>
          </thead>
          <tbody>
            ${this.device.provides.map((id) => this.renderCapability(id))}
          </tbody>
        </table>
      </div>
    </voltgate-card>`;
  }

  /** Gruppenzeile und eine Zeile je Datenpunkt; `sourceUrl` steckt im Link der Quelle */
  private renderCapability(id: string) {
    const defs = this.capabilities.find((each) => each.id === id)?.datapoints ?? [];
    const hasSource = defs.some((def) => def.key === "source");
    const shown = defs.filter((def) => def.key !== "sourceUrl" || !hasSource);
    return html`<tr class="grp" data-capability=${id}>
        <td colspan="4">${capabilityName(this.capabilities, id)}</td>
      </tr>
      ${shown.map((def) => this.renderRow(id, def))}`;
  }

  private renderRow(capability: string, def: DatapointDef) {
    const entry = this.entries.find((e) => e.capability === capability && e.key === def.key);
    return html`<tr data-capability=${capability} data-key=${def.key}>
      <td>${t(def.label)}</td>
      <td class="num">${entry ? entryTemplate(this.entries, entry, def) : "–"}</td>
      <td>${entry ? this.renderQuality(entry) : nothing}</td>
      <td class="num muted">${entry ? this.timeOf(entry.ts) : ""}</td>
    </tr>`;
  }

  /** In der Tabelle auch „gut“ (leise), schlechte Qualität als Badge */
  private renderQuality(entry: DatapointEntry) {
    if (entry.quality !== "good") return qualityBadge(entry.quality);
    return html`<span class="muted">${t("core.quality.good")}</span>`;
  }

  /** Uhrzeit der Messung in der Zeitzone des Hauses */
  private timeOf(ts: number): string {
    const format = new Intl.DateTimeFormat(store.i18n.locale, {
      ...{ hour: "2-digit", minute: "2-digit", second: "2-digit" },
      timeZone: timezone(),
    });
    return format.format(ts);
  }
}

customElements.define("voltgate-device-datapoints", DatapointsCard);
