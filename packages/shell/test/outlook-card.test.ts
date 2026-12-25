import type { AssetOutlook } from "@voltgate/sdk/schema";
import { afterEach, describe, expect, it } from "vitest";

// Legende der Karte „Vorschau · nächste 24 h“: Preis und PV nur mit Werten (Texte der Shell in en)
await import("@voltgate/ui");
await import("../src/pages/devices/outlook-card.js");
type OutlookCard = import("../src/pages/devices/outlook-card.js").OutlookCard;

const FROM = Date.parse("2026-01-10T00:00:00+01:00");
const H = 3_600_000;
const SERIES = { slots: [{ start: FROM, end: FROM + H, value: 20 }] };

function outlook(extra: Partial<AssetOutlook> = {}): AssetOutlook {
  return {
    ...{ asset: "wallbox", function: "consumer", from: FROM, to: FROM + 24 * H },
    ...{ switching: "allowed", mode: "smart", manual: null, reason: null, threshold: null },
    ...{ battery: null, strategies: [], prices: null, pv: null, power: 2000 },
    ...extra,
  };
}

async function legend(value: AssetOutlook): Promise<string> {
  const card = document.createElement("voltgate-device-outlook") as OutlookCard;
  card.outlook = value;
  document.body.append(card);
  await card.updateComplete;
  return card.shadowRoot!.querySelector('[data-testid="outlook-legend"]')!.textContent ?? "";
}

afterEach(() => document.body.replaceChildren());

describe("voltgate-device-outlook", () => {
  it("Legende mit Preis (Höhe) und PV, wenn es Werte gibt", async () => {
    const text = await legend(outlook({ prices: SERIES, pv: SERIES }));
    expect(text).toContain("Price per quarter hour (height)");
    expect(text).toContain("PV forecast");
  });

  it("ohne Tarif und Prognose weder Preis noch PV in der Legende", async () => {
    const text = await legend(outlook());
    expect(text).not.toContain("Price per quarter hour");
    expect(text).not.toContain("PV forecast");
  });
});
