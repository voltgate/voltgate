// Reiter „Elektrik“: Karte „Netzanschluss“ (Zähler, Grenze, Jetzt), Karte „Stromkreise“ mit
// Auslastung je Grenze aus `ControlSummary.limits` und rechts der abgeleitete Baum der Regelung.
// Live über die WS-Themen `control`, `site` und `site.live`.
import type {
  Asset,
  AssetList,
  Circuit,
  ControlSummary,
  HouseInfo,
  LimitLoad,
  LiveNode,
  Site,
  SiteLive,
} from "@voltgate/sdk/schema";
import { formatValue } from "@voltgate/ui";
import { css, html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import { cardStyles } from "../../card-styles.js";
import { guarded } from "../../errors.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { subscribe } from "../../ws.js";
import "./circuit-dialog.js";
import "./grid-dialog.js";
import { circuitRows, limitText, treeRows, type CircuitRow, type TreeRow } from "./house-model.js";

/** Offener Dialog: Netzanschluss, neuer Kreis (`null`) bzw. ein Kreis */
type Editing = { grid: true } | { circuit: Circuit | null } | null;

const ELECTRIC_STYLES = css`
  .cols {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 320px;
    gap: var(--voltgate-layout-gap);
    align-items: start;
  }
  .circuit {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) minmax(120px, 200px) auto;
    gap: 10px;
    align-items: center;
    width: 100%;
    padding: 10px 0;
    border: 0;
    border-top: 1px solid var(--voltgate-color-divider);
    background: none;
    color: var(--voltgate-color-text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .circuit:first-of-type {
    border-top: 0;
  }
  .circuit:focus-visible {
    outline: 3px solid var(--voltgate-color-focus-ring);
  }
  .circuit .n {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    font-weight: 600;
  }
  .circuit small {
    display: block;
    color: var(--voltgate-color-muted);
    font-weight: 400;
  }
  .tree {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .tree li {
    display: flex;
    gap: 6px;
    align-items: baseline;
  }
  .tree .free {
    color: var(--voltgate-color-warning);
  }
  @media (max-width: 899px) {
    .cols {
      grid-template-columns: minmax(0, 1fr);
    }
    .circuit {
      grid-template-columns: auto minmax(0, 1fr) auto;
    }
    .circuit voltgate-phase-bars {
      grid-column: 2 / 4;
      grid-row: 2;
    }
  }
`;

/** Badge einer Grenze, die gegriffen hat: höchste Phase „L<n> voll“, ohne Phasenwerte „voll“ */
function fullText(load: LimitLoad): string {
  if (!load.currents || load.currents.length === 0) return t("shell.house.electric.full");
  const top = load.currents.indexOf(Math.max(...load.currents));
  return t("shell.house.electric.phaseFull", { n: top + 1 });
}

function fullBadge(load: LimitLoad | undefined) {
  return load?.limiting
    ? html`<voltgate-badge variant="danger">${fullText(load)}</voltgate-badge>`
    : nothing;
}

function watt(value: number): string {
  const formatted = formatValue(value, "W", store.i18n.locale);
  return `${formatted.number} ${formatted.unit}`;
}

export class HouseElectric extends LitElement {
  static override properties = {
    house: { state: true },
    assets: { state: true },
    limits: { state: true },
    nodes: { state: true },
    live: { state: true },
    editing: { state: true },
    error: { state: true },
  };
  static override styles = [pageStyles, cardStyles, ELECTRIC_STYLES];
  declare house: HouseInfo | undefined;
  declare assets: Asset[];
  declare limits: LimitLoad[];
  declare nodes: Site["nodes"];
  declare live: LiveNode[];
  declare editing: Editing;
  declare error: string;
  private unsubscribe: (() => void)[] = [];

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, { house: undefined, assets: [], limits: [], nodes: [], live: [] });
    Object.assign(this, { editing: null, error: "" });
    this.addEventListener("voltgate-house-changed", (e) =>
      this.onChanged((e as CustomEvent<{ keepOpen?: boolean }>).detail.keepOpen === true),
    );
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.load();
    this.unsubscribe = [
      subscribe("control", (p) => (this.limits = (p as ControlSummary).limits ?? [])),
      subscribe("site", (p) => (this.nodes = (p as Site).nodes)),
      subscribe("site.live", (p) => (this.live = (p as SiteLive).nodes)),
    ];
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    for (const stop of this.unsubscribe) stop();
  }

  private load(): Promise<void> {
    return guarded(this, async () => {
      const [house, assets] = await Promise.all([
        api<HouseInfo>("/api/v1/house"),
        api<AssetList>("/api/v1/assets"),
      ]);
      Object.assign(this, { house, assets: assets.assets });
    });
  }

  /** Nach dem Speichern neu laden; beim Zuordnen bleibt der Kreis offen (mit neuem Stand) */
  private onChanged(keepOpen: boolean): void {
    void this.load().then(() => {
      const editing = this.editing;
      if (!keepOpen || !editing || !("circuit" in editing) || !editing.circuit) {
        this.editing = null;
        return;
      }
      const id = editing.circuit.id;
      this.editing = { circuit: this.house?.circuits.find((c) => c.id === id) ?? null };
    });
  }

  override render() {
    const house = this.house;
    if (!house)
      return this.error
        ? html`<p class="error" role="alert">${this.error}</p>`
        : html`<p class="hint">${t("shell.loading")}</p>`;
    return html`${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      <div class="cols">
        <div class="stack">${this.renderGrid(house)} ${this.renderCircuits(house)}</div>
        ${this.renderTree()}
      </div>
      ${this.renderDialogs(house)}`;
  }

  private renderGrid(house: HouseInfo) {
    return html`<voltgate-card heading=${t("shell.house.electric.grid")} data-testid="grid">
      <voltgate-button
        slot="actions"
        variant="link"
        size="sm"
        icon="edit"
        @click=${() => (this.editing = { grid: true })}
        >${t("shell.house.electric.edit")}</voltgate-button
      >
      <dl class="dl">
        <dt>${t("shell.house.electric.meter")}</dt>
        <dd>${this.renderMeter()}</dd>
        <dt>${t("shell.house.electric.limit")}</dt>
        <dd>${limitText(house.grid, t, store.i18n.locale)}</dd>
        <dt>${t("shell.house.electric.now")}</dt>
        <dd>${this.gridNow()}</dd>
      </dl>
    </voltgate-card>`;
  }

  private renderMeter() {
    const meter = this.assets.find((asset) => asset.function === "grid");
    return meter
      ? html`<a href="#/devices/${meter.id}">${meter.name}</a>`
      : html`<a href="#/devices/new">${t("shell.house.electric.noMeter")}</a>`;
  }

  /** Leistung am Netz: + = Bezug, − = Einspeisung (docs/capabilities.md) */
  private gridNow(): string {
    const power = this.live.find((node) => node.parent === null)?.power;
    if (typeof power !== "number") return "–";
    const key = power >= 0 ? "shell.house.electric.import" : "shell.house.electric.export";
    return t(key, { value: watt(Math.abs(power)) });
  }

  private renderCircuits(house: HouseInfo) {
    const rows = circuitRows(house.circuits, this.assets);
    return html`<voltgate-card heading=${t("shell.house.electric.circuits")} data-testid="circuits">
      <voltgate-button
        slot="actions"
        size="sm"
        icon="plus"
        @click=${() => (this.editing = { circuit: null })}
        >${t("shell.house.electric.addCircuit")}</voltgate-button
      >
      ${
        rows.length === 0
          ? html`<p class="muted">${t("shell.house.electric.noCircuits")}</p>`
          : rows.map((row) => this.renderCircuit(row))
      }
    </voltgate-card>`;
  }

  private renderCircuit({ circuit, depth, devices }: CircuitRow) {
    const load = this.limits.find((each) => each.node === circuit.id);
    const devicesText = devices.join(", ") || t("shell.house.electric.noDevices");
    return html`<button
      class="circuit"
      data-circuit=${circuit.id}
      style="padding-left: ${depth * 22}px"
      @click=${() => (this.editing = { circuit })}
    >
      <voltgate-icon name="fuse" size="18"></voltgate-icon>
      <span class="n"
        >${circuit.name} ${fullBadge(load)}
        <small>${limitText(circuit, t, store.i18n.locale)} · ${devicesText}</small></span
      >
      ${load ? this.renderBars(load) : html`<span></span>`}
      <voltgate-icon name="chev-r" size="16"></voltgate-icon>
    </button>`;
  }

  /** Mit Stromgrenze Balken in A, sonst ein Balken der Leistung gegen `maxPower` */
  private renderBars(load: LimitLoad) {
    if (load.maxCurrent !== null)
      return html`<voltgate-phase-bars
        .currents=${load.currents}
        max=${load.maxCurrent}
        a=${load.a}
      ></voltgate-phase-bars>`;
    return html`<voltgate-phase-bars
      .currents=${null}
      max=${load.maxPower ?? 0}
      a=${load.w}
      label=${t("shell.house.electric.power")}
    ></voltgate-phase-bars>`;
  }

  private renderTree() {
    const rows = treeRows(this.nodes);
    return html`<voltgate-card heading=${t("shell.house.electric.tree")} data-testid="tree">
      ${
        rows.length === 0
          ? html`<p class="muted">${t("shell.loading")}</p>`
          : html`<ul class="tree">
              ${rows.map((row) => this.renderTreeRow(row))}
            </ul>`
      }
      <p class="note">${t("shell.house.electric.treeHint")}</p>
    </voltgate-card>`;
  }

  private renderTreeRow(row: TreeRow) {
    const count = row.names.length;
    const label = row.unassigned
      ? t(count === 1 ? "shell.house.electric.unassignedOne" : "shell.house.electric.unassigned", {
          count,
        })
      : row.names.join(", ");
    return html`<li style="padding-left: ${row.depth * 16}px" data-type=${row.type}>
      <span class="muted">${row.depth > 0 ? "└" : ""}</span>
      <span class=${row.unassigned ? "free" : ""} title=${row.names.join(", ")}>${label}</span>
    </li>`;
  }

  private renderDialogs(house: HouseInfo) {
    const editing = this.editing;
    const close = () => (this.editing = null);
    return html`<voltgate-grid-dialog
        .limits=${house.grid}
        ?open=${editing !== null && "grid" in editing}
        @voltgate-close=${close}
      ></voltgate-grid-dialog>
      <voltgate-circuit-dialog
        .circuit=${editing !== null && "circuit" in editing ? editing.circuit : null}
        .circuits=${house.circuits}
        .assets=${this.assets}
        ?open=${editing !== null && "circuit" in editing}
        @voltgate-close=${close}
      ></voltgate-circuit-dialog>`;
  }
}

customElements.define("voltgate-house-electric", HouseElectric);
