// Schritte der Checkliste von `npm run release -- core`, mit Startwerten für die Schätzung (gemessen am
// 29.12.2026), bis `dist/release/durations.json` eigene Dauern kennt
import { basename } from "node:path";
import { PACKAGE_NAME } from "@voltgate/sdk/internal";
import { PACKAGE_PATHS } from "./core-checks.mjs";

/** Schritte, die `--continue` nie wiederholt: Es setzt am Release-Commit an */
function checkSteps(ctx) {
  const skip = ctx.continue && "--continue";
  const noE2e = ctx.skipE2e && "--skip-e2e";
  return [
    { id: "build", label: "Build", estimateMs: 7_000, skip },
    { id: "lint", label: "Lint", estimateMs: 21_000, skip },
    { id: "unit-tests", label: "Unit-Tests", estimateMs: 73_000, unit: "Dateien", skip },
    { id: "e2e", label: "E2E", estimateMs: 174_000, unit: "Tests", skip: skip || noE2e },
    { id: "version", label: "Version, Commit, Tag", estimateMs: 5_000, skip },
  ];
}

function packageSteps(ctx) {
  const unchanged = `${PACKAGE_PATHS.join(", ")} unverändert seit ${ctx.previous}`;
  const noTests = !ctx.packageTests && !ctx.packageChanged && unchanged;
  const noVendor = !ctx.vendor && "--no-vendor";
  const [addons, catalog] = [ctx.addonsDir, ctx.catalogDir].map((dir) => basename(dir));
  return [
    { id: "package", label: "Pakete arm64, amd64", estimateMs: 40_000 },
    { id: "package-tests", label: "test:package", estimateMs: 334_000, skip: noTests },
    { id: "vendor-addons", label: `Vendor ${addons}`, estimateMs: 32_000, skip: noVendor },
    { id: "vendor-catalog", label: `Vendor ${catalog}`, estimateMs: 9_000, skip: noVendor },
    { id: "draft", label: "Entwurf auf GitHub", estimateMs: 30_000 },
  ];
}

function publishSteps(ctx) {
  const repos = [ctx.addonsDir, ctx.catalogDir].map((dir) => basename(dir)).join(", ");
  const skip = !ctx.vendor && "--no-vendor";
  return [
    { id: "sign", label: "Signieren", estimateMs: 1_000 },
    { id: "push", label: `Push ${PACKAGE_NAME}, Tag ${ctx.version}`, estimateMs: 3_000 },
    { id: "release", label: "Release freischalten", estimateMs: 8_000 },
    { id: "vendor-push", label: `Push ${repos}`, estimateMs: 4_000, skip },
  ];
}

const inPhase = (phase, steps) => steps.map((step) => ({ ...step, phase }));

export function coreSteps(ctx) {
  const preconditions = { id: "preconditions", label: "Vorbedingungen", estimateMs: 3_000 };
  return [
    ...inPhase("prepare", [preconditions, ...checkSteps(ctx), ...packageSteps(ctx)]),
    ...inPhase("publish", publishSteps(ctx)),
  ];
}
