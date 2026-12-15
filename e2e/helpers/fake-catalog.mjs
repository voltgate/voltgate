// Katalog für Tests und lokalen Betrieb: Addon-ZIPs und ein mit einem Test-Schlüssel signierter
// Index, ausgeliefert über einen lokalen HTTP-Server; der Index lässt sich nachträglich ändern
// (neue Versionen) oder manipulieren. Vorbild: evcc-addons/e2e/fake-catalog.mjs.
//
// Als Skript: `node e2e/helpers/fake-catalog.mjs [--port 8091]` startet den Demo-Katalog und
// nennt `catalogUrl` und `catalogKey` für die config.json des Cores.
import { strToU8, zipSync } from "fflate";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { signMinisign } from "../../scripts/lib/minisign-sign.mjs";

const FIXTURES = resolve(import.meta.dirname, "../fixtures");
export const TEST_CATALOG_KEY = readFileSync(resolve(FIXTURES, "test-catalog.key"), "utf8");
export const TEST_CATALOG_PUB = readFileSync(resolve(FIXTURES, "test-catalog.pub"), "utf8");
export const THIRD_PARTY_KEY = readFileSync(resolve(FIXTURES, "third-party.key"), "utf8");
export const THIRD_PARTY_PUB = readFileSync(resolve(FIXTURES, "third-party.pub"), "utf8");

const isLocale = (r) => (r.categories ?? []).every((c) => c === "locale") && r.categories?.length;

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
  };
}

function textsOf(r) {
  const name = r.title ?? r.id;
  return {
    de: { name, description: r.description ?? `Test-Addon ${r.id}` },
    en: { name, description: r.description ?? `Test addon ${r.id}` },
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

function releaseOf(r, url, zip) {
  const m = manifestOf(r);
  return {
    ...{ version: r.version, url, sha256: createHash("sha256").update(zip).digest("hex") },
    manifest: {
      ...{ name: m.name, description: m.description, categories: m.categories },
      ...{ dependencies: r.dependencies ?? {}, permissions: r.permissions ?? {} },
      ...{ engines: m.engines, locales: r.locales ?? [], texts: textsOf(r) },
    },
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
    const zip = addonZip(r);
    const url = `${base}/${r.id}-${r.version}.zip`;
    files.set(url, zip);
    const entry = entries.get(r.id) ?? {
      ...{ id: r.id, tier: r.tier ?? "official", homepage: "https://example.org" },
      ...{ license: "MIT", channels: {} },
    };
    entry.channels[r.channel ?? "stable"] = releaseOf(r, url, zip);
    entries.set(r.id, entry);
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

if (import.meta.main) {
  const { values } = parseArgs({ options: { port: { type: "string", default: "8091" } } });
  const catalog = await new FakeCatalogServer().start(Number(values.port));
  catalog.publish(DEMO_RELEASES);
  const key = TEST_CATALOG_PUB.trim().split("\n").at(-1);
  process.stdout.write(`catalogUrl: ${catalog.url}\ncatalogKey: ${key}\n`);
}
