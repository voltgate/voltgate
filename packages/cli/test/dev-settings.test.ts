import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { devSettings, OFFLINE_CONFIG } from "../src/dev/core-process.js";
import { parseArgs } from "../src/cli.js";

describe("Einstellungen des Dev-Cores", () => {
  it("übernimmt Zeitraffer, Startzeit und mDNS-Datei nur, wenn gesetzt", () => {
    expect(devSettings({})).toEqual({});
    const settings = devSettings({
      ...{ timeScale: 60, startTime: "2026-06-21T09:00:00.000Z" },
      mdnsFile: "fixtures/mdns.json",
    });
    expect(settings).toEqual({
      ...{ timeScale: 60, startTime: "2026-06-21T09:00:00.000Z" },
      mdnsFile: resolve("fixtures/mdns.json"),
    });
  });

  it("offline: Katalog und Releases lokal und geschlossen, Suche und Karte aus", () => {
    const settings = devSettings({ offline: true });
    expect(settings).toEqual(OFFLINE_CONFIG);
    expect(settings).toMatchObject({ geocodeUrl: "", tileUrl: "" });
    for (const key of ["catalogUrl", "releaseUrl"]) {
      expect(new URL(String(settings[key])).hostname).toBe("127.0.0.1");
    }
    expect(devSettings({ offline: false })).toEqual({});
  });

  it("dev bleibt bei einem Addon-Ordner", () => {
    expect(() => parseArgs(["dev", "a", "b"])).toThrow(/Only one directory/);
  });
});
