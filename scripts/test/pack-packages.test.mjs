import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PACKAGES, publishManifest, selectPackages } from "../pack-packages.mjs";

describe("pack-packages", () => {
  it("packt ohne Auswahl alle Pakete, darunter @voltgate/ui", () => {
    expect(selectPackages()).toEqual(PACKAGES);
    expect(PACKAGES).toContain("packages/ui");
  });

  it("wählt mit `only` Pakete über den Ordnernamen", () => {
    expect(selectPackages(["ui", "sdk"])).toEqual(["packages/sdk", "packages/ui"]);
  });

  it("lehnt unbekannte Pakete ab", () => {
    expect(() => selectPackages(["sdk", "core"])).toThrow("Unbekannte Pakete: core");
  });

  it("setzt Workspace-Abhängigkeiten auf die Version des Pakets", () => {
    const pkg = { name: "@voltgate/ui", private: true, dependencies: { "@voltgate/sdk": "*" } };
    const out = publishManifest(pkg, { "@voltgate/sdk": "0.2.0" });
    expect(out).toEqual({ name: "@voltgate/ui", dependencies: { "@voltgate/sdk": "^0.2.0" } });
  });

  // Die gebauten Typen des SDK enthalten Muster aus typebox (`TRecord<"^.*$", …>`). Eine andere Version
  // bei den Addons liest sie anders: seit 1.4.13 wurde aus `Record<string, …>` `Record<".*", …>`
  it("typebox steht im SDK und im Core fest auf der Version, mit der gebaut wird", () => {
    const read = (path) => JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url)));
    const { version } = read("node_modules/typebox/package.json");
    expect(read("packages/sdk/package.json").dependencies.typebox).toBe(version);
    expect(read("packages/core/package.json").dependencies.typebox).toBe(version);
  });
});
