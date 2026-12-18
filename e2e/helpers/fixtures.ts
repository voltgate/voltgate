// Playwright-Fixture: jeder Test bekommt einen frischen Core
import { test as base } from "@playwright/test";
import { startCore, type StartedCore } from "./start-core.js";

export const test = base.extend<{ core: StartedCore; coreArgs: string[]; coreGeo: boolean }>({
  /** Zusätzliche CLI-Argumente des Cores, z. B. `test.use({ coreArgs: ["--time-scale", "10"] })` */
  coreArgs: [[], { option: true }],
  /** Adresssuche und Karte über den Fake-Geocoder: `test.use({ coreGeo: true })` */
  coreGeo: [false, { option: true }],
  core: async ({ coreArgs, coreGeo }, use) => {
    const core = await startCore({ args: coreArgs, geo: coreGeo });
    await use(core);
    await core.stop();
  },
});

export { expect } from "@playwright/test";

export const ADMIN_PASSWORD = "geheim-e2e-123";
