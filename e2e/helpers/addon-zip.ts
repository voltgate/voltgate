// Packt einen gebauten Addon-Ordner (z. B. addons/hello-worker/dist) als ZIP für den Upload und
// installiert hello-worker über die API
import type { Page } from "@playwright/test";
import { voltgateApi } from "@voltgate/sdk/testing/playwright";
import { builtAddonZip } from "./fake-catalog.mjs";
import { expect } from "./fixtures.js";
import type { StartedCore } from "./start-core.js";

export function addonZip(addon: string): { name: string; mimeType: string; buffer: Buffer } {
  const buffer = Buffer.from(builtAddonZip(addon));
  return { name: `${addon}.zip`, mimeType: "application/zip", buffer };
}

/** hello-worker hochladen und aktivieren (Upload-Berechtigung bestätigt) */
export async function installHello(page: Page, core: StartedCore): Promise<void> {
  const zip = addonZip("hello-worker");
  const upload = await page.request.post(`${core.url}/api/v1/addons`, {
    data: zip.buffer,
    headers: { origin: core.url, "content-type": zip.mimeType },
  });
  expect(upload.status(), await upload.text()).toBe(201);
  const api = voltgateApi(page, core.url);
  await api.put("/api/v1/addons/hello-worker/enabled", { enabled: true, confirm: true });
  // Hochgeladen über die API: die Seite lädt die Texte des Addons erst neu
  await page.reload();
}
