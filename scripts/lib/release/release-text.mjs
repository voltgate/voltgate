// Texte für `npm run release`: GitHub-Release des Core, Commit-Nachrichten, Schlüssel-Id
import { REPOSITORY_URL } from "@voltgate/sdk/internal";

/** Schlüssel-Id eines minisign-Public-Keys wie `minisign` sie zeigt (Bytes 2–9, little-endian, hex) */
export function keyId(publicKey) {
  const line = publicKey.split("\n").find((l) => l.trim() && !l.startsWith("untrusted comment:"));
  const raw = Buffer.from(line ?? "", "base64");
  if (raw.length !== 42) throw new Error("Kein minisign-Public-Key");
  return Buffer.from(raw.subarray(2, 10)).reverse().toString("hex").toUpperCase();
}

/** Text des Core-Releases: Hinweise aus RELEASES.md und die Installation des Pakets */
export function coreReleaseBody(notes, version, publicKey) {
  const deb = `voltgate_${version}_arm64.deb`;
  return [
    notes,
    "",
    "## Installation",
    "",
    "```sh",
    `curl -LO ${REPOSITORY_URL}/releases/download/${version}/${deb}`,
    `sudo apt install ./${deb}`,
    "```",
    "",
    "Raspberry Pi OS Trixie (64 Bit); `amd64` für andere Debian-Systeme. `release.json` ist mit dem " +
      `offiziellen Release-Schlüssel signiert (\`${keyId(publicKey)}\`).`,
  ].join("\n");
}

/** Commit-Nachricht: Titel, Leerzeile, Text (`Signed-off-by` setzt `git commit -s`) */
export const commitMessage = (title, body) => (body ? `${title}\n\n${body}\n` : `${title}\n`);
