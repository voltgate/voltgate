// Empfehlung „Passt zu deinem Haus“ über den Karten des Marketplace (Entscheidung 9 in Plan T4):
// unabhängig von Suche und Chips aus allen stabilen Einträgen berechnet
import type {
  DeviceTypeList,
  MarketplaceDeviceTypeList,
  MarketplaceEntry,
  MarketplaceList,
  SystemSettings,
} from "@voltgate/sdk/schema";
import { html } from "lit";
import { api } from "../../api.js";
import { t } from "../../store.js";
import { recommendations } from "./addon-model.js";
import { entryText } from "./marketplace-entry.js";

/** Empfohlener Eintrag oder `null`; jeder Fehler der vier Abfragen blendet nur die Empfehlung aus */
export async function loadRecommendation(): Promise<MarketplaceEntry | null> {
  try {
    const [entries, offers, types, settings] = await Promise.all([
      api<MarketplaceList>("/api/v1/marketplace?channel=stable"),
      api<MarketplaceDeviceTypeList>("/api/v1/marketplace/device-types"),
      api<DeviceTypeList>("/api/v1/device-types"),
      api<SystemSettings>("/api/v1/settings/system"),
    ]);
    const hasLocation = settings.latitude !== undefined && settings.longitude !== undefined;
    const nameOf = (entry: MarketplaceEntry) => entryText(entry, "name");
    const found = recommendations(entries.entries, offers.types, types.types, hasLocation, nameOf);
    return found[0] ?? null;
  } catch {
    // Bewusst still: Die Empfehlung ist ein Zusatz, die Karten darunter melden eigene Fehler
    return null;
  }
}

/** Banner mit Name, Begründung, Beschreibung und „Ansehen“ (öffnet den Installationsdialog) */
export function renderRecommendation(
  entry: MarketplaceEntry,
  busy: boolean,
  open: (entry: MarketplaceEntry) => void,
) {
  const name = entryText(entry, "name");
  return html`<voltgate-banner variant="info" data-testid="recommendation">
    <voltgate-icon slot="icon" name="sparkle"></voltgate-icon>
    <span
      ><strong>${t("shell.marketplace.recommend")}</strong>
      ${t("shell.marketplace.recommendText", { name })} ${entryText(entry, "description")}</span
    >
    <voltgate-button slot="actions" size="sm" ?disabled=${busy} @click=${() => open(entry)}
      >${t("shell.marketplace.recommendOpen")}</voltgate-button
    >
  </voltgate-banner>`;
}
