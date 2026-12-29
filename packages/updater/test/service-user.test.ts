// Unterprozess als Eigentümer von `dataDir`: hier mit der eigenen uid, denn wechseln darf nur root
import { chownSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { serviceUserRunner } from "../src/service-user.js";

const uid = process.getuid?.() ?? 0;
const gid = process.getgid?.() ?? 0;

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "voltgate-service-user-"));
  // Unter macOS erbt der Ordner die Gruppe seines Elternordners
  chownSync(dir, uid, gid);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** Skript anstelle von updater.mjs */
function script(source: string): string {
  const path = join(dir, "script.mjs");
  writeFileSync(path, source);
  return path;
}

describe("serviceUserRunner", () => {
  it("lehnt einen Ordner von root ab, ohne etwas zu starten", async () => {
    const run = serviceUserRunner("/", join(dir, "missing.mjs"));
    await expect(run("prune", "1.2.0")).rejects.toThrow(
      "/ is owned by root, expected the service user",
    );
  });

  // Als root gehört auch der Temp-Ordner root und würde abgelehnt
  describe.skipIf(uid === 0)("mit Unterprozess", () => {
    it("übergibt Befehl, Ordner und Version und nur PATH als Umgebung", async () => {
      const path = script(`
        import { writeFileSync } from "node:fs";
        const { argv, env } = process;
        const ids = [process.getuid(), process.getgid()];
        writeFileSync(argv[4] + "/out.json", JSON.stringify({ args: argv.slice(2), env, ids }));
      `);
      await serviceUserRunner(dir, path)("snapshot", "1.2.0");
      const out = JSON.parse(readFileSync(join(dir, "out.json"), "utf8")) as {
        args: string[];
        env: Record<string, string>;
        ids: number[];
      };
      expect(out.args).toEqual(["snapshot", "--data-dir", dir, "--version", "1.2.0"]);
      expect(out.ids).toEqual([uid, gid]);
      // macOS setzt diese Variable selbst in jedem Prozess
      delete out.env.__CF_USER_TEXT_ENCODING;
      expect(out.env).toEqual({ PATH: process.env.PATH });
    });

    it("nennt Befehl, uid und Fehlerausgabe", async () => {
      const path = script(`process.stderr.write("disk full\\n"); process.exit(3);`);
      await expect(serviceUserRunner(dir, path)("restore", "1.2.0")).rejects.toThrow(
        `restore as uid ${uid} failed: disk full`,
      );
    });

    it("nennt ohne Fehlerausgabe den Grund des Abbruchs", async () => {
      await expect(
        serviceUserRunner(dir, script("process.exit(3);"))("prune", "1.2.0"),
      ).rejects.toThrow(/^prune as uid \d+ failed: Command failed/);
    });
  });
});
