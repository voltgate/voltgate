import type { LoginSessionEntry } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import { sessionLabel, sessionStatus } from "../src/pages/account/sessions-model.js";

const t = (key: string, params?: Record<string, string | number>) =>
  params ? `${key.split(".").pop()} ${Object.values(params).join(",")}` : key.split(".").pop()!;

const NOW = Date.parse("2026-12-18T12:40:00+01:00");
const CLOCK = { now: NOW, timezone: "Europe/Berlin", locale: "de" };
const entry = (fields: Partial<LoginSessionEntry>): LoginSessionEntry => ({
  ...{ id: "0123456789abcdef", device: "phone", browser: "safari" },
  ...{ created: NOW - 86_400_000, lastSeen: null, current: false },
  ...fields,
});

describe("sessionLabel", () => {
  it("eigene Sitzung mit „Dieses Gerät“, andere mit Gerät und Browser", () => {
    expect(sessionLabel(entry({ device: "mac", current: true }), t)).toBe(
      "thisDevice · mac · safari",
    );
    expect(sessionLabel(entry({}), t)).toBe("phone · safari");
  });

  it("Sitzungen ohne Angaben (vor 0.8.0) als unbekanntes Gerät", () => {
    expect(sessionLabel(entry({ device: null, browser: null }), t)).toBe("unknown");
    expect(sessionLabel(entry({ device: null, browser: null, current: true }), t)).toBe(
      "thisDevice · unknown",
    );
  });
});

describe("sessionStatus", () => {
  it("„aktiv“ für die eigene, sonst die letzte Aktivität bzw. die Anmeldung", () => {
    expect(sessionStatus(entry({ current: true }), CLOCK, t)).toBe("active");
    const seen = Date.parse("2026-12-18T09:12:00+01:00");
    expect(sessionStatus(entry({ lastSeen: seen }), CLOCK, t)).toBe("last today 09:12");
    expect(sessionStatus(entry({}), CLOCK, t)).toBe("last yesterday 12:40");
  });
});
