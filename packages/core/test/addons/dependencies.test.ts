import type { AddonManifest } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import {
  assertDependenciesActive,
  assertEngine,
  assertNotInUse,
} from "../../src/addons/dependencies.js";

function manifest(id: string, version: string, extra: Partial<AddonManifest> = {}): AddonManifest {
  return {
    id,
    version,
    license: "MIT",
    name: `${id}.name`,
    description: `${id}.description`,
    engines: { voltgate: "^1.0.0-beta" },
    categories: ["device"],
    ...extra,
  };
}

const sg = manifest("sg-ready", "1.0.0", { dependencies: { modbus: "^1.2.0" } });

function codeOf(fn: () => void): string {
  try {
    fn();
    return "ok";
  } catch (err) {
    return (err as { code: string }).code;
  }
}

describe("Abhängigkeiten", () => {
  it.each([
    ["fehlend", [], "dependency-missing"],
    ["inaktiv", [{ manifest: manifest("modbus", "1.2.0"), enabled: false }], "dependency-missing"],
    [
      "falsche Version",
      [{ manifest: manifest("modbus", "2.0.0"), enabled: true }],
      "dependency-missing",
    ],
    [
      "Vorabversion außerhalb",
      [{ manifest: manifest("modbus", "1.3.0-beta.1"), enabled: true }],
      "dependency-missing",
    ],
    ["passend", [{ manifest: manifest("modbus", "1.4.1"), enabled: true }], "ok"],
  ])("%s", (_name, installed, code) => {
    expect(codeOf(() => assertDependenciesActive(sg, installed))).toBe(code);
  });

  it("nennt Details der fehlenden Abhängigkeit", () => {
    try {
      assertDependenciesActive(sg, [{ manifest: manifest("modbus", "1.0.0"), enabled: true }]);
    } catch (err) {
      expect(err).toMatchObject({
        status: 409,
        details: { dependency: "modbus", range: "^1.2.0", installed: "1.0.0", enabled: true },
      });
    }
  });

  it("verweigert Deaktivieren, solange aktive Addons darauf aufbauen", () => {
    const modbus = { manifest: manifest("modbus", "1.2.0"), enabled: true };
    expect(codeOf(() => assertNotInUse("modbus", [modbus, { manifest: sg, enabled: true }]))).toBe(
      "dependency-in-use",
    );
    expect(codeOf(() => assertNotInUse("modbus", [modbus, { manifest: sg, enabled: false }]))).toBe(
      "ok",
    );
  });

  it("prüft engines.voltgate mit Vorabversionen", () => {
    expect(codeOf(() => assertEngine(manifest("a", "1.0.0"), "1.0.0-beta.3"))).toBe("ok");
    expect(
      codeOf(() =>
        assertEngine(manifest("a", "1.0.0", { engines: { voltgate: "^1.0.0" } }), "1.0.0-beta.3"),
      ),
    ).toBe("engine-incompatible");
    expect(
      codeOf(() =>
        assertEngine(
          manifest("a", "1.0.0", { engines: { voltgate: ">=1.0.0-beta.5" } }),
          "1.0.0-beta.3",
        ),
      ),
    ).toBe("engine-incompatible");
  });
});
