import { describe, expect, it } from "vitest";
import {
  permissionsOf,
  samePermissions,
  splitPermissions,
} from "../../src/internal/permissions.js";

describe("Berechtigungen im Katalog-Auszug", () => {
  it("teilt in die Felder von 0.8.0 und die übrigen", () => {
    const all = { network: ["api.test"], upload: { maxMb: 2 }, location: "read" as const };
    expect(splitPermissions(all)).toEqual({
      permissions: { network: ["api.test"], upload: { maxMb: 2 } },
      extraPermissions: { location: "read" },
    });
    expect(splitPermissions({})).toEqual({ permissions: {}, extraPermissions: {} });
  });

  it("führt zusammen und lässt unbekannte Berechtigungen weg", () => {
    const manifest = {
      permissions: { history: "write" as const },
      extraPermissions: { location: "read" as const, future: { x: 1 } },
    };
    expect(permissionsOf(manifest)).toEqual({ history: "write", location: "read" });
    expect(permissionsOf({ permissions: {} })).toEqual({});
  });

  it("vergleicht unabhängig von der Reihenfolge der Schlüssel", () => {
    expect(
      samePermissions(
        { location: "read", network: ["a", "b"] },
        { network: ["a", "b"], location: "read", upload: undefined },
      ),
    ).toBe(true);
    expect(samePermissions({ location: "read" }, {})).toBe(false);
    expect(samePermissions({ network: ["a", "b"] }, { network: ["b", "a"] })).toBe(false);
  });
});
