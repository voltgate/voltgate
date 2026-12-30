// „Befehle senden“ unten in der Karte „Messwerte“ (Bereich „Technik“ des Gerätedetails): Knopf und
// Dialog mit einer Zeile je Befehl der Verbindung (`device-command.ts`). Nicht steuernde Befehle ab
// Stufe `control`, steuernde nur mit Erlaubnis; ohne sichtbare Befehle zeigt das Element nichts.
import { controlOwner } from "@voltgate/sdk/internal";
import type {
  Asset,
  CapabilityDef,
  CommandDef,
  DatapointEntry,
  DeviceInfo,
} from "@voltgate/sdk/schema";
import { css, html, LitElement, nothing } from "lit";
import { canSwitchAsset } from "../../access.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import "./device-command.js";
import { datapointDef, valuePlain } from "./device-view.js";

const NS = "shell.devices.technik";

export class DeviceCommands extends LitElement {
  static override properties = {
    device: { attribute: false },
    assets: { attribute: false },
    capabilities: { attribute: false },
    entries: { attribute: false },
    open: { state: true },
  };
  static override styles = [
    pageStyles,
    css`
      .foot {
        margin-top: var(--voltgate-space-2-5);
        padding-top: var(--voltgate-space-3);
        border-top: 1px solid var(--voltgate-color-divider);
      }
      .commands > * {
        padding: var(--voltgate-space-3) 0;
        border-top: 1px solid var(--voltgate-color-divider);
      }
      .commands > .hint {
        margin: 0;
      }
    `,
  ];
  declare device: DeviceInfo;
  /** Alle Geräte; die der Verbindung entscheiden über steuernde Befehle */
  declare assets: Asset[];
  declare capabilities: CapabilityDef[];
  /** Letzter Stand der Datenpunkte dieser Verbindung */
  declare entries: DatapointEntry[];
  declare open: boolean;

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, { assets: [], capabilities: [], entries: [], open: false });
  }

  override render() {
    const visible = this.visible();
    if (visible.length === 0) return nothing;
    return html`<div class="foot">
        <voltgate-button
          size="sm"
          icon="power"
          data-testid="commands"
          @click=${() => (this.open = true)}
          >${t(`${NS}.commandsOpen`)}</voltgate-button
        >
      </div>
      ${this.open ? this.renderDialog(visible) : nothing}`;
  }

  private renderDialog(visible: CapabilityDef[]) {
    const close = () => (this.open = false);
    return html`<voltgate-dialog
      open
      width="520"
      heading=${t(`${NS}.commands`)}
      @voltgate-close=${close}
    >
      <p class="hint">${t(`${NS}.commandsHint`)}</p>
      <div class="commands">${visible.map((capability) => this.renderCapability(capability))}</div>
      <voltgate-button slot="actions" @click=${close}>${t("shell.close")}</voltgate-button>
    </voltgate-dialog>`;
  }

  /** Eine Zeile je Befehl; ohne Erlaubnis an der Verbindung ein Hinweis */
  private renderCapability(capability: CapabilityDef) {
    if (this.access(capability.id) === "locked")
      return html`<p class="hint" data-testid="commands-locked">
        <strong>${t(capability.name)}</strong><br />${t("shell.devices.connection.locked")}
      </p>`;
    const values = this.valuesOf(capability.id);
    return (capability.commands ?? []).map(
      (command) =>
        html`<voltgate-device-command
          device=${this.device.id}
          capability=${capability.id}
          heading=${headingOf(capability, command)}
          now=${this.nowOf(capability.id, command)}
          .command=${command}
          .current=${values}
        ></voltgate-device-command>`,
    );
  }

  /** Capabilities mit Befehlen, die die Sitzung sehen darf; an einer inaktiven Verbindung keine */
  private visible(): CapabilityDef[] {
    if (!this.device.enabled) return [];
    return this.device.provides
      .map((id) => this.capabilities.find((each) => each.id === id))
      .filter((capability) => capability !== undefined)
      .filter(({ id, commands }) => (commands ?? []).length > 0 && this.access(id) !== "none");
  }

  /**
   * Nicht steuernde Befehle ab Stufe `control`; steuernde, wenn die Sitzung ein zuständiges Gerät der
   * Verbindung schalten darf (Admin bzw. Freigabe). „locked“ = niemand darf (keine Erlaubnis)
   */
  private access(capability: string): "ok" | "locked" | "none" {
    const scope = store.info?.session.scope;
    const full = scope === "control" || scope === "admin";
    const owner = controlOwner(capability);
    if (owner === null) return full ? "ok" : "none";
    const own = this.assets.filter((a) => a.device === this.device.id && a.function === owner);
    if (!own.some((each) => each.switchable)) return full ? "locked" : "none";
    return own.some((each) => canSwitchAsset(each)) ? "ok" : "none";
  }

  private valuesOf(capability: string): Record<string, unknown> {
    const own = this.entries.filter((entry) => entry.capability === capability);
    return Object.fromEntries(own.map((entry) => [entry.key, entry.value]));
  }

  /** Aktueller Wert des Datenpunkts, der den Befehl bestätigt, "" ohne Messung */
  private nowOf(capability: string, command: CommandDef): string {
    const [key] = Object.keys(command.confirms ?? {});
    const entry = this.entries.find((e) => e.capability === capability && e.key === key);
    return entry ? valuePlain(entry, datapointDef(this.capabilities, entry)) : "";
  }
}

/** „Schalter“ bei einem einzigen Befehl, sonst „Wallbox · Ladestrom setzen“ */
function headingOf(capability: CapabilityDef, command: CommandDef): string {
  const name = t(capability.name);
  return capability.commands?.length === 1 ? name : `${name} · ${t(command.label)}`;
}

customElements.define("voltgate-device-commands", DeviceCommands);
