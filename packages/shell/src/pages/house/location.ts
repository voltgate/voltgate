// Reiter „Standort“: links „Standort“ (Name, Adresssuche über den Core, Breite und Länge als Text oder
// von Hand, auf Wunsch vom Gerät, Hinweis zum Datenschutz) und „Zeitzone“ (Vorschlag aus dem Treffer,
// Sonnenzeiten), rechts die Karte mit Pin (nur mit `tileUrl`) und „Wer nutzt den Standort?“. Gespeichert
// wird über „Speichern“ im Seitenkopf nur die Gruppe `location` der Systemeinstellungen.
import type {
  GeocodeHit,
  LocationServices,
  SystemSettings,
  SystemSettingsBody,
} from "@voltgate/sdk/schema";
import { dayOf, sunTimes, timeOfDay } from "@voltgate/sdk/view";
import { css, html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import { cardStyles } from "../../card-styles.js";
import { guarded, guardedOnce } from "../../errors.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import {
  coordinateText,
  suggestedTimezone,
  timezoneLabel,
  timezoneOptions,
  zoneFor,
} from "./house-model.js";
import type { PinDetail } from "./location-map.js";
import "./location-map.js";
import "./location-search.js";
import "./location-users.js";

/** Eingaben als Text, wie sie in den Feldern stehen */
interface LocationDraft {
  houseName: string;
  address: string;
  latitude: string;
  longitude: string;
  timezone: string;
}

const BROWSER_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;
const SUPPORTED_ZONES: ReadonlySet<string> = new Set(Intl.supportedValuesOf("timeZone"));
const NS = "shell.house.location";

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
    services: { state: true },
    manual: { state: true },
    suggested: { state: true },
    saved: { state: true },
    busy: { state: true },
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
      .stack,
      .fields {
        display: grid;
        gap: var(--voltgate-space-3);
      }
      .stack {
        gap: var(--voltgate-layout-gap);
      }
      .pair {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: var(--voltgate-space-3);
      }
      .coords,
      .actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--voltgate-space-1-5) var(--voltgate-space-4);
      }
      .actions {
        gap: var(--voltgate-space-2);
      }
      .sun {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--voltgate-space-1-5) var(--voltgate-space-4);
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
  declare services: LocationServices | undefined;
  /** Zahlenfelder für Breite und Länge offen */
  declare manual: boolean;
  /** Zeitzone aus dem gewählten Treffer vorgeschlagen */
  declare suggested: boolean;
  declare saved: boolean;
  declare busy: boolean;
  declare error: string;

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, { draft: undefined, services: undefined, manual: false, suggested: false });
    Object.assign(this, { saved: false, busy: false, error: "" });
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void guarded(this, async () => {
      const [settings, services] = await Promise.all([
        api<SystemSettings>("/api/v1/settings/system"),
        api<LocationServices>("/api/v1/house/location-services"),
      ]);
      this.services = services;
      this.draft = draftOf(settings);
    });
  }

  /** „Speichern“ im Seitenkopf; danach liest die Shell den Hausnamen neu */
  async save(): Promise<void> {
    const draft = this.draft;
    if (!draft) return;
    await guardedOnce(this, async () => {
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
      <div class="cols">
        <div class="stack">${this.renderPlace(this.draft)} ${this.renderZone(this.draft)}</div>
        <div class="stack">
          ${this.renderMap(this.draft)}<voltgate-location-users></voltgate-location-users>
        </div>
      </div>`;
  }

  private renderMessages() {
    return html`<div class="messages">
      ${this.saved ? html`<p class="success" role="status">${t(`${NS}.saved`)}</p>` : nothing}
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
    </div>`;
  }

  private renderPlace(draft: LocationDraft) {
    const geocode = this.services?.geocode ?? false;
    return html`<voltgate-card heading=${t(`${NS}.place`)}>
      <div class="fields">
        ${this.renderName(draft)}
        <voltgate-location-search
          ?enabled=${geocode}
          .value=${draft.address}
          @voltgate-address=${(e: CustomEvent<string>) => this.change("address", e.detail)}
          @voltgate-place=${(e: CustomEvent<GeocodeHit>) => this.place(e.detail)}
        ></voltgate-location-search>
        ${this.manual || !geocode ? this.renderCoordinateFields(draft) : this.renderCoordinates(draft)}
        ${this.renderActions(geocode)} ${geocode ? this.renderPrivacy() : nothing}
      </div>
    </voltgate-card>`;
  }

  private renderName(draft: LocationDraft) {
    return html`<label
      >${t("core.system.field.houseName")}
      <input
        name="houseName"
        maxlength="80"
        .value=${draft.houseName}
        @input=${(e: Event) => this.change("houseName", (e.target as HTMLInputElement).value)}
    /></label>`;
  }

  /** Breite und Länge als Text (`47,98731° N`), ohne Werte ein Strich */
  private renderCoordinates(draft: LocationDraft) {
    const place = coordinatesOf(draft);
    const locale = store.i18n.locale;
    const text = (axis: "lat" | "lon") =>
      place ? coordinateText(place[axis], axis, locale, t) : "–";
    return html`<div class="coords" data-testid="coordinates">
      <span>${t("core.system.field.latitude")} <b>${text("lat")}</b></span>
      <span>${t("core.system.field.longitude")} <b>${text("lon")}</b></span>
    </div>`;
  }

  private renderCoordinateFields(draft: LocationDraft) {
    return html`<div class="pair">
      ${this.renderCoordinate("latitude", draft.latitude)}
      ${this.renderCoordinate("longitude", draft.longitude)}
    </div>`;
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

  /** „Koordinaten von Hand“ nur mit Suche; den Standort bietet der Browser nur in sicherem Kontext */
  private renderActions(geocode: boolean) {
    const locate = window.isSecureContext && "geolocation" in navigator;
    return html`<div class="actions">
      ${
        geocode && !this.manual
          ? html`<voltgate-button size="sm" icon="edit" @click=${() => (this.manual = true)}
              >${t(`${NS}.manual`)}</voltgate-button
            >`
          : nothing
      }
      ${
        locate
          ? html`<voltgate-button size="sm" icon="pin" @click=${this.locate}
              >${t(`${NS}.useCurrent`)}</voltgate-button
            >`
          : nothing
      }
    </div>`;
  }

  private renderPrivacy() {
    return html`<p class="note">
      <voltgate-icon name="info" size="16"></voltgate-icon><span>${t(`${NS}.privacy`)}</span>
    </p>`;
  }

  private renderMap(draft: LocationDraft) {
    const tileUrl = this.services?.tileUrl;
    if (!tileUrl) return nothing;
    const place = coordinatesOf(draft);
    return html`<voltgate-card heading=${t(`${NS}.mapTitle`)}>
      <small slot="actions" class="muted">${t(`${NS}.mapHint`)}</small>
      <voltgate-location-map
        tile-url=${tileUrl}
        .lat=${place?.lat ?? null}
        .lon=${place?.lon ?? null}
        @voltgate-pin=${(e: CustomEvent<PinDetail>) => this.pin(e.detail)}
      ></voltgate-location-map>
    </voltgate-card>`;
  }

  private renderZone(draft: LocationDraft) {
    const hint = this.suggested ? `${t(`${NS}.suggested`)} ` : "";
    return html`<voltgate-card heading=${t(`${NS}.timezone`)}>
      <label
        >${t("core.system.field.timezone")}
        <select name="timezone" @change=${this.onZone}>
          ${this.renderZoneOptions(draft.timezone)}
        </select>
      </label>
      <p class="muted" data-testid="timezone-hint">${hint}${t(`${NS}.timezoneHint`)}</p>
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
    if (!place) return html`<p class="muted sun" data-testid="sun">${t(`${NS}.sunMissing`)}</p>`;
    const zone = draft.timezone;
    const times = sunTimes(dayOf(Date.now(), zone), place.lat, place.lon, zone);
    return html`<div class="sun" data-testid="sun">
      <voltgate-icon name="sun" size="16" stroke="2"></voltgate-icon>
      ${
        times
          ? html`${this.renderTime("sunrise", times.sunrise, zone)}
            ${this.renderTime("sunset", times.sunset, zone)}`
          : html`<span>${t(`${NS}.sunNone`)}</span>`
      }
    </div>`;
  }

  private renderTime(key: "sunrise" | "sunset", ts: number, zone: string) {
    return html`<span>${t(`${NS}.${key}`)} <b>${timeOfDay(ts, zone)}</b></span>`;
  }

  private change(key: keyof LocationDraft, value: string): void {
    if (!this.draft) return;
    this.draft = { ...this.draft, [key]: value };
    this.saved = false;
  }

  /** Treffer der Suche: Adresse als Notiz, Breite und Länge, Zeitzone aus Land und Lage */
  private place(hit: GeocodeHit): void {
    this.change("address", hit.label);
    this.pin(hit);
    const zone = zoneFor(hit.countryCode, hit.lat, hit.lon, SUPPORTED_ZONES);
    if (zone) this.change("timezone", zone);
    this.suggested = zone !== null;
  }

  /** Pin bzw. Treffer: nur Breite und Länge, auf fünf Stellen (etwa 1 m) gerundet */
  private pin({ lat, lon }: PinDetail): void {
    this.change("latitude", lat.toFixed(5));
    this.change("longitude", lon.toFixed(5));
  }

  private readonly onZone = (event: Event) => {
    this.change("timezone", (event.target as HTMLSelectElement).value);
    this.suggested = false;
  };

  private readonly locate = () => {
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => this.pin({ lat: coords.latitude, lon: coords.longitude }),
      (err) => (this.error = t(`${NS}.locateFailed`, { message: err.message })),
    );
  };
}

customElements.define("voltgate-house-location", HouseLocation);
