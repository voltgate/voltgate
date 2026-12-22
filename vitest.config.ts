// Vitest-Projekte pro Paket; Pakete des Monorepos aus dem Quelltext (Exportbedingung `source`)
import { defaultClientConditions, defaultServerConditions } from "vite";
import { defineConfig } from "vitest/config";

const resolve = { conditions: ["source", ...defaultClientConditions] };
const ssr = { resolve: { conditions: ["source", ...defaultServerConditions] } };
const define = { __VOLTGATE_VERSION__: JSON.stringify("0.0.0-test") };

function nodeProject(name: string, root: string, globalSetup: string[] = []) {
  return {
    define,
    test: { name, root, environment: "node", include: ["test/**/*.test.ts"], globalSetup },
  };
}

export default defineConfig({
  resolve,
  ssr,
  test: {
    // `npm run coverage`: Bericht ohne Prozentziel (→ ADR-028)
    coverage: {
      provider: "v8",
      include: ["packages/*/src/**", "addons/*/src/**"],
      reporter: ["text-summary", "html"],
      reportsDirectory: "coverage",
    },
    projects: [
      nodeProject("sdk", "packages/sdk"),
      nodeProject("core", "packages/core", ["test/global-setup.ts"]),
      nodeProject("cli", "packages/cli"),
      nodeProject("create-addon", "packages/create-addon"),
      nodeProject("updater", "packages/updater"),
      {
        define,
        test: {
          name: "addons",
          root: "addons",
          environment: "node",
          include: ["*/test/**/*.test.ts"],
          exclude: ["*/test/**/*.view.test.ts"],
        },
      },
      {
        test: {
          name: "views",
          root: "addons",
          environment: "happy-dom",
          include: ["*/test/**/*.view.test.ts"],
        },
      },
      {
        test: {
          name: "scripts",
          root: "scripts",
          environment: "node",
          include: ["test/**/*.test.mjs"],
        },
      },
      {
        test: {
          name: "ui",
          root: "packages/ui",
          environment: "happy-dom",
          include: ["test/**/*.test.ts"],
        },
      },
      {
        test: {
          name: "shell",
          root: "packages/shell",
          environment: "happy-dom",
          include: ["test/**/*.test.ts"],
        },
      },
    ],
  },
});
