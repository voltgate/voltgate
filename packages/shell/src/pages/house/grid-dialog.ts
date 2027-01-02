// Netzanschluss: Grenzen der Hauptsicherung (Strom je Phase und Leistung, leer = ohne Grenze,
// `PUT /api/v1/house/grid`) und Vergütung für Einspeisung (`PUT /api/v1/house/feed-in`, zuerst und nur
// bei geänderten Sätzen). Meldet `voltgate-house-changed` (`keepOpen`, wenn nur die Vergütung
// gespeichert ist) bzw. beim Schließen `voltgate-close`.
import type { FeedInRate, GridLimits } from "@voltgate/sdk/schema";
import { html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import { guardedOnce } from "../../errors.js";
import { submitOnEnter } from "../../form.js";
import { t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { feedInFields, feedInStyles } from "./feed-in-fields.js";
import { type FeedInDraft, feedInDraft, feedInOf, sameFeedIn } from "./house-model.js";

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
    feedIn: { attribute: false },
    open: { type: Boolean },
    current: { state: true },
    power: { state: true },
    draft: { state: true },
    error: { state: true },
    busy: { state: true },
  };
  static override styles = [pageStyles, feedInStyles];
  declare limits: GridLimits;
  /** Gespeicherte Vergütung */
  declare feedIn: FeedInRate[];
  declare open: boolean;
  declare current: string;
  declare power: string;
  /** Eingaben der Vergütung */
  declare draft: FeedInDraft;
  declare error: string;
  declare busy: boolean;
  private wasOpen = false;

  constructor() {
    super();
    Object.assign(this, { limits: {}, open: false, current: "", power: "", error: "" });
    Object.assign(this, { feedIn: [], draft: feedInDraft([]), busy: false });
  }

  /** Beim Öffnen die gespeicherten Werte übernehmen */
  protected override willUpdate(): void {
    if (this.open && !this.wasOpen) {
      this.current = inputOf(this.limits.maxCurrent);
      this.power = inputOf(this.limits.maxPower, 1000);
      this.draft = feedInDraft(this.feedIn);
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
        ${this.renderFields()} ${feedInFields(this.draft, (draft) => (this.draft = draft))}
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
    const feedIn = feedInOf(this.draft);
    if ("error" in feedIn) this.error = t(feedIn.error);
    else void guardedOnce(this, () => this.save(feedIn.rates));
  };

  /** Zuerst die Vergütung: Lehnt der Core sie ab, bleiben auch die Grenzen unverändert */
  private async save(rates: FeedInRate[]): Promise<void> {
    const changed = !sameFeedIn(rates, this.feedIn);
    if (changed) await api("/api/v1/house/feed-in", { method: "PUT", body: { rates } });
    try {
      await api("/api/v1/house/grid", { method: "PUT", body: this.limitsBody() });
    } catch (err) {
      // Die Karte zeigt schon die neue Vergütung, Dialog und Eingaben bleiben
      if (changed) this.notifyChanged(true);
      throw err;
    }
    this.notifyChanged(false);
  }

  private limitsBody(): GridLimits {
    const maxCurrent = numberInput(this.current);
    const maxPower = numberInput(this.power, 1000);
    return {
      ...(maxCurrent !== undefined && { maxCurrent }),
      ...(maxPower !== undefined && { maxPower }),
    };
  }

  private notifyChanged(keepOpen: boolean): void {
    const detail = { room: null, keepOpen };
    this.dispatchEvent(
      new CustomEvent("voltgate-house-changed", { detail, bubbles: true, composed: true }),
    );
  }

  private readonly close = () => {
    this.dispatchEvent(new CustomEvent("voltgate-close"));
  };
}

customElements.define("voltgate-grid-dialog", GridDialog);
