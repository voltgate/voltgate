// Reiter „Standort“: Karten „Standort“ (Name, Adresse nur zur Anzeige, Breite und Länge, auf Wunsch vom
// Gerät) und „Zeitzone“ (Auswahl mit Abkürzung und Versatz, Sonnenzeiten von heute). Gespeichert wird
// über „Speichern“ im Seitenkopf nur die Gruppe `location` der Systemeinstellungen.
import type { SystemSettings, SystemSettingsBody } from "@voltgate/sdk/schema";
import { dayOf, sunTimes, timeOfDay } from "@voltgate/sdk/view";
import { css, html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import { cardStyles } from "../../card-styles.js";
import { guarded } from "../../errors.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { suggestedTimezone, timezoneLabel, timezoneOptions } from "./house-model.js";

/** Eingaben als Text, wie sie in den Feldern stehen */
interface LocationDraft {
  houseName: string;
  address: string;
  latitude: string;
  longitude: string;
  timezone: string;
}

const BROWSER_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Beschriftungen je Sprache und Zone, einmal berechnet (über 400 Zonen) */
const zoneLabels = new Map<string, string>();

function zoneLabel(zone: string, locale: string): string {
  const key = `${locale}|${zone}`;
  let label = zoneLabels.get(key);
  if (label === undefined) {
    label = timezoneLabel(zone, locale, Date.now());
    zoneLabels.set(key, label);
  }
  return label;
}

function draftOf(settings: SystemSettings): LocationDraft {
  return {
    houseName: settings.houseName ?? "",
    address: settings.address ?? "",
    latitude: settings.latitude?.toString() ?? "",
    longitude: settings.longitude?.toString() ?? "",
    timezone: suggestedTimezone(settings.timezone, BROWSER_ZONE),
  };
}

/** Leere Felder löschen den Wert */
function bodyOf(draft: LocationDraft): SystemSettingsBody {
  const text = (value: string) => value.trim() || null;
  const number = (value: string) => (value.trim() === "" ? null : Number(value.replace(",", ".")));
  return {
    ...{ houseName: text(draft.houseName), address: text(draft.address) },
    ...{ latitude: number(draft.latitude), longitude: number(draft.longitude) },
    timezone: draft.timezone,
  };
}

/** Breite und Länge als Zahlen, `null` wenn eine fehlt oder ungültig ist */
function coordinatesOf(draft: LocationDraft): { lat: number; lon: number } | null {
  const { latitude: lat, longitude: lon } = bodyOf(draft);
  if (typeof lat !== "number" || typeof lon !== "number") return null;
  return Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
}

export class HouseLocation extends LitElement {
  static override properties = {
    draft: { state: true },
    saved: { state: true },
    error: { state: true },
  };
  static override styles = [
    pageStyles,
    cardStyles,
    css`
      .cols {
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
        gap: var(--voltgate-layout-gap);
        align-items: start;
      }
      .fields {
        display: grid;
        gap: var(--voltgate-space-3);
      }
      .pair {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: var(--voltgate-space-3);
      }
      .sun {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px 18px;
        margin-top: var(--voltgate-space-3);
      }
      .sun voltgate-icon {
        color: var(--voltgate-color-pv);
      }
      .messages {
        margin-bottom: var(--voltgate-space-3);
      }
      @media (max-width: 899px) {
        .cols {
          grid-template-columns: minmax(0, 1fr);
        }
      }
    `,
  ];
  declare draft: LocationDraft | undefined;
  declare saved: boolean;
  declare error: string;

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, { draft: undefined, saved: false, error: "" });
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void guarded(this, async () => {
      this.draft = draftOf(await api<SystemSettings>("/api/v1/settings/system"));
    });
  }

  /** „Speichern“ im Seitenkopf; danach liest die Shell den Hausnamen neu */
  async save(): Promise<void> {
    const draft = this.draft;
    if (!draft) return;
    await guarded(this, async () => {
      const body = bodyOf(draft);
      this.draft = draftOf(
        await api<SystemSettings>("/api/v1/settings/system", { method: "PUT", body }),
      );
      this.saved = true;
      await store.refresh();
    });
  }

  override render() {
    if (!this.draft)
      return this.error
        ? html`<p class="error" role="alert">${this.error}</p>`
        : html`<p class="hint">${t("shell.loading")}</p>`;
    return html`${this.renderMessages()}
      <div class="cols">${this.renderPlace(this.draft)} ${this.renderZone(this.draft)}</div>`;
  }

  private renderMessages() {
    return html`<div class="messages">
      ${
        this.saved
          ? html`<p class="success" role="status">${t("shell.house.location.saved")}</p>`
          : nothing
      }
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
    </div>`;
  }

  private renderPlace(draft: LocationDraft) {
    return html`<voltgate-card heading=${t("shell.house.location.place")}>
      <div class="fields">
        ${this.renderText("houseName", t("core.system.field.houseName"), 80)}
        ${this.renderText("address", t("core.system.field.address"), 200)}
        <span class="muted">${t("shell.house.location.addressHint")}</span>
        <div class="pair">
          ${this.renderCoordinate("latitude", draft.latitude)}
          ${this.renderCoordinate("longitude", draft.longitude)}
        </div>
        ${this.renderGeolocation()}
      </div>
    </voltgate-card>`;
  }

  private renderText(key: "houseName" | "address", label: string, max: number) {
    return html`<label
      >${label}
      <input
        name=${key}
        maxlength=${max}
        .value=${this.draft?.[key] ?? ""}
        @input=${(e: Event) => this.change(key, (e.target as HTMLInputElement).value)}
    /></label>`;
  }

  private renderCoordinate(key: "latitude" | "longitude", value: string) {
    const limit = key === "latitude" ? 90 : 180;
    return html`<label
      >${t(`core.system.field.${key}`)}
      <input
        name=${key}
        type="number"
        step="0.00001"
        min=${-limit}
        max=${limit}
        .value=${value}
        @input=${(e: Event) => this.change(key, (e.target as HTMLInputElement).value)}
    /></label>`;
  }

  /** Nur in sicherem Kontext (HTTPS bzw. localhost) bietet der Browser den Standort an */
  private renderGeolocation() {
    if (!window.isSecureContext || !("geolocation" in navigator)) return nothing;
    return html`<div>
      <voltgate-button size="sm" icon="pin" @click=${this.locate}
        >${t("shell.house.location.useCurrent")}</voltgate-button
      >
    </div>`;
  }

  private renderZone(draft: LocationDraft) {
    return html`<voltgate-card heading=${t("shell.house.location.timezone")}>
      <label
        >${t("core.system.field.timezone")}
        <select
          name="timezone"
          @change=${(e: Event) => this.change("timezone", (e.target as HTMLSelectElement).value)}
        >
          ${this.renderZoneOptions(draft.timezone)}
        </select>
      </label>
      <p class="muted">${t("shell.house.location.timezoneHint")}</p>
      ${this.renderSun(draft)}
    </voltgate-card>`;
  }

  private renderZoneOptions(selected: string) {
    const locale = store.i18n.locale;
    return timezoneOptions(selected).map(
      (zone) =>
        html`<option value=${zone} ?selected=${zone === selected}>
          ${zoneLabel(zone, locale)}
        </option>`,
    );
  }

  /** Sonnenzeiten von heute; ohne Breite und Länge ein Hinweis, im Polarsommer bzw. -winter keine */
  private renderSun(draft: LocationDraft) {
    const place = coordinatesOf(draft);
    if (!place)
      return html`<p class="muted sun" data-testid="sun">
        ${t("shell.house.location.sunMissing")}
      </p>`;
    const zone = draft.timezone;
    const times = sunTimes(dayOf(Date.now(), zone), place.lat, place.lon, zone);
    return html`<div class="sun" data-testid="sun">
      <voltgate-icon name="sun" size="16" stroke="2"></voltgate-icon>
      ${
        times
          ? html`${this.renderTime("sunrise", times.sunrise, zone)}
            ${this.renderTime("sunset", times.sunset, zone)}`
          : html`<span>${t("shell.house.location.sunNone")}</span>`
      }
    </div>`;
  }

  private renderTime(key: "sunrise" | "sunset", ts: number, zone: string) {
    return html`<span>${t(`shell.house.location.${key}`)} <b>${timeOfDay(ts, zone)}</b></span>`;
  }

  private change(key: keyof LocationDraft, value: string): void {
    if (!this.draft) return;
    this.draft = { ...this.draft, [key]: value };
    this.saved = false;
  }

  /** Breite und Länge vom Gerät, auf fünf Stellen (etwa 1 m) gerundet */
  private readonly locate = () => {
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        this.change("latitude", coords.latitude.toFixed(5));
        this.change("longitude", coords.longitude.toFixed(5));
      },
      (err) => (this.error = t("shell.house.location.locateFailed", { message: err.message })),
    );
  };
}

customElements.define("voltgate-house-location", HouseLocation);
