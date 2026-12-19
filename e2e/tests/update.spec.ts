// Einstellungen → System → Update gegen ein signiertes Test-Release von serve-release.mjs
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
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

/** Ordner mit 9.9.0/release.json(.minisig), signiert mit dem Test-Schlüssel */
function releaseDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "voltgate-e2e-releases-"));
  mkdirSync(join(dir, "9.9.0"));
  const manifest = JSON.stringify({
    version: "9.9.0",
    api: "1.0.0-beta.9",
    publishedAt: "2026-12-14T10:00:00Z",
    notes: "- Neu: Updates aus der Oberfläche",
    assets: [{ name: "voltgate_9.9.0_arm64.deb", arch: "arm64", sha256: "a".repeat(64), size: 1 }],
  });
  const key = readFileSync(join(FIXTURES, "test-release.key"), "utf8");
  writeFileSync(join(dir, "9.9.0/release.json"), manifest);
  writeFileSync(
    join(dir, "9.9.0/release.json.minisig"),
    signMinisign(Buffer.from(manifest), key, "e2e"),
  );
  return dir;
}

test("zeigt die verfügbare Version mit Release-Hinweisen", async ({ page }) => {
  const dir = releaseDir();
  const server = createReleaseServer(dir, () => undefined).listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const { port } = server.address() as AddressInfo;
  const releaseKey = readFileSync(join(FIXTURES, "test-release.pub"), "utf8").split("\n")[1];
  const core = await startCore({
    config: { releaseUrl: `http://127.0.0.1:${port}/latest`, releaseKey },
  });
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
    await core.stop();
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
