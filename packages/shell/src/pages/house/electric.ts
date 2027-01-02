// Reiter „Elektrik“: Karte „Netzanschluss“ (Zähler, Grenze, Vergütung, Jetzt), Karte „Stromkreise“
// (oben der Netzanschluss, darunter die Kreise) mit Auslastung je Grenze aus `ControlSummary.limits`
// und rechts der abgeleitete Baum der Regelung mit Icon je Knotentyp.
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
import { dayOf } from "@voltgate/sdk/view";
import { formatValue } from "@voltgate/ui";
import { css, html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import { cardStyles } from "../../card-styles.js";
import { guarded } from "../../errors.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { timezone } from "../../view-context.js";
import { subscribe } from "../../ws.js";
import "./circuit-dialog.js";
import "./grid-dialog.js";
import {
  circuitRows,
  feedInText,
  limitText,
  treeRows,
  type CircuitRow,
  type TreeRow,
} from "./house-model.js";

/** Offener Dialog: Netzanschluss, neuer Kreis (`null`) bzw. ein Kreis */
type Editing = { grid: true } | { circuit: Circuit | null } | null;

/** Zeile in „Stromkreise“: Netzanschluss oder ein Kreis */
interface LimitRow {
  id: string;
  name: string;
  detail: string;
  depth: number;
  load: LimitLoad | undefined;
  open: () => void;
}

/** Icon und Farbe je Knotentyp im Baum der Regelung (wie im Entwurf A) */
const TREE_ICONS: Record<TreeRow["type"], string> = {
  grid: "grid",
  producer: "sun",
  storage: "battery",
  consumer: "plug",
  measurement: "gauge",
  circuit: "fuse",
};

/** Einrückung je Ebene in „Stromkreise“ und im Baum [px] */
const INDENT = 22;

const TREE_STYLES = css`
  .tree {
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: var(--voltgate-font-size-sm);
  }
  .tree li {
    position: relative;
    display: flex;
    gap: var(--voltgate-space-2);
    align-items: center;
    padding: var(--voltgate-space-1-5) 0;
  }
  .tree li[data-depth]:not([data-depth="0"])::before {
    content: "";
    position: absolute;
    top: 0;
    bottom: 50%;
    left: calc(var(--indent) - 14px);
    width: 10px;
    border-left: 1.5px solid var(--voltgate-color-border);
    border-bottom: 1.5px solid var(--voltgate-color-border);
  }
  .tree li > voltgate-icon {
    flex: none;
    color: var(--voltgate-color-muted);
  }
  .tree li[data-type="grid"] > voltgate-icon {
    color: var(--voltgate-color-grid);
  }
  .tree li[data-type="producer"] > voltgate-icon {
    color: var(--voltgate-color-pv);
  }
  .tree li[data-type="storage"] > voltgate-icon {
    color: var(--voltgate-color-battery);
  }
  .tree li[data-type="consumer"] > voltgate-icon {
    color: var(--voltgate-color-consumer);
  }
  .tree li[data-type="grid"],
  .tree li[data-type="circuit"] {
    font-weight: 600;
  }
  .tree .free {
    color: var(--voltgate-color-warning);
  }
`;

const ELECTRIC_STYLES = css`
  .cols {
    display: grid;
    grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr);
    gap: var(--voltgate-layout-gap);
    align-items: start;
  }
  .circuit {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) minmax(120px, 200px) auto;
    gap: var(--voltgate-space-2-5);
    align-items: center;
    width: 100%;
    padding: var(--voltgate-space-2-5) 0;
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
    gap: var(--voltgate-space-1-5);
    font-weight: 600;
  }
  .circuit small {
    display: block;
    flex-basis: 100%;
    color: var(--voltgate-color-muted);
    font-weight: 400;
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

/**
 * Badge einer Grenze, die gegriffen hat: eine höchste Phase „L<n> voll“; ohne Phasenwerte oder
 * mit mehreren gleich hohen Phasen (z. B. dreiphasige Wallbox) „voll“
 */
function fullText(load: LimitLoad): string {
  const currents = load.currents ?? [];
  const top = Math.max(...currents);
  const tops = currents.flatMap((value, index) => (value >= top - 0.05 ? [index] : []));
  if (tops.length !== 1) return t("shell.house.electric.full");
  return t("shell.house.electric.phaseFull", { n: (tops[0] ?? 0) + 1 });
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
    now: { state: true },
    editing: { state: true },
    error: { state: true },
  };
  static override styles = [pageStyles, cardStyles, ELECTRIC_STYLES, TREE_STYLES];
  declare house: HouseInfo | undefined;
  declare assets: Asset[];
  declare limits: LimitLoad[];
  declare nodes: Site["nodes"];
  declare live: LiveNode[];
  /** Zeit des Core aus `site.live`, `null` bis zum ersten Wert */
  declare now: number | null;
  declare editing: Editing;
  declare error: string;
  private unsubscribe: (() => void)[] = [];

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, { house: undefined, assets: [], limits: [], nodes: [], live: [] });
    Object.assign(this, { now: null, editing: null, error: "" });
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
      subscribe("site.live", (p) => {
        const { ts, nodes } = p as SiteLive;
        Object.assign(this, { now: ts, live: nodes });
      }),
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

  /**
   * Nach dem Speichern neu laden. Mit `keepOpen` bleibt der Dialog offen: der Kreis nach dem Zuordnen
   * (mit neuem Stand) und der Netzanschluss, wenn erst die Vergütung gespeichert ist
   */
  private onChanged(keepOpen: boolean): void {
    void this.load().then(() => {
      const editing = this.editing;
      if (keepOpen && editing && "grid" in editing) return;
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
      ${this.renderGridValues(house)}
    </voltgate-card>`;
  }

  private renderGridValues(house: HouseInfo) {
    return html`<dl class="dl">
      <dt>${t("shell.house.electric.meter")}</dt>
      <dd>${this.renderMeter()}</dd>
      <dt>${t("shell.house.electric.limit")}</dt>
      <dd>${limitText(house.grid, t, store.i18n.locale)}</dd>
      <dt>${t("shell.house.electric.feedIn")}</dt>
      <dd data-testid="feed-in">${this.feedInNow(house)}</dd>
      <dt>${t("shell.house.electric.now")}</dt>
      <dd>${this.gridNow()}</dd>
    </dl>`;
  }

  private renderMeter() {
    const meter = this.assets.find((asset) => asset.function === "grid");
    return meter
      ? html`<a href="#/devices/${meter.id}">${meter.name}</a>`
      : html`<a href="#/devices/new">${t("shell.house.electric.noMeter")}</a>`;
  }

  /** Vergütung von heute laut Core, nicht nach der Uhr des Browsers */
  private feedInNow(house: HouseInfo): string {
    if (this.now === null) return "–";
    return feedInText(house.feedIn ?? [], dayOf(this.now, timezone()), t, store.i18n.locale);
  }

  /** Leistung am Netz: + = Bezug, − = Einspeisung (docs/capabilities.md) */
  private gridNow(): string {
    const power = this.live.find((node) => node.parent === null)?.power;
    if (typeof power !== "number") return "–";
    const key = power >= 0 ? "shell.house.electric.import" : "shell.house.electric.export";
    return t(key, { value: watt(Math.abs(power)) });
  }

  /** Netzanschluss als oberste Grenze, darunter die Stromkreise eingerückt (wie im Entwurf A) */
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
      ${this.renderGridRow(house)} ${rows.map((row) => this.renderCircuit(row))}
      ${
        rows.length === 0
          ? html`<p class="muted">${t("shell.house.electric.noCircuits")}</p>`
          : nothing
      }
    </voltgate-card>`;
  }

  private renderGridRow(house: HouseInfo) {
    const root = this.nodes.find((node) => node.parent === null);
    const meter = this.assets.find((asset) => asset.function === "grid");
    const detail = [limitText(house.grid, t, store.i18n.locale), meter?.name].filter(Boolean);
    return this.renderLimitRow({
      ...{ id: "grid", name: t("shell.house.electric.grid"), detail: detail.join(" · ") },
      ...{ depth: 0, load: this.limits.find((each) => each.node === root?.id) },
      open: () => (this.editing = { grid: true }),
    });
  }

  private renderCircuit({ circuit, depth, devices }: CircuitRow) {
    const devicesText = devices.join(", ") || t("shell.house.electric.noDevices");
    return this.renderLimitRow({
      ...{ id: circuit.id, name: circuit.name, depth: depth + 1 },
      detail: `${limitText(circuit, t, store.i18n.locale)} · ${devicesText}`,
      load: this.limits.find((each) => each.node === circuit.id),
      open: () => (this.editing = { circuit }),
    });
  }

  private renderLimitRow(row: LimitRow) {
    return html`<button
      class="circuit"
      data-circuit=${row.id}
      style="padding-left: ${row.depth * INDENT}px"
      @click=${row.open}
    >
      <voltgate-icon name="fuse" size="18"></voltgate-icon>
      <span class="n">${row.name} ${fullBadge(row.load)} <small>${row.detail}</small></span>
      ${row.load ? this.renderBars(row.load) : html`<span></span>`}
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
        ?estimated=${load.estimated}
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
    const indent = `${row.depth * INDENT}px`;
    return html`<li
      style="padding-left: ${indent}; --indent: ${indent}"
      data-type=${row.type}
      data-depth=${row.depth}
    >
      <voltgate-icon name=${TREE_ICONS[row.type]} size="16"></voltgate-icon>
      <span class=${row.unassigned ? "free" : ""} title=${row.names.join(", ")}>${label}</span>
    </li>`;
  }

  private renderDialogs(house: HouseInfo) {
    const editing = this.editing;
    const close = () => (this.editing = null);
    return html`<voltgate-grid-dialog
        .limits=${house.grid}
        .feedIn=${house.feedIn ?? []}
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
