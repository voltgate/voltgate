import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DOWNLOAD,
  verifyLocalRelease,
  verifyPublishedRelease,
  verifyZip,
} from "../../lib/ship/verify.mjs";
import { CATALOG_PUB, fakeFetch, RELEASE_PUB, testDeps, writeRelease } from "./helpers.mjs";

const BASE = "https://github.com/voltgate/voltgate/releases";
let dir;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "voltgate-ship-release-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("verifyLocalRelease", () => {
  it("prüft Signatur, Version, Hinweise und Pakete", () => {
    writeRelease(dir, "0.11.0", "- Neu");
    expect(verifyLocalRelease(dir, "0.11.0", RELEASE_PUB).assets).toHaveLength(2);
  });

  it("lehnt fremden Schlüssel, falsche Version und leere Hinweise ab", () => {
    writeRelease(dir, "0.11.0", "- Neu");
    expect(() => verifyLocalRelease(dir, "0.11.0", CATALOG_PUB)).toThrow();
    expect(() => verifyLocalRelease(dir, "0.11.1", RELEASE_PUB)).toThrow("nennt 0.11.0");
    writeRelease(dir, "0.11.0", "");
    expect(() => verifyLocalRelease(dir, "0.11.0", RELEASE_PUB)).toThrow("keine Release-Hinweise");
  });

  it("erkennt ein verändertes Paket", () => {
    writeRelease(dir, "0.11.0", "- Neu");
    writeFileSync(join(dir, "voltgate_0.11.0_arm64.deb"), "anders");
    expect(() => verifyLocalRelease(dir, "0.11.0", RELEASE_PUB)).toThrow("checksum of");
  });
});

describe("verifyPublishedRelease", () => {
  const table = () => {
    const files = ["release.json", "release.json.minisig", "voltgate_0.11.0_arm64.deb"];
    const entries = [...files, "voltgate_0.11.0_amd64.deb"].map((name) => [
      `${BASE}/download/0.11.0/${name}`,
      () => readFileSync(join(dir, name)),
    ]);
    const latest = files
      .slice(0, 2)
      .map((n) => [`${BASE}/latest/download/${n}`, () => readFileSync(join(dir, n))]);
    return Object.fromEntries([...entries, ...latest]);
  };

  it("vergleicht download/<version> und latest/download Byte für Byte", async () => {
    writeRelease(dir, "0.11.0", "- Neu");
    const { fetch, urls } = fakeFetch(table());
    await verifyPublishedRelease(testDeps(null, { fetch }), "0.11.0", dir);
    expect(urls).toHaveLength(6);
  });

  it("meldet eine abweichende Datei unter latest/download", async () => {
    writeRelease(dir, "0.11.0", "- Neu");
    const { fetch } = fakeFetch({ ...table(), [`${BASE}/latest/download/release.json`]: "alt" });
    await expect(verifyPublishedRelease(testDeps(null, { fetch }), "0.11.0", dir)).rejects.toThrow(
      "latest/download/release.json weicht",
    );
  });
});

describe("verifyZip", () => {
  it("lädt auch Dateien über 1 MB (Grenze von fetchBytes ohne Angabe) und prüft den sha256", async () => {
    expect(DOWNLOAD.maxBytes).toBeGreaterThanOrEqual(50 * 1024 * 1024);
    const zip = Buffer.alloc(2 * 1024 * 1024, 7);
    const sha = createHash("sha256").update(zip).digest("hex");
    const { fetch } = fakeFetch({ "https://x/a.zip": zip });
    await verifyZip(testDeps(null, { fetch }), "https://x/a.zip", sha);
    await expect(
      verifyZip(testDeps(null, { fetch }), "https://x/a.zip", "0".repeat(64)),
    ).rejects.toThrow("checksum of");
  });
});
