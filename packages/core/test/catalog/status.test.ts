import { describe, expect, it } from "vitest";
import { isNewEntry } from "../../src/catalog/status.js";

const at = (iso: string) => Date.parse(iso);
const GENERATED = "2026-12-15T06:00:00Z";

describe("isNewEntry", () => {
  it("bis 30 Tage vor dem Bezugstag neu, ab 31 nicht mehr", () => {
    const now = at("2026-12-20T10:00:00Z");
    expect(isNewEntry("2026-12-15", GENERATED, now)).toBe(true);
    expect(isNewEntry("2026-11-15", GENERATED, now)).toBe(true);
    expect(isNewEntry("2026-11-14", GENERATED, now)).toBe(false);
  });

  it("Bezug ist das frühere von generated und jetzt", () => {
    // Alter Index: „neu“ bleibt nicht stehen, weil der Index lange nicht neu gebaut wurde
    expect(isNewEntry("2026-12-01", GENERATED, at("2027-06-01T00:00:00Z"))).toBe(true);
    expect(isNewEntry("2026-12-01", "2026-12-15T00:00:00Z", at("2026-12-02T00:00:00Z"))).toBe(true);
    expect(isNewEntry("2026-12-10", GENERATED, at("2026-12-02T00:00:00Z"))).toBe(false);
  });

  it("Datum nach dem Bezugstag, fehlend oder ungültig: nicht neu", () => {
    const now = at("2026-12-20T00:00:00Z");
    expect(isNewEntry("2026-12-16", GENERATED, now)).toBe(false);
    expect(isNewEntry(undefined, GENERATED, now)).toBe(false);
    expect(isNewEntry("bald", GENERATED, now)).toBe(false);
    expect(isNewEntry("2026-12-10", "kaputt", now)).toBe(true);
  });
});
