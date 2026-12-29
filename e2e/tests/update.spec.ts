// Einstellungen → System → Update gegen ein signiertes Test-Release von serve-release.mjs
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createReleaseServer } from "../../scripts/serve-release.mjs";
import { signMinisign } from "../../scripts/lib/minisign-sign.mjs";
import { expect, test } from "../helpers/fixtures.js";
import { login } from "../helpers/session.js";
import { startCore } from "../helpers/start-core.js";

const FIXTURES = resolve(import.meta.dirname, "../../packaging/test/fixtures");
/** Version dieses Builds; steht nur in package.json, damit ein Release keine Tests ändert */
const VERSION = (
  JSON.parse(readFileSync(resolve(import.meta.dirname, "../../package.json"), "utf8")) as {
    version: string;
  }
).version;

/** Ordner mit <version>/release.json(.minisig), signiert mit dem Test-Schlüssel */
function releaseDir(version = "9.9.0"): string {
  const dir = mkdtempSync(join(tmpdir(), "voltgate-e2e-releases-"));
  mkdirSync(join(dir, version));
  const manifest = JSON.stringify({
    version,
    api: "1.0.0-beta.9",
    publishedAt: "2026-12-14T10:00:00Z",
    notes: "- Neu: Updates aus der Oberfläche",
    assets: [
      { name: `voltgate_${version}_arm64.deb`, arch: "arm64", sha256: "a".repeat(64), size: 1 },
    ],
  });
  const key = readFileSync(join(FIXTURES, "test-release.key"), "utf8");
  writeFileSync(join(dir, version, "release.json"), manifest);
  writeFileSync(
    join(dir, version, "release.json.minisig"),
    signMinisign(Buffer.from(manifest), key, "e2e"),
  );
  return dir;
}

/** Release-Quelle mit `version` als neuester Version und ein Core, der sie nutzt */
async function startWithRelease(version?: string) {
  const dir = releaseDir(version);
  const server = createReleaseServer(dir, () => undefined).listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const { port } = server.address() as AddressInfo;
  const releaseKey = readFileSync(join(FIXTURES, "test-release.pub"), "utf8").split("\n")[1];
  const core = await startCore({
    config: { releaseUrl: `http://127.0.0.1:${port}/latest`, releaseKey },
  });
  const cleanup = async () => {
    await core.stop();
    server.close();
    rmSync(dir, { recursive: true, force: true });
  };
  return { core, cleanup };
}

test("zeigt die verfügbare Version mit Release-Hinweisen", async ({ page }) => {
  const { core, cleanup } = await startWithRelease();
  try {
    await login(page, core, "/settings");
    const section = page.getByTestId("system-update");
    await expect(section.getByTestId("update-current")).toHaveText(VERSION);
    await expect(section.getByTestId("update-latest")).toHaveText("9.9.0");
    await section.getByRole("button", { name: "Release-Hinweise" }).click();
    const notes = page.getByRole("dialog", { name: "Release-Hinweise 9.9.0" });
    await expect(notes.getByTestId("release-notes")).toHaveText(
      "- Neu: Updates aus der Oberfläche",
    );
    await notes.getByRole("button", { name: "Schließen" }).click();
    // Außerhalb von /opt/voltgate gibt es keinen Root-Updater
    await expect(section.getByText("nur im Debian-Paket")).toBeVisible();
    await expect(section.getByTestId("update-install")).toHaveCount(0);
  } finally {
    await cleanup();
  }
});

test("„Nach Updates suchen“ meldet ohne neue Version „aktuell“ in der Karte", async ({ page }) => {
  const { core, cleanup } = await startWithRelease(VERSION);
  try {
    await login(page, core, "/settings");
    const section = page.getByTestId("system-update");
    await expect(section.getByTestId("update-latest")).toHaveText("aktuell");
    await expect(section.getByTestId("update-up-to-date")).toHaveCount(0);
    const check = section.getByRole("button", { name: "Nach Updates suchen" });
    await check.click();
    await expect(section.getByTestId("update-up-to-date")).toHaveText(
      "voltgate ist auf dem neuesten Stand.",
    );
    await expect(page.getByTestId("toast")).toHaveCount(0);
    await expect(check).toBeEnabled();
    // Nach dem erneuten Öffnen der Seite ist die Rückmeldung weg
    await page.reload();
    await expect(section.getByTestId("update-latest")).toHaveText("aktuell");
    await expect(section.getByTestId("update-up-to-date")).toHaveCount(0);
  } finally {
    await cleanup();
  }
});

/** Lokaler Port, auf dem nichts lauscht: vom System vergeben und wieder freigegeben */
async function closedPort(): Promise<number> {
  const server = createServer().listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const { port } = server.address() as AddressInfo;
  await new Promise((r) => server.close(r));
  return port;
}

test("nicht erreichbare Quelle: übersetzter Text, lange Adresse unter „Technische Details“", async ({
  page,
}) => {
  // Ohne Bindestriche: Dort bräche der Browser auch von selbst um
  const path = "langerordner".repeat(16);
  const core = await startCore({
    config: { releaseUrl: `http://127.0.0.1:${await closedPort()}/${path}/latest` },
  });
  try {
    await login(page, core, "/settings");
    const section = page.getByTestId("system-update");
    await expect(section.getByTestId("update-check-error")).toHaveText(
      "Prüfung fehlgeschlagen: Der Download ist fehlgeschlagen.",
    );
    const details = section.getByTestId("error-details");
    const technical = details.getByText(path);
    await expect(technical).toBeHidden();
    await details.getByText("Technische Details").click();
    await expect(technical).toBeVisible();
    await expect(technical).toContainText("download-failed");
    for (const part of [section, technical]) {
      const overflow = await part.evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    }
  } finally {
    await core.stop();
  }
});
