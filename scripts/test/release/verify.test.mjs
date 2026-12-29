import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DOWNLOAD,
  assertDigests,
  verifyLatest,
  verifyReleaseContent,
  verifyReleaseSignature,
  verifyZip,
} from "../../lib/release/verify.mjs";
import { CATALOG_PUB, fakeFetch, RELEASE_PUB, testDeps, writeRelease } from "./helpers.mjs";

const LATEST = "https://github.com/voltgate/voltgate/releases/latest/download";
const DEB = "voltgate_0.11.0_arm64.deb";
let dir;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "voltgate-release-verify-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("verifyReleaseContent und verifyReleaseSignature", () => {
  it("prüfen Version, Hinweise und Pakete bzw. die Signatur", () => {
    writeRelease(dir, "0.11.0", "- Neu", null);
    expect(() => verifyReleaseContent(dir, "0.11.0")).not.toThrow();
    expect(() => verifyReleaseSignature(dir, RELEASE_PUB)).toThrow();
    writeRelease(dir, "0.11.0", "- Neu");
    expect(() => verifyReleaseSignature(dir, RELEASE_PUB)).not.toThrow();
  });

  it("lehnen fremden Schlüssel, falsche Version und leere Hinweise ab", () => {
    writeRelease(dir, "0.11.0", "- Neu");
    expect(() => verifyReleaseSignature(dir, CATALOG_PUB)).toThrow();
    expect(() => verifyReleaseContent(dir, "0.11.1")).toThrow("nennt 0.11.0");
    writeRelease(dir, "0.11.0", "");
    expect(() => verifyReleaseContent(dir, "0.11.0")).toThrow("keine Release-Hinweise");
  });

  it("erkennt ein verändertes Paket", () => {
    writeRelease(dir, "0.11.0", "- Neu");
    writeFileSync(join(dir, DEB), "anders");
    expect(() => verifyReleaseContent(dir, "0.11.0")).toThrow("checksum of");
  });
});

describe("assertDigests", () => {
  it("vergleicht die SHA-256 von GitHub; abweichend, fehlend und ohne digest sind Fehler", () => {
    writeRelease(dir, "0.11.0", "- Neu");
    const sha = createHash("sha256")
      .update(readFileSync(join(dir, DEB)))
      .digest("hex");
    const check = (assets) => () => assertDigests(assets, dir, [DEB]);
    expect(check([{ name: DEB, digest: `sha256:${sha}` }])).not.toThrow();
    expect(check([{ name: DEB, digest: `sha256:${"0".repeat(64)}` }])).toThrow(
      "weicht von der Datei",
    );
    expect(check([{ name: DEB }])).toThrow("nennt keinen SHA-256");
    expect(check([])).toThrow(`${DEB} fehlt auf GitHub`);
  });
});

describe("verifyLatest", () => {
  /** `latest/download` liefert erst nach `delay` Anfragen das neue release.json */
  function setup(delay) {
    writeRelease(dir, "0.11.0", "- Neu");
    let requests = 0;
    const local = (name) => () => readFileSync(join(dir, name));
    const { fetch } = fakeFetch({
      [`${LATEST}/release.json`]: () => (++requests > delay ? local("release.json")() : "alt"),
      [`${LATEST}/release.json.minisig`]: local("release.json.minisig"),
    });
    return testDeps(null, { fetch });
  }

  it("wartet, wenn GitHub latest verzögert umstellt", async () => {
    const deps = setup(2);
    const start = deps.now();
    await verifyLatest(deps, dir);
    expect(deps.now() - start).toBe(4_000);
  });

  it("gibt nach 5 Versuchen auf", async () => {
    await expect(verifyLatest(setup(5), dir)).rejects.toThrow(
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
