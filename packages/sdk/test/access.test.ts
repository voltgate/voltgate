import { describe, expect, it } from "vitest";
import {
  canSetNotification,
  canSetTarget,
  canSwitch,
  grantable,
  type SwitchAsset,
} from "../src/access.js";
import { NOTIFICATION_KINDS } from "../src/schema/notifications.js";

const plug: SwitchAsset = { id: "plug", function: "consumer", switchable: true };
const lamp: SwitchAsset = { id: "lamp", function: "consumer", switchable: false };
const battery: SwitchAsset = { id: "ess", function: "storage", switchable: true };
const meter: SwitchAsset = { id: "house", function: "measurement", switchable: false };

describe("canSwitch", () => {
  it("alle Rechte: jedes Gerät mit Erlaubnis und Speicher", () => {
    const all = { scope: "admin" as const, switchable: "all" as const };
    expect([plug, lamp, battery, meter].map((a) => canSwitch(all, a))).toEqual([
      true,
      false,
      true,
      false,
    ]);
  });

  it("User: nur freigegebene Geräte, die Erlaubnis zählt zuerst", () => {
    const user = { scope: "read" as const, switchable: ["plug", "lamp"] };
    expect(canSwitch(user, plug)).toBe(true);
    expect(canSwitch(user, lamp)).toBe(false);
    expect(canSwitch(user, battery)).toBe(false);
  });

  it("Leser und anonym: nichts", () => {
    expect(canSwitch({ scope: "read", switchable: [] }, plug)).toBe(false);
    expect(canSwitch({ scope: null, switchable: [] }, battery)).toBe(false);
  });
});

describe("canSetTarget", () => {
  it("Admin immer, auch an Kreisen und Verbrauchern ohne Erlaubnis", () => {
    const admin = { scope: "admin" as const, switchable: "all" as const };
    expect(canSetTarget(admin)).toBe(true);
    expect(canSetTarget(admin, lamp)).toBe(true);
  });

  it("User nur an freigegebenen, schaltbaren Geräten; Token control nie", () => {
    const user = { scope: "read" as const, switchable: ["plug"], user: { id: 2 } };
    expect(canSetTarget(user, plug)).toBe(true);
    expect(canSetTarget(user, battery)).toBe(false);
    expect(canSetTarget(user)).toBe(false);
    const token = { scope: "control" as const, switchable: "all" as const, user: null };
    expect(canSetTarget(token)).toBe(false);
    expect(canSetTarget(token, plug)).toBe(false);
  });
});

describe("canSetNotification", () => {
  const allowed = (session: Parameters<typeof canSetNotification>[0]) =>
    NOTIFICATION_KINDS.filter((kind) => canSetNotification(session, kind));

  it("Stufe admin alles, Benutzer nur „Gestartet“ und „Fertig“, auch ohne Freigabe", () => {
    expect(allowed({ scope: "admin", switchable: "all" })).toEqual([...NOTIFICATION_KINDS]);
    const user = { scope: "read" as const, switchable: [], user: { id: 2 } };
    expect(allowed(user)).toEqual(["started", "finished"]);
  });

  it("Tokens read und control und ohne Anmeldung nichts", () => {
    expect(allowed({ scope: "control", switchable: "all", user: null })).toEqual([]);
    expect(allowed({ scope: "read", switchable: [], user: null })).toEqual([]);
    expect(allowed({ scope: null, switchable: [] })).toEqual([]);
  });
});

describe("grantable", () => {
  it("Verbraucher mit Schalter bzw. Wallbox und Speicher", () => {
    expect(grantable("consumer", ["switch@1", "meter.power@1"])).toBe(true);
    expect(grantable("consumer", ["charger@1"])).toBe(true);
    expect(grantable("consumer", ["meter.power@1"])).toBe(false);
    expect(grantable("storage", [])).toBe(true);
    expect(grantable("measurement", ["switch@1"])).toBe(false);
    expect(grantable("producer", ["switch@1"])).toBe(false);
  });
});
