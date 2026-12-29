// Stromkreis anlegen bzw. bearbeiten (Dialog, mobil Sheet): Name, „Hängt an“, Strom je Phase,
// Leistung, Zähler, Geräte im Kreis mit „Gerät zuordnen“, Hinweis, „Löschen“ (nur leer) und „Sichern“.
// Meldet `voltgate-house-changed` (`keepOpen` nach dem Zuordnen) bzw. beim Schließen `voltgate-close`.
import type { Asset, AssetUpdateBody, Circuit, CircuitBody } from "@voltgate/sdk/schema";
import { css, html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import { cardStyles } from "../../card-styles.js";
import { guardedOnce } from "../../errors.js";
import { ignoreHeldEnter, submitOnEnter } from "../../form.js";
import { t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { inputOf, numberInput } from "./grid-dialog.js";

/** Funktionen, die im Baum unter einem Stromkreis stehen können */
const IN_TREE = new Set<Asset["function"]>(["producer", "storage", "consumer", "measurement"]);

/** Der Kreis selbst und alle Kreise darunter (kommen als Elternkreis nicht in Frage) */
export function circuitAndBelow(circuits: readonly Circuit[], id: string): Set<string> {
  const below = new Set([id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const circuit of circuits) {
      if (circuit.parent !== null && below.has(circuit.parent) && !below.has(circuit.id)) {
        below.add(circuit.id);
        grew = true;
      }
    }
  }
  return below;
}

/** Felder eines Kreises als Text */
interface CircuitDraft {
  name: string;
  parent: string;
  current: string;
  power: string;
  meter: string;
}

function draftOf(circuit: Circuit | null): CircuitDraft {
  return {
    name: circuit?.name ?? "",
    parent: circuit?.parent ?? "",
    current: inputOf(circuit?.maxCurrent),
    power: inputOf(circuit?.maxPower, 1000),
    meter: circuit?.meter ?? "",
  };
}

function bodyOf(draft: CircuitDraft): CircuitBody {
  return {
    ...{ name: draft.name.trim(), parent: draft.parent || null, meter: draft.meter || null },
    maxCurrent: numberInput(draft.current) ?? null,
    maxPower: numberInput(draft.power, 1000) ?? null,
  };
}

export class CircuitDialog extends LitElement {
  static override properties = {
    circuit: { attribute: false },
    circuits: { attribute: false },
    assets: { attribute: false },
    open: { type: Boolean },
    draft: { state: true },
    pick: { state: true },
    error: { state: true },
    busy: { state: true },
  };
  static override styles = [
    pageStyles,
    cardStyles,
    css`
      .pair {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: var(--voltgate-space-3);
      }
      .assign,
      .actions {
        display: flex;
        gap: var(--voltgate-space-2);
        align-items: center;
      }
      .assign select {
        flex: 1;
      }
      .actions {
        justify-content: space-between;
      }
    `,
  ];
  /** Bearbeiteter Kreis, `null` für einen neuen */
  declare circuit: Circuit | null;
  declare circuits: Circuit[];
  declare assets: Asset[];
  declare open: boolean;
  declare draft: CircuitDraft;
  declare pick: string;
  declare error: string;
  declare busy: boolean;
  private wasOpen = false;

  constructor() {
    super();
    Object.assign(this, { circuit: null, circuits: [], assets: [], open: false });
    Object.assign(this, { draft: draftOf(null), pick: "", error: "", busy: false });
  }

  protected override willUpdate(): void {
    if (this.open && !this.wasOpen) {
      Object.assign(this, { draft: draftOf(this.circuit), pick: "", error: "" });
    }
    this.wasOpen = this.open;
  }

  override render() {
    if (!this.open) return nothing;
    const heading = this.circuit
      ? t("shell.house.circuit.titleEdit", { name: this.circuit.name })
      : t("shell.house.circuit.titleNew");
    return html`<voltgate-dialog open width="480" heading=${heading} @voltgate-close=${this.close}>
      <form @submit=${this.submit} @keydown=${ignoreHeldEnter}>
        ${this.renderName()} ${this.renderParent()} ${this.renderLimits()} ${this.renderMeter()}
        ${this.renderDevices()}
        <p class="note">${t("shell.house.circuit.note")}</p>
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
        ${this.renderActions()} ${submitOnEnter(this.busy)}
      </form>
    </voltgate-dialog>`;
  }

  private renderName() {
    return html`<label
      >${t("shell.house.circuit.name")}
      <input
        name="name"
        maxlength="80"
        required
        .value=${this.draft.name}
        @input=${(e: Event) => this.change("name", (e.target as HTMLInputElement).value)}
    /></label>`;
  }

  private renderParent() {
    const excluded = this.circuit ? circuitAndBelow(this.circuits, this.circuit.id) : new Set();
    const options = this.circuits.filter((circuit) => !excluded.has(circuit.id));
    return html`<label
      >${t("shell.house.circuit.parent")}
      <select
        name="parent"
        @change=${(e: Event) => this.change("parent", (e.target as HTMLSelectElement).value)}
      >
        <option value="" ?selected=${this.draft.parent === ""}>
          ${t("shell.house.electric.grid")}
        </option>
        ${options.map(
          (c) =>
            html`<option value=${c.id} ?selected=${c.id === this.draft.parent}>${c.name}</option>`,
        )}
      </select>
    </label>`;
  }

  private renderLimits() {
    return html`<div class="pair">
      ${this.renderNumber("current", t("shell.house.circuit.current"))}
      ${this.renderNumber("power", t("shell.house.circuit.powerKw"))}
    </div>`;
  }

  private renderNumber(key: "current" | "power", label: string) {
    return html`<label
      >${label}
      <input
        name=${key}
        type="number"
        min="0"
        step="any"
        .value=${this.draft[key]}
        @input=${(e: Event) => this.change(key, (e.target as HTMLInputElement).value)}
    /></label>`;
  }

  private renderMeter() {
    const meters = this.assets.filter((asset) => asset.function === "measurement");
    return html`<label
      >${t("shell.house.circuit.meter")}
      <select
        name="meter"
        @change=${(e: Event) => this.change("meter", (e.target as HTMLSelectElement).value)}
      >
        <option value="" ?selected=${this.draft.meter === ""}>
          ${t("shell.house.circuit.noMeter")}
        </option>
        ${meters.map(
          (m) =>
            html`<option value=${m.id} ?selected=${m.id === this.draft.meter}>${m.name}</option>`,
        )}
      </select>
    </label>`;
  }

  /** Geräte im Kreis; zuordnen erst nach dem Speichern */
  private renderDevices() {
    const circuit = this.circuit;
    if (!circuit) return html`<p class="hint">${t("shell.house.circuit.assignHint")}</p>`;
    const inside = this.assets.filter((asset) => asset.circuit === circuit.id);
    return html`<div>
      <span class="muted">${t("shell.house.circuit.devices")}</span>
      <div class="list" data-testid="circuit-devices">
        ${inside.map((asset) => html`<div class="li"><span class="t">${asset.name}</span></div>`)}
      </div>
      ${this.renderAssign(circuit)}
    </div>`;
  }

  private renderAssign(circuit: Circuit) {
    const free = this.assets.filter((a) => IN_TREE.has(a.function) && a.circuit !== circuit.id);
    if (free.length === 0) return nothing;
    return html`<div class="assign">
      <select
        name="assign"
        aria-label=${t("shell.house.circuit.assignPick")}
        @change=${(e: Event) => (this.pick = (e.target as HTMLSelectElement).value)}
      >
        <option value="" ?selected=${this.pick === ""}>
          ${t("shell.house.circuit.assignPick")}
        </option>
        ${free.map((a) => html`<option value=${a.id} ?selected=${a.id === this.pick}>${a.name}</option>`)}
      </select>
      ${this.renderAssignButton()}
    </div>`;
  }

  private renderAssignButton() {
    return html`<voltgate-button
      size="sm"
      icon="plus"
      ?disabled=${this.pick === "" || this.busy}
      @click=${this.assign}
      >${t("shell.house.circuit.assign")}</voltgate-button
    >`;
  }

  private renderActions() {
    const circuit = this.circuit;
    const blocked =
      circuit !== null &&
      (this.assets.some((a) => a.circuit === circuit.id) ||
        this.circuits.some((c) => c.parent === circuit.id));
    return html`<div class="actions">
        ${circuit ? this.renderDelete(blocked) : html`<span></span>`}
        <voltgate-button variant="primary" type="submit" ?disabled=${this.busy}
          >${t("shell.house.circuit.save")}</voltgate-button
        >
      </div>
      ${blocked ? html`<p class="muted">${t("shell.house.circuit.deleteBlocked")}</p>` : nothing}`;
  }

  private renderDelete(blocked: boolean) {
    return html`<voltgate-button
      variant="danger"
      size="sm"
      icon="trash"
      ?disabled=${blocked || this.busy}
      @click=${this.deleteCircuit}
      >${t("shell.house.circuit.delete")}</voltgate-button
    >`;
  }

  private change(key: keyof CircuitDraft, value: string): void {
    this.draft = { ...this.draft, [key]: value };
  }

  private readonly submit = (event: Event) => {
    event.preventDefault();
    void guardedOnce(this, async () => {
      const path = this.circuit
        ? `/api/v1/house/circuits/${this.circuit.id}`
        : "/api/v1/house/circuits";
      await api(path, { method: this.circuit ? "PUT" : "POST", body: bodyOf(this.draft) });
      this.changed(false);
    });
  };

  /** Gerät in diesen Kreis: alle Felder des Geräts bleiben, nur der Kreis ändert sich */
  private readonly assign = () =>
    guardedOnce(this, async () => {
      const asset = this.assets.find((each) => each.id === this.pick);
      if (!asset || !this.circuit) return;
      const { function: fn, name, icon, room, settings } = asset;
      const body: AssetUpdateBody = {
        function: fn,
        name,
        room,
        settings,
        circuit: this.circuit.id,
      };
      if (icon !== null) body.icon = icon as AssetUpdateBody["icon"];
      await api(`/api/v1/assets/${asset.id}`, { method: "PUT", body });
      this.pick = "";
      this.changed(true);
    });

  private readonly deleteCircuit = () =>
    guardedOnce(this, async () => {
      if (!this.circuit) return;
      await api(`/api/v1/house/circuits/${this.circuit.id}`, { method: "DELETE" });
      this.changed(false);
    });

  private changed(keepOpen: boolean): void {
    this.dispatchEvent(
      new CustomEvent("voltgate-house-changed", {
        detail: { room: null, keepOpen },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private readonly close = () => {
    this.dispatchEvent(new CustomEvent("voltgate-close"));
  };
}

customElements.define("voltgate-circuit-dialog", CircuitDialog);
