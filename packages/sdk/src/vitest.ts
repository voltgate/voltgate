// Vitest-Grundkonfiguration für Addon-Repos: Node-Umgebung, Tests unter test/
import { defineConfig, type ViteUserConfig } from "vitest/config";

type TestOptions = NonNullable<ViteUserConfig["test"]>;
type DepsOptions = NonNullable<NonNullable<TestOptions["server"]>["deps"]>;

/**
 * Vitest verarbeitet @voltgate/sdk selbst (statt es aus node_modules direkt an Node zu geben): nur so
 * lädt der Worker-Harness `src/worker.ts` samt TypeScript-Importen über Vitest
 */
const INLINE = [/[\\/]@voltgate[\\/]sdk[\\/]/];

function withInlineSdk(deps: DepsOptions = {}): DepsOptions {
  if (deps.inline === true) return deps;
  return { ...deps, inline: [...INLINE, ...(deps.inline ?? [])] };
}

/** Konfiguration mit Tests in `test/**\/*.test.ts`; `overrides` ergänzt bzw. ersetzt Felder */
export function defineAddonTestConfig(overrides: ViteUserConfig = {}): ViteUserConfig {
  const test = overrides.test ?? {};
  return defineConfig({
    ...overrides,
    test: {
      environment: "node",
      include: ["test/**/*.test.ts"],
      ...test,
      server: { ...test.server, deps: withInlineSdk(test.server?.deps) },
    },
  });
}
