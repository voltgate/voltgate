// Erzeugt OpenAPI, AsyncAPI, die RPC-Tabelle und den Vertrag der Import Map für die Snapshots in api/ (scripts/api-snapshot.mjs)
import { RPC_METHODS } from "@voltgate/sdk/schema";
import { FakeClock } from "@voltgate/sdk/testing";
import { withDefaults } from "./config.js";
import { createCore } from "./core.js";
import { API_VERSION } from "./version.js";
import { asyncApiDocument } from "./server/asyncapi.js";
import { importMapContract } from "./addons/import-map.js";
import type { App } from "./server/types.js";

export interface ExtraRoute {
  method: "GET" | "POST" | "PUT" | "DELETE";
  url: string;
}

export interface ApiDocuments {
  openapi: unknown;
  asyncapi: unknown;
  rpc: unknown;
  importMap: unknown;
}

/** Methoden und Ereignisse zwischen Core und Addon (`api/rpc.json`) */
export function rpcDocument() {
  return { info: { title: "voltgate addon RPC", version: API_VERSION }, ...RPC_METHODS };
}

/** `extraRoutes` nur für den Test der Snapshot-Prüfung */
export async function apiDocuments(extraRoutes: ExtraRoute[] = []): Promise<ApiDocuments> {
  const core = await specCore(extraRoutes);
  try {
    await core.app.ready();
    return {
      openapi: core.app.swagger(),
      asyncapi: asyncApiDocument(),
      rpc: rpcDocument(),
      importMap: importMapContract(),
    };
  } finally {
    await core.stop();
  }
}

/** Core ohne Daten und Dateien, nur für die Beschreibung der Routen */
function specCore(extraRoutes: ExtraRoute[]) {
  const config = withDefaults(
    { dataDir: "/nonexistent", shellDir: "/nonexistent", bundledAddonsDir: "/nonexistent" },
    "/",
  );
  const sink = { out: () => undefined, err: () => undefined };
  const extend = (app: App) => extraRoutes.forEach((route) => addRoute(app, route));
  return createCore(config, { clock: new FakeClock(), logSink: sink, inMemory: true }, { extend });
}

function addRoute(app: App, route: ExtraRoute): void {
  app.route({
    method: route.method,
    url: route.url,
    config: { scope: "read" },
    handler: async () => ({}),
  });
}
