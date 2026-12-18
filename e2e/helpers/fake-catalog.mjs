// Katalog für Tests und lokalen Betrieb: Addon-ZIPs und ein mit einem Test-Schlüssel signierter
// Index, ausgeliefert über einen lokalen HTTP-Server; der Index lässt sich nachträglich ändern
// (neue Versionen) oder manipulieren. Der Auszug im Index entsteht wie im Katalog-Repo über
// `catalogExcerpt` aus Manifest und Dateien der ZIP. Vorbild: evcc-addons/e2e/fake-catalog.mjs.
//
// Als Skript: `node e2e/helpers/fake-catalog.mjs [--port 8091]` startet den Demo-Katalog samt der
// gebauten `hello-worker`-ZIP und nennt `catalogUrl` und `catalogKey` für die config.json des Cores.
import { catalogExcerpt } from "@voltgate/sdk/internal";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { signMinisign } from "../../scripts/lib/minisign-sign.mjs";

const ROOT = resolve(import.meta.dirname, "../..");
const FIXTURES = resolve(import.meta.dirname, "../fixtures");
export const TEST_CATALOG_KEY = readFileSync(resolve(FIXTURES, "test-catalog.key"), "utf8");
export const TEST_CATALOG_PUB = readFileSync(resolve(FIXTURES, "test-catalog.pub"), "utf8");
export const THIRD_PARTY_KEY = readFileSync(resolve(FIXTURES, "third-party.key"), "utf8");
export const THIRD_PARTY_PUB = readFileSync(resolve(FIXTURES, "third-party.pub"), "utf8");

const isLocale = (r) => (r.categories ?? []).every((c) => c === "locale") && r.categories?.length;

/** Gerätetyp im Manifest: Texte unter `<id>.type.<typ>` bzw. `<id>.typeHint.<typ>` */
function deviceDef(r, d) {
  return {
    ...{ type: d.type, name: `${r.id}.type.${d.type}` },
    ...(d.description ? { description: `${r.id}.typeHint.${d.type}` } : {}),
    ...(d.recommended !== undefined ? { recommended: d.recommended } : {}),
    provides: d.provides ?? ["switch@1"],
  };
}

/** voltgate-addon.json eines Test-Addons (ohne Laufzeit) */
export function manifestOf(r) {
  return {
    ...{ id: r.id, version: r.version, license: "MIT" },
    ...{ name: `${r.id}.name`, description: `${r.id}.description` },
    engines: { voltgate: r.engines ?? "^1.0.0-beta" },
    categories: r.categories ?? ["function"],
    ...(r.dependencies ? { dependencies: r.dependencies } : {}),
    ...(r.permissions ? { permissions: r.permissions } : {}),
    ...(r.locales ? { locales: r.locales } : {}),
    ...(r.devices ? { devices: r.devices.map((d) => deviceDef(r, d)) } : {}),
    ...(r.discovery ? { discovery: r.discovery } : {}),
  };
}

/** Eigene Texte je Sprache, mit Namen und Hinweisen der Gerätetypen (`title: null` = ohne Text) */
function textsOf(r) {
  const name = r.title ?? r.id;
  const devices = (r.devices ?? []).filter((d) => d.title !== null);
  const type = Object.fromEntries(devices.map((d) => [d.type, d.title ?? d.type]));
  const typeHint = Object.fromEntries(
    devices.filter((d) => d.description).map((d) => [d.type, d.description]),
  );
  const extra = devices.length > 0 ? { type, typeHint } : {};
  return {
    de: { name, description: r.description ?? `Test-Addon ${r.id}`, ...extra },
    en: { name, description: r.description ?? `Test addon ${r.id}`, ...extra },
  };
}

/** ZIP mit Manifest, eigenen Texten (außer bei Sprachpaketen) und `files` (JSON) */
export function addonZip(r) {
  const json = (value) => strToU8(JSON.stringify(value));
  const files = { "voltgate-addon.json": json(manifestOf(r)) };
  if (!isLocale(r)) {
    for (const [lang, texts] of Object.entries(textsOf(r)))
      files[`i18n/${lang}.json`] = json(texts);
  }
  for (const [path, value] of Object.entries(r.files ?? {})) files[path] = json(value);
  return zipSync(files);
}

/** ZIP eines gebauten Addons aus `addons/<id>/dist` (vorher `npm run build -w …`) */
export function builtAddonZip(id) {
  const dir = join(ROOT, "addons", id, "dist");
  if (!existsSync(dir)) {
    throw new Error(`${dir} fehlt: zuerst npm run build -w @voltgate/addon-${id}`);
  }
  const files = {};
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    files[relative(dir, path)] = readFileSync(path);
  }
  return zipSync(files);
}

/** ZIP und Manifest eines Release: fertige ZIP (`zipBytes`) oder aus den Testangaben gebaut */
function packageOf(r) {
  const zip = r.zipBytes ?? addonZip(r);
  const files = unzipSync(zip);
  const manifest = JSON.parse(strFromU8(files["voltgate-addon.json"]));
  return { zip, files, manifest };
}

/**
 * Release im Index; `r.excerpt` überschreibt Felder des Auszugs (z. B. verschwiegene Berechtigungen),
 * `r.published`/`r.notes` kommen wie aus RELEASES.md dazu
 */
function releaseOf(r, pkg, url) {
  const { manifest } = catalogExcerpt(pkg.manifest, pkg.files);
  const sha256 = createHash("sha256").update(pkg.zip).digest("hex");
  return {
    ...{ version: pkg.manifest.version, url, sha256, manifest: { ...manifest, ...r.excerpt } },
    ...(r.published !== undefined && { published: r.published }),
    ...(r.notes !== undefined && { notes: r.notes }),
  };
}

/**
 * Dateien eines Katalogs unter `base`: ZIPs, index.json und index.json.minisig (URL → Bytes)
 * @param {string} base
 * @param {object[]} releases
 * @param {string} secretKey
 */
export function catalogFiles(base, releases, secretKey) {
  const files = new Map();
  const entries = new Map();
  for (const r of releases) {
    const pkg = packageOf(r);
    const { id, version, license } = pkg.manifest;
    const url = `${base}/${id}-${version}.zip`;
    files.set(url, pkg.zip);
    const entry = entries.get(id) ?? {
      ...{ id, tier: r.tier ?? "official", homepage: "https://example.org" },
      ...{ license, channels: {} },
    };
    entry.channels[r.channel ?? "stable"] = releaseOf(r, pkg, url);
    if (r.added !== undefined) entry.added = r.added;
    entries.set(id, entry);
  }
  const index = strToU8(
    JSON.stringify({ generated: "2026-12-15T00:00:00Z", entries: [...entries.values()] }),
  );
  files.set(`${base}/index.json`, index);
  files.set(`${base}/index.json.minisig`, strToU8(signMinisign(index, secretKey, "test catalog")));
  return files;
}

/** Ändert den Index nach dem Signieren (Signatur passt nicht mehr) */
export function tamperIndex(files, base) {
  const url = `${base}/index.json`;
  const text = new TextDecoder().decode(files.get(url)).replace("2026-12-15", "2026-12-16");
  files.set(url, strToU8(text));
}

/** Lokaler HTTP-Server für einen Katalog */
export class FakeCatalogServer {
  /** @param {string} [secretKey] */
  constructor(secretKey = TEST_CATALOG_KEY) {
    this.secretKey = secretKey;
    this.files = new Map();
    this.server = createServer((req, res) => {
      const data = this.files.get(`${this.base}${req.url ?? ""}`);
      res.writeHead(data ? 200 : 404).end(data ?? "not found");
    });
  }

  async start(port = 0) {
    await new Promise((done) => this.server.listen(port, "127.0.0.1", done));
    this.base = `http://127.0.0.1:${this.server.address().port}`;
    return this;
  }

  get url() {
    return `${this.base}/index.json`;
  }

  publish(releases) {
    this.files = catalogFiles(this.base, releases, this.secretKey);
  }

  tamper() {
    tamperIndex(this.files, this.base);
  }

  close() {
    return new Promise((done) => this.server.close(() => done(undefined)));
  }
}

/** Sprachpaket `fr` mit einigen Texten der Shell und des Cores */
export const LOCALE_FR = {
  ...{ id: "locale-fr", version: "1.0.0", title: "Français", categories: ["locale"] },
  locales: ["fr"],
  files: {
    "i18n/fr/shell.json": {
      settings: { title: "Paramètres", tabs: { system: "Système", marketplace: "Marketplace" } },
      language: "Langue",
    },
    "i18n/fr/core.json": { error: { validation: "Saisie invalide." } },
  },
};

/** Demo-Katalog: Bibliothek, App mit Abhängigkeit (stable und beta) und Sprachpaket */
export const DEMO_RELEASES = [
  { id: "demo-lib", version: "1.0.0", title: "Demo Library" },
  {
    ...{ id: "demo-app", version: "1.0.0", title: "Demo App" },
    dependencies: { "demo-lib": "^1.0.0" },
  },
  {
    ...{ id: "demo-app", version: "1.2.0-beta.1", title: "Demo App", channel: "beta" },
    dependencies: { "demo-lib": "^1.0.0" },
  },
  LOCALE_FR,
];

/** Demo-Katalog des Skripts: zusätzlich der gebaute `hello-worker` (Gerätetyp „Hallo-Schalter“) */
function demoWithHelloWorker() {
  try {
    return [...DEMO_RELEASES, { zipBytes: builtAddonZip("hello-worker") }];
  } catch (err) {
    process.stderr.write(`${err.message}\n`);
    process.exit(1);
  }
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { port: { type: "string", default: "8091" } } });
  const releases = demoWithHelloWorker();
  const catalog = await new FakeCatalogServer().start(Number(values.port));
  catalog.publish(releases);
  const key = TEST_CATALOG_PUB.trim().split("\n").at(-1);
  process.stdout.write(`catalogUrl: ${catalog.url}\ncatalogKey: ${key}\n`);
}
