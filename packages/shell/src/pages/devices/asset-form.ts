// „Einordnen“ einer Verbindung (Schritt 3 von „Gerät hinzufügen“, auch „Nicht eingeordnet“ und
// „+ Weiteres Gerät dieser Verbindung“): je Gerät Name, Raum, Funktion als Kacheln, Stromkreis und
// „Schalten erlauben“; alle Geräte entstehen in einem Aufruf (`POST /api/v1/assets`), mit `draft`
// zusammen mit der neuen Verbindung. Meldet `voltgate-assets-created` mit `{assets}`, mit `draft`
// auch `voltgate-back` („Zurück“). Ein Fehler erscheint im Block, zu dem er gehört.
// `suggested` (`assets` des Gerätetyps) bestimmt die Startblöcke: je ein Block für jede fehlende,
// freie Funktion, sonst einer mit der ersten freien; der Link nennt die nächste fehlende Funktion.
import {
  allowedFunctions,
  hasSwitchOption,
  missingSuggested,
  usedCapabilities,
  type AssetFn,
} from "@voltgate/sdk/internal";
import type {
  Asset,
  AssetBody,
  AssetList,
  Circuit,
  DeviceInfo,
  Floor,
  Room,
} from "@voltgate/sdk/schema";
import { FUNCTION_TONES, type TileOption } from "@voltgate/ui";
import { css, html, LitElement, nothing } from "lit";
import { api, ApiError } from "../../api.js";
import { cardStyles } from "../../card-styles.js";
import { errorText } from "../../errors.js";
import { ignoreHeldEnter, submitOnEnter } from "../../form.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { floorLabel, floorsTopDown } from "../house/house-model.js";
import {
  blockName,
  blockOfError,
  detectedLine,
  initialFunctions,
  isServiceConnection,
  nextFunction,
  type Draft,
} from "./add-model.js";

/** Funktionen als Kacheln; Dienste legt der Core selbst an */
const TILE_FUNCTIONS: readonly AssetFn[] = [
  "consumer",
  "measurement",
  "producer",
  "storage",
  "grid",
];
const TILE_ICONS: Record<AssetFn, string> = {
  consumer: "plug",
  measurement: "gauge",
  producer: "sun",
  storage: "battery",
  grid: "grid",
  service: "tag",
};
/** Funktionen, die im Baum unter einem Stromkreis stehen können */
const IN_CIRCUIT = new Set<AssetFn>(["consumer", "producer", "storage", "measurement"]);

interface Block {
  name: string;
  room: string;
  fn: AssetFn | "";
  circuit: string;
  switchable: boolean;
}

export class AssetForm extends LitElement {
  static override properties = {
    device: { attribute: false },
    draft: { attribute: false },
    suggested: { attribute: false },
    assets: { attribute: false },
    rooms: { attribute: false },
    floors: { attribute: false },
    circuits: { attribute: false },
    blocks: { state: true },
    error: { state: true },
    errorBlock: { state: true },
    busy: { state: true },
  };
  static override styles = [
    pageStyles,
    cardStyles,
    css`
      .block {
        display: grid;
        gap: var(--voltgate-space-3);
        padding: var(--voltgate-space-3) 0;
        border-top: 1px solid var(--voltgate-color-divider);
      }
      .pair {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: var(--voltgate-space-3);
      }
      .switch {
        display: flex;
        gap: 12px;
        align-items: flex-start;
      }
      .actions {
        display: flex;
        justify-content: space-between;
        gap: var(--voltgate-space-2);
      }
      @media (max-width: 599px) {
        .pair {
          grid-template-columns: minmax(0, 1fr);
        }
      }
    `,
  ];
  /** Vorhandene Verbindung; ohne sie entsteht `draft` mit den Geräten */
  declare device: DeviceInfo | undefined;
  /** Geprüfte neue Verbindung aus Schritt 2 */
  declare draft: Draft | undefined;
  /** Vorgeschlagene Geräte des Gerätetyps (`DeviceTypeInfo.assets`) */
  declare suggested: AssetFn[];
  /** Alle Geräte (für Belegung der Verbindung und „ein Netz“) */
  declare assets: Asset[];
  declare rooms: Room[];
  declare floors: Floor[];
  declare circuits: Circuit[];
  declare blocks: Block[];
  declare error: string;
  /** Block des Fehlers, `-1`: unter allen Blöcken */
  declare errorBlock: number;
  declare busy: boolean;

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, { device: undefined, draft: undefined, suggested: [], assets: [] });
    Object.assign(this, { rooms: [], floors: [], circuits: [], blocks: [], error: "" });
    Object.assign(this, { errorBlock: -1, busy: false });
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.blocks = this.initialBlocks();
  }

  /** Je fehlender Vorschlag ein Block, sonst einer mit der ersten freien Funktion; Dienste allein */
  private initialBlocks(): Block[] {
    const own = this.ownAssets();
    const missing = missingSuggested(this.suggested, this.provides(), own, this.hasGrid(own));
    const service = own.length === 0 && isServiceConnection(this.provides());
    const fns = initialFunctions(missing, this.freeFunctions(-1)[0], service);
    const single = fns.length === 1 && own.length === 0;
    return fns.map((fn) => this.newBlock(fn, blockName(this.connectionName(), fn, single, t)));
  }

  /** Capabilities der Verbindung (vorhanden oder Entwurf) */
  private provides(): readonly string[] {
    return this.draft?.provides ?? this.device?.provides ?? [];
  }

  private connectionName(): string {
    return this.draft?.body.name ?? this.device?.name ?? "";
  }

  override render() {
    const next = this.nextBlockFunction();
    return html`<form @submit=${this.submit} @keydown=${ignoreHeldEnter} data-testid="asset-form">
      ${this.renderHead()} ${this.blocks.map((block, index) => this.renderBlock(block, index))}
      ${
        next
          ? html`<voltgate-button variant="link" icon="plus" @click=${() => this.addBlock(next)}
              >${t("shell.devices.form.more", { fn: t(`shell.devices.fn.${next}`) })}</voltgate-button
            >`
          : nothing
      }
      ${this.errorBlock < 0 ? this.renderError() : nothing} ${this.renderActions()}
      ${submitOnEnter(this.busy)}
    </form>`;
  }

  /** „Zurück“ nur im Dialog „Gerät hinzufügen“ */
  private renderActions() {
    const back = this.draft
      ? html`<voltgate-button @click=${this.back}>${t("shell.devices.add.back")}</voltgate-button>`
      : html`<span></span>`;
    return html`<div class="actions">
      ${back}
      <voltgate-button variant="primary" type="submit" ?disabled=${this.busy}
        >${this.saveLabel()}</voltgate-button
      >
    </div>`;
  }

  private renderError() {
    return this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing;
  }

  /**
   * „✓ Modell bzw. Name · Host · Verbindung geprüft“, darunter „Erkannt: …“ aus den Capabilities
   * der Verbindung und die Meldung des Addons; Modell und Meldung nur als Text
   */
  private renderHead() {
    const detected = detectedLine(this.provides(), t, store.i18n.locale);
    const message = this.draft
      ? t(this.draft.result.message.key, this.draft.result.message.params)
      : "";
    return html`<div class="note" data-testid="connection-head">
      <voltgate-icon name="check" size="16"></voltgate-icon>
      <span
        ><span data-testid="connection-title"
          ><b>${this.headLabel()}</b> · ${this.headStatus()}</span
        >${detected ? html`<br /><span data-testid="connection-detected">${detected}</span>` : nothing}${
          message ? html`<br /><span class="hint">${message}</span>` : nothing
        }</span
      >
    </div>`;
  }

  private headLabel(): string {
    return this.draft?.model ?? this.device?.model ?? this.connectionName();
  }

  private headStatus(): string {
    const verified = t("shell.devices.form.verified");
    return [this.draft?.host, verified].filter(Boolean).join(" · ");
  }

  private renderBlock(block: Block, index: number) {
    if (block.fn === "service") return this.renderServiceBlock(block, index);
    return html`<div class="block" data-block=${index}>
      <div class="pair">${this.renderName(block, index)} ${this.renderRoom(block, index)}</div>
      ${this.renderFunction(block, index)}
      ${block.fn !== "" && IN_CIRCUIT.has(block.fn) ? this.renderCircuit(block, index) : nothing}
      ${
        block.fn !== "" && hasSwitchOption(block.fn, this.provides())
          ? this.renderSwitch(block, index)
          : nothing
      }
      ${index > 0 ? this.renderRemove(index) : nothing}
      ${this.errorBlock === index ? this.renderError() : nothing}
    </div>`;
  }

  /** Dienst (Tarif, Prognose, Wetter): gilt für die ganze Anlage, nur der Name ist wählbar */
  private renderServiceBlock(block: Block, index: number) {
    return html`<div class="block" data-block=${index}>
      ${this.renderName(block, index)}
      <span class="hint" data-testid="service-hint">${t("shell.devices.form.serviceHint")}</span>
      ${this.errorBlock === index ? this.renderError() : nothing}
    </div>`;
  }

  private renderName(block: Block, index: number) {
    return html`<label
      >${t("shell.devices.form.name")}
      <input
        name="name"
        required
        maxlength="80"
        .value=${block.name}
        @input=${(e: Event) => this.change(index, { name: (e.target as HTMLInputElement).value })}
    /></label>`;
  }

  /** Raum gruppiert nach Etage (oben zuerst), Außen zuletzt; Pflicht, sobald es Räume gibt */
  private renderRoom(block: Block, index: number) {
    const required = this.rooms.length > 0;
    return html`<label
      >${t("shell.devices.form.room")}
      <select
        name="room"
        ?required=${required}
        @change=${(e: Event) => this.change(index, { room: (e.target as HTMLSelectElement).value })}
      >
        <option value="" ?selected=${block.room === ""}>
          ${t(required ? "shell.devices.form.chooseRoom" : "shell.devices.form.noRoom")}
        </option>
        ${this.renderRoomOptions(block)}
      </select>
    </label>`;
  }

  private renderRoomOptions(block: Block) {
    return this.roomGroups().map(
      ([label, rooms]) =>
        html`<optgroup label=${label}>
          ${rooms.map(
            (room) =>
              html`<option value=${room.id} ?selected=${room.id === block.room}>
                ${room.name}
              </option>`,
          )}
        </optgroup>`,
    );
  }

  private roomGroups(): [string, Room[]][] {
    const byFloor: [string, Room[]][] = floorsTopDown(this.floors).map((floor) => [
      floorLabel(floor.level, floor.name, t).name,
      this.rooms.filter((room) => room.floor === floor.id),
    ]);
    const outside: [string, Room[]] = [
      t("shell.house.outside"),
      this.rooms.filter((room) => room.floor === null),
    ];
    return [...byFloor, outside].filter(([, rooms]) => rooms.length > 0);
  }

  private renderFunction(block: Block, index: number) {
    const free = new Set(this.freeFunctions(index));
    const options: TileOption[] = TILE_FUNCTIONS.map((fn) => ({
      ...{ value: fn, label: t(`shell.devices.fn.${fn}`), icon: TILE_ICONS[fn] },
      ...{ color: FUNCTION_TONES[fn], disabled: !free.has(fn) },
    }));
    return html`<div>
      <span class="muted">${t("shell.devices.form.fn")}</span>
      <voltgate-option-tiles
        label=${t("shell.devices.form.fn")}
        .options=${options}
        .value=${block.fn}
        @voltgate-change=${(e: CustomEvent<{ value: AssetFn }>) => this.setFunction(index, e.detail.value)}
      ></voltgate-option-tiles>
      <span class="hint">${t("shell.devices.form.fnHint")}</span>
    </div>`;
  }

  private renderCircuit(block: Block, index: number) {
    return html`<label
      >${t("shell.devices.form.circuit")}
      <select
        name="circuit"
        @change=${(e: Event) =>
          this.change(index, { circuit: (e.target as HTMLSelectElement).value })}
      >
        <option value="" ?selected=${block.circuit === ""}>
          ${t("shell.devices.form.noCircuit")}
        </option>
        ${this.circuits.map(
          (c) => html`<option value=${c.id} ?selected=${c.id === block.circuit}>${c.name}</option>`,
        )}
      </select>
    </label>`;
  }

  private renderSwitch(block: Block, index: number) {
    return html`<div class="note switch">
      <voltgate-toggle
        ?checked=${block.switchable}
        label=${t("shell.devices.form.switchable")}
        @voltgate-change=${(e: CustomEvent<{ checked: boolean }>) =>
          this.change(index, { switchable: e.detail.checked })}
      ></voltgate-toggle>
      <div>
        <b>${t("shell.devices.form.switchable")}</b>
        <div class="hint">${t("shell.devices.form.switchableHint")}</div>
      </div>
    </div>`;
  }

  private renderRemove(index: number) {
    return html`<voltgate-button
      variant="link"
      size="sm"
      icon="trash"
      @click=${() => (this.blocks = this.blocks.filter((_, i) => i !== index))}
      >${t("shell.devices.form.removeBlock")}</voltgate-button
    >`;
  }

  private saveLabel(): string {
    const count = this.blocks.length;
    return count === 1 ? t("shell.devices.form.save") : t("shell.devices.form.saveMany", { count });
  }

  private ownAssets(): Asset[] {
    const id = this.device?.id;
    return id === undefined ? [] : this.assets.filter((asset) => asset.device === id);
  }

  /** Eigene Geräte der Verbindung und alle Blöcke außer `index` (−1: alle) mit Funktion */
  private taken(index: number): { function: AssetFn }[] {
    const others = this.blocks.filter((block, i) => i !== index && block.fn !== "");
    return [...this.ownAssets(), ...others.map((block) => ({ function: block.fn as AssetFn }))];
  }

  /** Gibt es schon ein Netz (in `taken` oder in der Anlage)? */
  private hasGrid(taken: readonly { function: AssetFn }[]): boolean {
    const isGrid = (each: { function: AssetFn }) => each.function === "grid";
    return taken.some(isGrid) || this.assets.some(isGrid);
  }

  /** Freie Funktionen für den Block `index` (−1: vor dem ersten Block) gegen alle anderen */
  private freeFunctions(index: number): AssetFn[] {
    const taken = this.taken(index);
    const used = usedCapabilities(taken, this.provides());
    const allowed = allowedFunctions(this.provides(), used, this.hasGrid(taken));
    return TILE_FUNCTIONS.filter((fn) => allowed.has(fn));
  }

  /** Funktion des Links „+ Weiteres Gerät“: nächste fehlende aus `suggested`, sonst die erste freie */
  private nextBlockFunction(): AssetFn | undefined {
    const taken = this.taken(-1);
    const missing = missingSuggested(this.suggested, this.provides(), taken, this.hasGrid(taken));
    return nextFunction(missing, this.freeFunctions(this.blocks.length));
  }

  private newBlock(fn: AssetFn | "", name = ""): Block {
    return { name, room: "", fn, circuit: "", switchable: false };
  }

  private addBlock(fn: AssetFn): void {
    const name = blockName(this.connectionName(), fn, false, t);
    this.blocks = [...this.blocks, this.newBlock(fn, name)];
  }

  private setFunction(index: number, fn: AssetFn): void {
    this.change(index, { fn, switchable: false, ...(IN_CIRCUIT.has(fn) ? {} : { circuit: "" }) });
  }

  private change(index: number, patch: Partial<Block>): void {
    this.blocks = this.blocks.map((block, i) => (i === index ? { ...block, ...patch } : block));
  }

  private readonly submit = (event: Event) => {
    event.preventDefault();
    const missing = this.blocks.findIndex((block) => block.fn === "");
    if (missing >= 0) {
      Object.assign(this, { error: t("shell.devices.form.noFunction"), errorBlock: missing });
      return;
    }
    void this.create();
  };

  /** Fehlergrenze des Anlegens (nur eine Anfrage zugleich); der Fehler erscheint im passenden Block */
  private async create(): Promise<void> {
    if (this.busy) return;
    Object.assign(this, { busy: true, error: "", errorBlock: -1 });
    try {
      const device = this.draft?.body ?? { id: this.device?.id ?? "" };
      const body = { device, assets: this.blocks.map(bodyOf) };
      const created = await api<AssetList>("/api/v1/assets", { method: "POST", body });
      this.emit("voltgate-assets-created", { assets: created.assets });
    } catch (err) {
      const at = err instanceof ApiError ? blockOfError(this.blocks, err.code, err.details) : -1;
      Object.assign(this, { error: errorText(err), errorBlock: at });
    } finally {
      this.busy = false;
    }
  }

  private readonly back = () => this.emit("voltgate-back", undefined);

  private emit(name: string, detail: unknown): void {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }
}

function bodyOf(block: Block): AssetBody {
  return {
    function: block.fn as AssetFn,
    name: block.name.trim(),
    room: block.room || null,
    circuit: block.circuit || null,
    switchable: block.switchable,
  };
}

customElements.define("voltgate-asset-form", AssetForm);
