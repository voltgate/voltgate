// Adresssuche für Haus › Standort: sucht erst nach Enter bzw. „Suchen“ (Regel von Nominatim),
// Treffer als Liste mit ↑/↓/Enter; meldet `voltgate-place {label, lat, lon, countryCode}`.
// Ohne eingerichtete Suche (`enabled` aus) steht statt des Knopfs ein Hinweis.
import type { GeocodeHit, GeocodeResult } from "@voltgate/sdk/schema";
import { css, html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import { cardStyles } from "../../card-styles.js";
import { guarded } from "../../errors.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";

const NS = "shell.house.location";
const MIN_QUERY = 3;

/** Erste Zeile fett (bis zum ersten Komma nach der Hausnummer), Rest gedämpft */
export function splitLabel(label: string): [string, string] {
  const parts = label.split(", ");
  const head = /^\d/.test(parts[0] ?? "") && parts.length > 1 ? 2 : 1;
  return [parts.slice(0, head).join(" "), parts.slice(head).join(", ")];
}

export class LocationSearch extends LitElement {
  static override properties = {
    enabled: { type: Boolean },
    value: { type: String },
    hits: { state: true },
    active: { state: true },
    busy: { state: true },
    error: { state: true },
  };
  static override styles = [
    pageStyles,
    cardStyles,
    css`
      .row {
        display: flex;
        gap: var(--voltgate-space-2);
        align-items: center;
      }
      voltgate-search {
        flex: 1;
        min-width: 0;
      }
      .hits {
        margin: var(--voltgate-space-2) 0 0;
        padding: 4px 10px;
        border: 1px solid var(--voltgate-color-border);
        border-radius: var(--voltgate-radius-control);
        list-style: none;
      }
      .hits .li {
        cursor: pointer;
      }
      .hits .li[aria-selected="true"] {
        background: var(--voltgate-color-neutral-subtle);
      }
    `,
  ];
  declare enabled: boolean;
  /** Text im Feld (Adresse aus den Einstellungen) */
  declare value: string;
  declare hits: GeocodeHit[] | undefined;
  declare active: number;
  declare busy: boolean;
  declare error: string;

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, { enabled: false, value: "", hits: undefined, active: 0, busy: false });
    this.error = "";
  }

  override render() {
    return html`<div class="row">
        <voltgate-search
          .value=${this.value}
          label=${t("core.system.field.address")}
          placeholder=${t(`${NS}.searchPlaceholder`)}
          @input=${this.onInput}
          @keydown=${this.onKey}
        ></voltgate-search>
        ${this.enabled ? this.renderButton() : nothing}
      </div>
      ${this.enabled ? nothing : html`<small class="muted">${t(`${NS}.searchOff`)}</small>`}
      ${this.renderHits()}
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}`;
  }

  private renderButton() {
    return html`<voltgate-button icon="search" ?disabled=${this.busy} @click=${this.search}
      >${t(`${NS}.search`)}</voltgate-button
    >`;
  }

  private renderHits() {
    if (!this.hits) return nothing;
    if (this.hits.length === 0) return html`<p class="muted">${t(`${NS}.noResults`)}</p>`;
    return html`<ul class="hits" role="listbox" aria-label=${t(`${NS}.results`)}>
      ${this.hits.map((hit, index) => this.renderHit(hit, index))}
    </ul>`;
  }

  private renderHit(hit: GeocodeHit, index: number) {
    const [head, rest] = splitLabel(hit.label);
    return html`<li
      class="li"
      role="option"
      aria-selected=${index === this.active ? "true" : "false"}
      @click=${() => this.choose(hit)}
    >
      <voltgate-icon name="pin" size="16"></voltgate-icon>
      <span class="t"><span class="name">${head}</span><small>${rest}</small></span>
    </li>`;
  }

  private readonly onInput = (event: Event) => {
    this.value = (event.target as HTMLInputElement).value;
    this.hits = undefined;
    this.emit("voltgate-address", this.value);
  };

  /** Enter sucht bzw. übernimmt den markierten Treffer; ↑/↓ wählen in der Liste */
  private readonly onKey = (event: KeyboardEvent) => {
    const hits = this.hits ?? [];
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step && hits.length > 0) {
      event.preventDefault();
      this.active = (this.active + step + hits.length) % hits.length;
    } else if (event.key === "Enter" && this.enabled) {
      event.preventDefault();
      const hit = hits[this.active];
      if (hit) this.choose(hit);
      else void this.search();
    }
  };

  private readonly search = async () => {
    const q = this.value.trim();
    if (q.length < MIN_QUERY || this.busy) return;
    this.busy = true;
    await guarded(this, async () => {
      const headers = { "accept-language": store.i18n.locale };
      const init = { method: "POST" as const, body: { q }, headers };
      this.hits = (await api<GeocodeResult>("/api/v1/house/geocode", init)).results;
      this.active = 0;
    });
    this.busy = false;
  };

  private choose(hit: GeocodeHit): void {
    this.hits = undefined;
    this.value = hit.label;
    this.emit("voltgate-place", hit);
  }

  private emit(name: string, detail: unknown): void {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }
}

customElements.define("voltgate-location-search", LocationSearch);
