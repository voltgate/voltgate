// Core mit einem Fake-Katalog als offiziellem Katalog (config.json: catalogUrl, catalogKey) für
// Marketplace, Dialog „Gerät hinzufügen“ und Inbox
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
  const config = { catalogUrl: catalog.url, catalogKey: TEST_CATALOG_PUB, ...options.config };
  const core = await startCore({ config, args: options.args });
  const cleanup = async () => {
    await core.stop();
    await catalog.close();
  };
  return { core, catalog, cleanup };
}
