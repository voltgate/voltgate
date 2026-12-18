import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PLATFORM_API_VERSION } from "@voltgate/sdk/internal";
import { afterEach, describe, expect, it } from "vitest";
import {
  setupAdmin,
  startTestCore,
  zipAddon,
  type TestCore,
  type TestCoreOptions,
} from "../helpers.js";

const cores: TestCore[] = [];

afterEach(async () => {
  for (const c of cores.splice(0)) await c.stop();
});

/** Früher mitgeliefertes View-Addon (`view-site` bis 0.6, `view-consumers` bis 0.6) ohne Worker */
function retiredView(id: string): string {
  const root = join(mkdtempSync(join(tmpdir(), "voltgate-retired-")), id);
  mkdirSync(join(root, "i18n"), { recursive: true });
  const manifest = {
    ...{ id, version: "1.0.0", license: "Apache-2.0" },
    ...{ name: `${id}.name`, description: `${id}.description` },
    ...{ engines: { voltgate: `>=${PLATFORM_API_VERSION}` }, categories: ["view"] },
  };
  writeFileSync(join(root, "voltgate-addon.json"), JSON.stringify(manifest));
  const texts = JSON.stringify({ [`${id}.name`]: "Alt", [`${id}.description`]: "Alt" });
  for (const lang of ["de", "en"]) writeFileSync(join(root, `i18n/${lang}.json`), texts);
  return root;
}

async function start(
  file: Parameters<typeof startTestCore>[0] = {},
  options: TestCoreOptions = {},
) {
  const core = await startTestCore(file, {}, options);
  cores.push(core);
  return core;
}

describe.each(["view-site", "view-consumers"])("Ausgemustertes Addon %s", (id) => {
  it("entfernt es aus der Quelle bundled", async () => {
    const dir = join(retiredView(id), "..");
    writeFileSync(join(dir, "bundled.json"), JSON.stringify({ enabled: [id] }));
    const core = await start({ bundledAddonsDir: dir });
    expect(core.ctx.addons.list().map((addon) => addon.id)).not.toContain(id);
    expect(core.logs.join("\n")).toMatch(new RegExp(`retired addon removed.*addon=${id}`));
  });

  it("deaktiviert ein hochgeladenes beim nächsten Start und behält es", async () => {
    // Datenbank als Datei, damit sie den Neustart überdauert
    const dataDir = mkdtempSync(join(tmpdir(), "voltgate-retired-data-"));
    const first = await start({}, { dataDir });
    const cookie = await setupAdmin(first);
    const headers = {
      ...{ cookie: `voltgate_session=${cookie}`, "content-type": "application/zip" },
      ...{ origin: "http://localhost:80", host: "localhost:80" },
    };
    const uploaded = await first.app.inject({
      ...{ method: "POST", url: "/api/v1/addons", headers },
      payload: Buffer.from(zipAddon(retiredView(id))),
    });
    expect(uploaded.statusCode, uploaded.body).toBe(201);
    await first.ctx.addons.setEnabled(id, true);
    expect(first.ctx.addons.info(id).enabled).toBe(true);
    await first.stop();
    cores.splice(cores.indexOf(first), 1);

    const second = await start({}, { dataDir });
    expect(second.ctx.addons.info(id)).toMatchObject({ enabled: false, source: "upload" });
    expect(second.logs.join("\n")).toMatch(
      new RegExp(`level=warn.*retired addon disabled.*addon=${id}`),
    );
  });
});
