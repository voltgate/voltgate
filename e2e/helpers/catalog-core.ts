// Core mit einem Fake-Katalog als offiziellem Katalog (config.json: catalogUrl, catalogKey) für
// Marketplace, Dialog „Gerät hinzufügen“ und Inbox
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  DEMO_RELEASES,
  FakeCatalogServer,
  TEST_CATALOG_PUB,
  type CatalogRelease,
} from "./fake-catalog.mjs";
import { startCore, type StartedCore } from "./start-core.js";

export interface CatalogCore {
  core: StartedCore;
  catalog: FakeCatalogServer;
  cleanup: () => Promise<void>;
}

export interface CatalogCoreOptions {
  /** Releases des Katalogs (Standard: Demo-Katalog) */
  releases?: CatalogRelease[];
  /** Nach dem Veröffentlichen, z. B. den Index manipulieren */
  prepare?: (catalog: FakeCatalogServer) => void;
  /** Weitere Felder der config.json (der Ordner der mitgelieferten Addons kommt über `args`) */
  config?: Record<string, unknown>;
  /** Weitere CLI-Argumente des Cores */
  args?: string[];
}

export async function startCatalogCore(options: CatalogCoreOptions = {}): Promise<CatalogCore> {
  const catalog = await new FakeCatalogServer().start();
  catalog.publish(options.releases ?? DEMO_RELEASES);
  options.prepare?.(catalog);
  const dir = mkdtempSync(join(tmpdir(), "voltgate-e2e-catalog-"));
  const config = join(dir, "config.json");
  const file = { catalogUrl: catalog.url, catalogKey: TEST_CATALOG_PUB, ...options.config };
  writeFileSync(config, JSON.stringify(file));
  const core = await startCore({ args: ["--config", config, ...(options.args ?? [])] });
  const cleanup = async () => {
    await core.stop();
    await catalog.close();
    rmSync(dir, { recursive: true, force: true });
  };
  return { core, catalog, cleanup };
}
