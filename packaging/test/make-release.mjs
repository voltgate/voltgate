// Test-Release: release.json zum .deb in <dir> plus Signatur mit dem Test-Schlüssel
// Aufruf: node make-release.mjs <dir> <version> <arch>
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { signMinisign } from "../../scripts/lib/minisign-sign.mjs";

const [dir, version, arch] = process.argv.slice(2);
const name = `voltgate_${version.replace("-", "~")}_${arch}.deb`;
const deb = readFileSync(join(dir, name));
const manifest = {
  version,
  api: "test",
  publishedAt: "2026-12-14T10:00:00Z",
  notes: `- Testversion ${version}`,
  assets: [
    { name, arch, sha256: createHash("sha256").update(deb).digest("hex"), size: deb.length },
  ],
};
const json = JSON.stringify(manifest, null, 2) + "\n";
const key = readFileSync(join(import.meta.dirname, "fixtures/test-release.key"), "utf8");
writeFileSync(join(dir, "release.json"), json);
writeFileSync(
  join(dir, "release.json.minisig"),
  signMinisign(Buffer.from(json), key, `voltgate ${version}`),
);
