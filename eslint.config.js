// ESLint: typgeprüfte Regeln, kein console.*, Funktionen ≤ 20 Zeilen, Zeit nur über die Core-Uhr
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import globals from "globals";

/** `new Date()` ohne Argument liest die Systemuhr */
const noSystemTime = {
  selector: "NewExpression[callee.name='Date'][arguments.length=0]",
  message: "Zeit über clock.now()",
};

/** Globale Timer; jeder Block, der `no-restricted-globals` neu setzt, übernimmt die Liste (→ ADR-017) */
const clockGlobals = [
  { name: "setTimeout", message: "Timer über ctx.clock bzw. die Core-Uhr" },
  { name: "setInterval", message: "Timer über ctx.clock bzw. die Core-Uhr" },
];

/** Zeit und Timer nur über `Clock` (Entscheidung 20); Ausnahmen sind die beiden Uhren selbst */
const clockRules = {
  "no-restricted-globals": ["error", ...clockGlobals],
  "no-restricted-properties": [
    "error",
    { object: "Date", property: "now", message: "Zeit über clock.now()" },
    { object: "globalThis", property: "setTimeout", message: "Timer über die Core-Uhr" },
    { object: "globalThis", property: "setInterval", message: "Timer über die Core-Uhr" },
  ],
  "no-restricted-syntax": [
    "error",
    noSystemTime,
    // Methoden von `Date` in der Zeitzone des Prozesses (→ ADR-017)
    {
      selector:
        "CallExpression[callee.property.name=/^(get|set)(Hours|Minutes|Seconds|Date|Day|Month|FullYear)$/]",
      message: "Tage und Uhrzeiten mit den Funktionen aus time.ts in der Zeitzone des Hauses",
    },
  ],
};

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "packages/cli/runtime/**",
      // Vorlagen mit Platzhaltern; geprüft werden die erzeugten Projekte (E2E create-addon)
      "packages/create-addon/templates/**",
      "**/node_modules/**",
      "docs/**",
      "api/**",
      "dev/**",
      "e2e/.data/**",
      "test-results/**",
      "playwright-report/**",
      "coverage/**",
      "scripts/**/*.d.mts",
      "e2e/**/*.d.mts",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: {
          allowDefaultProject: [
            "vitest.config.ts",
            "vitest.package.config.ts",
            "packages/shell/vite.config.ts",
          ],
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      "no-console": "error",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
      // Fastify-Handler sind async, auch wenn sie nichts erwarten (Rückgabewert = Antwort)
      "@typescript-eslint/require-await": "off",
    },
  },
  {
    // Tests lesen JSON-Antworten ohne Typ (`response.json()` ist any)
    files: ["**/test/**/*.ts", "e2e/**/*.ts"],
    rules: {
      "@typescript-eslint/no-unsafe-assignment": "off",
      "@typescript-eslint/no-unsafe-member-access": "off",
      "@typescript-eslint/no-unsafe-call": "off",
      "@typescript-eslint/no-unsafe-return": "off",
      "@typescript-eslint/no-unsafe-argument": "off",
    },
  },
  {
    // Build- und Hilfsskripte sind reines JavaScript ohne Typprüfung
    files: ["**/*.js", "**/*.mjs"],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    // Funktionen höchstens 20 Zeilen (CLAUDE.md § Konventionen); Tests und Test-Infrastruktur ausgenommen
    files: [
      "packages/*/src/**/*.ts",
      "packages/*/{build,scripts}/**/*.mjs",
      "packages/*/build.mjs",
      "addons/*/src/**/*.ts",
      "scripts/**/*.mjs",
    ],
    ignores: ["scripts/test/**"],
    rules: {
      "max-lines-per-function": ["error", { max: 20, skipBlankLines: true, skipComments: true }],
    },
  },
  {
    // Lit bindet Event-Listener in Templates (`@click=${this.onClick}`) an das Element
    files: ["packages/shell/src/**/*.ts", "packages/ui/src/**/*.ts", "addons/*/src/views/**/*.ts"],
    rules: { "@typescript-eslint/unbound-method": "off" },
  },
  {
    files: ["packages/core/src/**/*.ts", "packages/sdk/src/**/*.ts", "addons/*/src/**/*.ts"],
    // Echte Uhren: Core-Uhr und die Uhr im Addon (folgt der Core-Uhr per RPC)
    ignores: ["packages/core/src/clock.ts", "packages/sdk/src/worker/clock.ts"],
    rules: clockRules,
  },
  {
    // Das Szenario des Simulators rechnet in der Zeitzone des Prozesses
    files: ["addons/simulator/src/**/*.ts"],
    rules: { "no-restricted-syntax": ["error", noSystemTime] },
  },
  {
    // internal ohne Node und DOM: Core, Shell, CLI und Katalog-Skripte nutzen denselben Code
    files: ["packages/sdk/src/internal/**/*.ts"],
    // node/ ist der Node-Teil (Kryptografie, Release), nur über `@voltgate/sdk/internal/node`
    ignores: ["packages/sdk/src/internal/node/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [{ group: ["node:*"], message: "internal läuft auch im Browser" }] },
      ],
      "no-restricted-globals": [
        "error",
        ...clockGlobals,
        "window",
        "document",
        "Buffer",
        "process",
      ],
    },
  },
  {
    // Veröffentlichte Migrationen hängen nicht am laufenden Code (→ ADR-019)
    files: [
      "packages/core/src/house/migrate-site.ts",
      "packages/core/src/control/storage-migration.ts",
    ],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["**/*-repo.js", "**/*-store.js", "**/*-service.js", "**/forget.js"],
              message: "Migrationen nutzen eigenes SQL, keine Repositories und Dienste (→ ADR-019)",
              allowTypeImports: true,
            },
            {
              group: ["@voltgate/sdk/schema"],
              message: "Migrationen nutzen feste Werte, keine Schemas des Codes (→ ADR-019)",
              allowTypeImports: true,
            },
          ],
        },
      ],
    },
  },
);
