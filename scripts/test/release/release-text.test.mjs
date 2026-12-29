import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { OFFICIAL_RELEASE_KEY, releaseNotes } from "@voltgate/sdk/internal";
import { describe, expect, it } from "vitest";
import { commitMessage, coreReleaseBody, keyId } from "../../lib/release/release-text.mjs";
import { RELEASE_PUB } from "./helpers.mjs";

const RELEASES = readFileSync(resolve(import.meta.dirname, "../../../RELEASES.md"), "utf8");

/** Block „Installation“ des GitHub-Release 0.10.2, wie er von Hand angelegt wurde */
const INSTALLATION_0_10_2 = `## Installation

\`\`\`sh
curl -LO https://github.com/voltgate/voltgate/releases/download/0.10.2/voltgate_0.10.2_arm64.deb
sudo apt install ./voltgate_0.10.2_arm64.deb
\`\`\`

Raspberry Pi OS Trixie (64 Bit); \`amd64\` für andere Debian-Systeme. \`release.json\` ist mit dem offiziellen Release-Schlüssel signiert (\`6F0AC725A08AF93B\`).`;

describe("keyId", () => {
  it("liefert die Id wie minisign, auch aus einer Datei mit Kommentarzeile", () => {
    expect(keyId(OFFICIAL_RELEASE_KEY)).toBe("6F0AC725A08AF93B");
    expect(keyId(RELEASE_PUB)).toMatch(/^[0-9A-F]{16}$/);
  });

  it("lehnt anderes als einen Public Key ab", () => {
    expect(() => keyId("abc")).toThrow("Kein minisign-Public-Key");
  });
});

describe("coreReleaseBody", () => {
  it("gleicht dem Text des Release 0.10.2", () => {
    const notes = releaseNotes(RELEASES, "0.10.2");
    expect(coreReleaseBody(notes, "0.10.2", OFFICIAL_RELEASE_KEY)).toBe(
      `${notes}\n\n${INSTALLATION_0_10_2}`,
    );
  });
});

describe("commitMessage", () => {
  it("trennt Titel und Text durch eine Leerzeile", () => {
    expect(commitMessage("0.11.0", "- Neu")).toBe("0.11.0\n\n- Neu\n");
    expect(commitMessage("build: SDK, CLI und UI 0.11.0")).toBe("build: SDK, CLI und UI 0.11.0\n");
  });
});
