// Grenzen des Netzanschlusses (Hauptsicherung): Strom je Phase und Leistung, leer = ohne Grenze
// (`PUT /api/v1/house/grid`); meldet `voltgate-house-changed` bzw. beim Schließen `voltgate-close`
import type { GridLimits } from "@voltgate/sdk/schema";
import { html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import { guardedOnce } from "../../errors.js";
import { submitOnEnter } from "../../form.js";
import { t } from "../../store.js";
import { pageStyles } from "../../styles.js";

/** Zahl aus einem Feld; leer bzw. ungültig = `undefined` */
export function numberInput(value: string, factor = 1): number | undefined {
  const parsed = Number(value.replace(",", "."));
  return value.trim() === "" || !Number.isFinite(parsed) ? undefined : parsed * factor;
}

/** Feldwert aus einer Grenze (kW bei `factor` 1000) */
export function inputOf(value: number | null | undefined, factor = 1): string {
  return typeof value === "number" ? String(value / factor) : "";
}

export class GridDialog extends LitElement {
  static override properties = {
    limits: { attribute: false },
    open: { type: Boolean },
    current: { state: true },
    power: { state: true },
    error: { state: true },
    busy: { state: true },
  };
  static override styles = pageStyles;
  declare limits: GridLimits;
  declare open: boolean;
  declare current: string;
  declare power: string;
  declare error: string;
  declare busy: boolean;
  private wasOpen = false;

  constructor() {
    super();
    Object.assign(this, { limits: {}, open: false, current: "", power: "", error: "" });
    this.busy = false;
  }

  /** Beim Öffnen die gespeicherten Grenzen übernehmen */
  protected override willUpdate(): void {
    if (this.open && !this.wasOpen) {
      this.current = inputOf(this.limits.maxCurrent);
      this.power = inputOf(this.limits.maxPower, 1000);
      this.error = "";
    }
    this.wasOpen = this.open;
  }

  override render() {
    if (!this.open) return nothing;
    return html`<voltgate-dialog
      open
      width="420"
      heading=${t("shell.house.circuit.gridTitle")}
      @voltgate-close=${this.close}
    >
      <form @submit=${this.submit}>
        ${this.renderFields()}
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
        <voltgate-button variant="primary" type="submit"
          >${t("shell.house.circuit.save")}</voltgate-button
        >
        ${submitOnEnter(this.busy)}
      </form>
    </voltgate-dialog>`;
  }

  private renderFields() {
    return html`${this.renderNumber("maxCurrent", t("shell.house.circuit.current"), this.current)}
      <p class="hint">${t("shell.house.circuit.gridPhaseHint")}</p>
      ${this.renderNumber("maxPower", t("shell.house.circuit.powerKw"), this.power)}
      <p class="hint">${t("shell.house.circuit.gridHint")}</p>`;
  }

  private renderNumber(name: "maxCurrent" | "maxPower", label: string, value: string) {
    return html`<label
      >${label}
      <input
        name=${name}
        type="number"
        min="0"
        step="any"
        .value=${value}
        @input=${(e: Event) => {
          const text = (e.target as HTMLInputElement).value;
          if (name === "maxCurrent") this.current = text;
          else this.power = text;
        }}
    /></label>`;
  }

  private readonly submit = (event: Event) => {
    event.preventDefault();
    void guardedOnce(this, async () => {
      const body: GridLimits = {};
      const maxCurrent = numberInput(this.current);
      const maxPower = numberInput(this.power, 1000);
      if (maxCurrent !== undefined) body.maxCurrent = maxCurrent;
      if (maxPower !== undefined) body.maxPower = maxPower;
      await api("/api/v1/house/grid", { method: "PUT", body });
      this.dispatchEvent(
        new CustomEvent("voltgate-house-changed", {
          detail: { room: null },
          bubbles: true,
          composed: true,
        }),
      );
    });
  };

  private readonly close = () => {
    this.dispatchEvent(new CustomEvent("voltgate-close"));
  };
}

customElements.define("voltgate-grid-dialog", GridDialog);
