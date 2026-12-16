import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { devSettings } from "../src/dev/core-process.js";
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

  it("dev bleibt bei einem Addon-Ordner", () => {
    expect(() => parseArgs(["dev", "a", "b"])).toThrow(/Only one directory/);
  });
});
