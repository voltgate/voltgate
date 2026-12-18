import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parse, stringify } from "yaml";
import { parseArgs } from "../src/cli.js";
import { describeReleases, releaseAddons, type ReleaseOptions } from "../src/index.js";

const here = fileURLToPath(new URL(".", import.meta.url));
const HELLO = resolve(here, "../../../addons/hello-worker");
const BASE_URL = "https://github.com/o/addons/releases/download";

/** Arbeitsordner im Repo (damit `@voltgate/sdk` über node_modules auflösbar bleibt) */
function workspace(): { addons: string; catalog: string; out: string; license: string } {
  const base = resolve(here, "../../../node_modules/.cache");
  mkdirSync(base, { recursive: true });
  const root = mkdtempSync(join(base, "voltgate-release-"));
  const addons = join(root, "addons");
  for (const id of ["hello-a", "hello-b", "fixture"]) copyHello(join(addons, id), id);
  mkdirSync(join(root, "catalog/addons"), { recursive: true });
  writeFileSync(join(root, "LICENSE"), "Apache License 2.0\n");
  const paths = { catalog: join(root, "catalog"), out: join(root, "out") };
  return { addons, ...paths, license: join(root, "LICENSE") };
}

/** hello-worker mit anderer Id: Schlüssel und Namensräume heißen `<id>.…` */
function copyHello(dir: string, id: string): void {
  for (const name of ["voltgate-addon.json", "src", "i18n"])
    cpSync(join(HELLO, name), join(dir, name), { recursive: true });
  for (const file of readdirSync(dir, { recursive: true, encoding: "utf8" })) {
    const path = join(dir, file);
    if (!statSync(path).isFile()) continue;
    writeFileSync(path, readFileSync(path, "utf8").replaceAll("hello-worker", id));
  }
}

function setVersion(dir: string, version: string, id?: string): void {
  const path = join(dir, "voltgate-addon.json");
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  writeFileSync(path, JSON.stringify({ ...manifest, id: id ?? manifest.id, version }));
}

function options(ws: ReturnType<typeof workspace>): ReleaseOptions {
  return {
    ...{ addonsDir: ws.addons, catalog: ws.catalog, out: ws.out, license: ws.license },
    ...{ baseUrl: BASE_URL, homepage: "https://github.com/o/addons/tree/main/addons/{id}" },
    ...{ tier: "official", exclude: ["fixture"] },
  };
}

function entry(ws: ReturnType<typeof workspace>, id: string) {
  return parse(readFileSync(join(ws.catalog, "addons", `${id}.yaml`), "utf8"));
}

describe("voltgate-addon release", () => {
  it("legt Einträge an und überspringt danach unveränderte Versionen", async () => {
    const ws = workspace();
    const first = await releaseAddons(options(ws));
    expect(first.map((r) => [r.id, r.tag, Boolean(r.zip)])).toEqual([
      ["hello-a", "hello-a-v1.0.0", true],
      ["hello-b", "hello-b-v1.0.0", true],
    ]);
    expect(entry(ws, "hello-a")).toMatchObject({
      ...{ id: "hello-a", tier: "official", license: "Apache-2.0" },
      homepage: "https://github.com/o/addons/tree/main/addons/hello-a",
      channels: {
        stable: { version: "1.0.0", url: `${BASE_URL}/hello-a-v1.0.0/hello-a-1.0.0.zip` },
      },
    });
    const second = await releaseAddons(options(ws));
    expect(second.every((r) => r.zip === undefined)).toBe(true);
    expect(describeReleases(second, ws.catalog)).toBe(
      "= hello-a 1.0.0 (stable)\n= hello-b 1.0.0 (stable)",
    );
  });

  it("legt Vorabversionen in beta ab und behält Homepage und andere Kanäle", async () => {
    const ws = workspace();
    const homepage = "https://example.com/own";
    const stable = { version: "0.9.0", url: "https://x/a.zip", sha256: "a".repeat(64) };
    const existing = { id: "hello-a", tier: "community", homepage, channels: { stable } };
    writeFileSync(join(ws.catalog, "addons/hello-a.yaml"), stringify(existing));
    setVersion(join(ws.addons, "hello-a"), "1.1.0-beta.1");
    const [result] = await releaseAddons({ ...options(ws), only: ["hello-a"] });
    expect(result).toMatchObject({ channel: "beta", tag: "hello-a-v1.1.0-beta.1" });
    expect(entry(ws, "hello-a")).toMatchObject({
      ...{ tier: "community", homepage, license: "Apache-2.0" },
      channels: { stable, beta: { version: "1.1.0-beta.1" } },
    });
    expect(describeReleases([result], ws.catalog)).toContain(
      `gh release create hello-a-v1.1.0-beta.1 ${result.zip} --latest=false`,
    );
  });

  it("added nur für neue Einträge, published und notes aus RELEASES.md, Warnung ohne Abschnitt", async () => {
    const ws = workspace();
    const notes = "## 1.0.0 (2026-12-10)\n\n- Erste Version\n";
    writeFileSync(join(ws.addons, "hello-a/RELEASES.md"), notes);
    const first = await releaseAddons(options(ws));
    expect(entry(ws, "hello-a")).toMatchObject({
      added: "2026-12-10",
      channels: { stable: { published: "2026-12-10", notes: "- Erste Version" } },
    });
    expect(Object.keys(entry(ws, "hello-a"))).toEqual([
      ...["id", "tier", "homepage", "license", "added", "channels"],
    ]);
    // Ohne RELEASES.md: added = heute, Warnung in der Ausgabe
    expect(entry(ws, "hello-b").added).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(describeReleases(first, ws.catalog)).toContain(
      "  warning: RELEASES.md has no section for 1.0.0",
    );
    // Neue Version: added bleibt
    setVersion(join(ws.addons, "hello-a"), "1.1.0");
    writeFileSync(
      join(ws.addons, "hello-a/RELEASES.md"),
      `## 1.1.0 (2026-12-18)\n\n- Neu\n\n${notes}`,
    );
    await releaseAddons({ ...options(ws), only: ["hello-a"] });
    expect(entry(ws, "hello-a")).toMatchObject({
      added: "2026-12-10",
      channels: { stable: { version: "1.1.0", published: "2026-12-18", notes: "- Neu" } },
    });
  });

  it("ein vorhandener Eintrag ohne added bekommt keins", async () => {
    const ws = workspace();
    const stable = { version: "0.9.0", url: "https://x/a.zip", sha256: "a".repeat(64) };
    const existing = { id: "hello-a", tier: "official", homepage: "h", channels: { stable } };
    writeFileSync(join(ws.catalog, "addons/hello-a.yaml"), stringify(existing));
    await releaseAddons({ ...options(ws), only: ["hello-a"] });
    expect(entry(ws, "hello-a").added).toBeUndefined();
  });

  it("lehnt unbekannte Addons in --only und einen fehlenden Katalog ab", async () => {
    const ws = workspace();
    await expect(releaseAddons({ ...options(ws), only: ["nope"] })).rejects.toThrow(
      "Unknown addons: nope",
    );
    await expect(releaseAddons({ ...options(ws), catalog: ws.out })).rejects.toThrow(
      /catalog repository/,
    );
  });

  it("liest die Optionen von release", () => {
    expect(() => parseArgs(["release", "--catalog", "c"])).toThrow(/--base-url/);
    const args = parseArgs([
      ...["release", "--catalog", "c", "--base-url", BASE_URL, "--homepage", "h/{id}"],
      ...["--tier", "official", "--only", "a, b", "--exclude", "x"],
    ]);
    expect(args).toMatchObject({ command: "release", dir: resolve("addons") });
    expect(args.release).toMatchObject({
      ...{ catalog: resolve("c"), out: resolve("dist/addons"), tier: "official" },
      ...{ only: ["a", "b"], exclude: ["x"] },
    });
    expect(() =>
      parseArgs(["release", "--catalog", "c", "--base-url", "u", "--homepage", "h", "--tier", "x"]),
    ).toThrow("Invalid tier x");
  });
});
