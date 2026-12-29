// ADR-017, ADR-019: wirksame ESLint-Regeln je Datei. Flat Config ersetzt eine Regel, wenn ein
// späterer Block sie neu setzt; ein vergessener Eintrag fiele sonst nicht auf.
import { resolve } from "node:path";
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../..");
const TIMERS = ["setTimeout", "setInterval"];
const eslint = new ESLint({ cwd: ROOT });

/** Namen, die `no-restricted-globals` in der Datei verbietet */
async function bannedGlobals(file) {
  const config = await eslint.calculateConfigForFile(resolve(ROOT, file));
  const [severity, ...entries] = config.rules["no-restricted-globals"] ?? [0];
  if (severity !== 2) return [];
  return entries.map((entry) => (typeof entry === "string" ? entry : entry.name));
}

describe("wirksame ESLint-Regeln", () => {
  it.each([
    "packages/sdk/src/internal/semver.ts",
    "packages/sdk/src/internal/node/release.ts",
    "packages/core/src/core.ts",
    "addons/strategy-tariff/src/tariff.ts",
  ])("globale Timer sind verboten: %s", async (file) => {
    expect(await bannedGlobals(file)).toEqual(expect.arrayContaining(TIMERS));
  });

  it.each(["packages/core/src/clock.ts", "packages/sdk/src/worker/clock.ts"])(
    "die Uhren selbst dürfen Timer nutzen: %s",
    async (file) => {
      const banned = await bannedGlobals(file);
      expect(banned.filter((name) => TIMERS.includes(name))).toEqual([]);
    },
  );

  it("internal läuft ohne Node und DOM, der Node-Teil nicht", async () => {
    const platformGlobals = ["window", "document", "Buffer", "process"];
    const internal = await bannedGlobals("packages/sdk/src/internal/semver.ts");
    expect(internal).toEqual(expect.arrayContaining(platformGlobals));
    const node = await bannedGlobals("packages/sdk/src/internal/node/release.ts");
    expect(node.filter((name) => platformGlobals.includes(name))).toEqual([]);
  });

  it.each([
    'import { HouseRepo } from "./house-repo.js";',
    'import { ControlStore } from "../control/control-store.js";',
    'import { forgetNodes } from "../assets/forget.js";',
    'import { STORAGE_SETTINGS_SCHEMA } from "@voltgate/sdk/schema";',
  ])("Migrationen hängen nicht am laufenden Code: %s", async (code) => {
    const restricted = async (file) => {
      const [result] = await eslint.lintText(`${code}\n`, { filePath: resolve(ROOT, file) });
      return result.messages.filter((m) => m.ruleId === "@typescript-eslint/no-restricted-imports");
    };
    expect(await restricted("packages/core/src/house/migrate-site.ts")).toHaveLength(1);
    expect(await restricted("packages/core/src/control/storage-migration.ts")).toHaveLength(1);
    expect(await restricted("packages/core/src/house/house-service.ts")).toEqual([]);
  });

  it("Migrationen dürfen Typen aus dem Schema nutzen", async () => {
    const code = 'import type { SiteNode } from "@voltgate/sdk/schema";\n';
    const filePath = resolve(ROOT, "packages/core/src/house/migrate-site.ts");
    const [result] = await eslint.lintText(code, { filePath });
    expect(result.messages.map((m) => m.ruleId)).not.toContain(
      "@typescript-eslint/no-restricted-imports",
    );
  });
});
