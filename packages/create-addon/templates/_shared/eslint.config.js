// ESLint nach den Konventionen von voltgate: typgeprüft, kein console.*, Funktionen ≤ 20 Zeilen,
// Zeit und Timer im Addon nur über ctx.clock (die Core-Uhr läuft im Simulator auch im Zeitraffer)
import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

const clockRules = {
  "no-restricted-globals": [
    "error",
    { name: "setTimeout", message: "Timer über ctx.clock" },
    { name: "setInterval", message: "Timer über ctx.clock" },
  ],
  "no-restricted-properties": [
    "error",
    { object: "Date", property: "now", message: "Zeit über ctx.clock.now()" },
  ],
  "no-restricted-syntax": [
    "error",
    {
      selector: "NewExpression[callee.name='Date'][arguments.length=0]",
      message: "Zeit über ctx.clock.now()",
    },
    // Methoden von `Date` in der Zeitzone des Prozesses, nicht in der des Hauses
    {
      selector:
        "CallExpression[callee.property.name=/^(get|set)(Hours|Minutes|Seconds|Date|Day|Month|FullYear)$/]",
      message:
        "Tage und Uhrzeiten mit dayOf, atLocalTime oder timeOfDay in der Zeitzone des Hauses",
    },
  ],
};

export default tseslint.config(
  { ignores: ["dist/**", "release/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      globals: { ...globals.node },
      parserOptions: {
        projectService: { allowDefaultProject: ["eslint.config.js"] },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: { "no-console": "error" },
  },
  {
    files: ["src/**/*.ts"],
    rules: {
      ...clockRules,
      "max-lines-per-function": ["error", { max: 20, skipBlankLines: true, skipComments: true }],
    },
  },
  {
    // Lit bindet Event-Listener in Templates an das Element
    files: ["src/views/**/*.ts"],
    rules: { "@typescript-eslint/unbound-method": "off" },
  },
  {
    files: ["eslint.config.js"],
    extends: [tseslint.configs.disableTypeChecked],
  },
);
