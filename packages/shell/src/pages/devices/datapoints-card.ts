// Karte „Messwerte“ im Bereich „Technik“ des Gerätedetails (Entwurf F): im Kopf das Alter der
// jüngsten Messung („vor 2 s“), darunter je Capability der Verbindung eine Gruppenzeile und je
// Datenpunkt Name und Wert; abweichende Qualität als Badge am Wert, Quellen als Link. Unten nach
// einer Trennlinie „Befehle senden“ (`device-commands.ts`).
import type {
  Asset,
  CapabilityDef,
  DatapointDef,
  DatapointEntry,
  DeviceInfo,
} from "@voltgate/sdk/schema";
import { tableStyles } from "@voltgate/ui";
import { css, html, LitElement, nothing } from "lit";
import { cardStyles } from "../../card-styles.js";
import { StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import "./device-commands.js";
import { capabilityName, entryTemplate, qualityBadge } from "./device-view.js";
import { ageText } from "./outlook-model.js";

const NS = "shell.devices.datapoints";

export class DatapointsCard extends LitElement {
  static override properties = {
    device: { attribute: false },
    assets: { attribute: false },
    capabilities: { attribute: false },
    entries: { attribute: false },
  };
  static override styles = [
    pageStyles,
    cardStyles,
    tableStyles,
    css`
      /* Ohne Linien zwischen den Werten; die Gruppen trennt ihre Fläche */
      .table td {
        border-bottom: 0;
      }
      td.value {
        text-align: end;
      }
      td.value voltgate-badge {
        margin-inline-start: var(--voltgate-space-1-5);
      }
    `,
  ];
  declare device: DeviceInfo;
  declare assets: Asset[];
  declare capabilities: CapabilityDef[];
  /** Letzter Stand der Datenpunkte dieser Verbindung */
  declare entries: DatapointEntry[];

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, { assets: [], capabilities: [], entries: [] });
  }

  override render() {
    return html`<voltgate-card heading=${t(`${NS}.title`)} data-testid="datapoints">
      ${this.renderAge()}
      <div class="table-wrap">
        <table class="table">
          <tbody>
            ${this.device.provides.map((id) => this.renderCapability(id))}
          </tbody>
        </table>
      </div>
      <voltgate-device-commands
        .device=${this.device}
        .assets=${this.assets}
        .capabilities=${this.capabilities}
        .entries=${this.entries}
      ></voltgate-device-commands>
    </voltgate-card>`;
  }

  /** „vor 2 s“ seit der jüngsten Messung; ohne Messung nichts */
  private renderAge() {
    if (this.entries.length === 0) return nothing;
    const newest = Math.max(...this.entries.map((entry) => entry.ts));
    const age = ageText(Date.now() - newest, t);
    return html`<span slot="actions" class="muted" data-testid="datapoints-age">${age}</span>`;
  }

  /** Gruppenzeile und eine Zeile je Datenpunkt; `sourceUrl` steckt im Link der Quelle */
  private renderCapability(id: string) {
    const defs = this.capabilities.find((each) => each.id === id)?.datapoints ?? [];
    const hasSource = defs.some((def) => def.key === "source");
    const shown = defs.filter((def) => def.key !== "sourceUrl" || !hasSource);
    return html`<tr class="grp" data-capability=${id}>
        <td colspan="2">${capabilityName(this.capabilities, id)}</td>
      </tr>
      ${shown.map((def) => this.renderRow(id, def))}`;
  }

  private renderRow(capability: string, def: DatapointDef) {
    const entry = this.entries.find((e) => e.capability === capability && e.key === def.key);
    return html`<tr data-capability=${capability} data-key=${def.key}>
      <td class="muted">${t(def.label)}</td>
      <td class="value">
        ${entry ? html`${entryTemplate(this.entries, entry, def)}${qualityBadge(entry.quality)}` : "–"}
      </td>
    </tr>`;
  }
}

customElements.define("voltgate-device-datapoints", DatapointsCard);
