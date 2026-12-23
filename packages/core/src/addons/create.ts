// Aufbau der Addon-Verwaltung aus den Diensten des Cores
import { join } from "node:path";
import type { CoreContext } from "../context.js";
import type { CoreLogLevel } from "../logger.js";
import { SecretBox } from "../secrets/secret-box.js";
import { AddonI18n } from "./i18n-registry.js";
import { AddonKvStore } from "./kv.js";
import { ADDONS_TOPIC, AddonManager } from "./manager.js";
import { AddonStore } from "./store.js";
import { AddonHost } from "./worker-host.js";

type Deps = Pick<CoreContext, "config" | "db" | "clock" | "logger" | "events" | "i18n">;

export function createAddons(deps: Deps): AddonManager {
  const { config, db, clock, logger } = deps;
  const box = new SecretBox(join(config.dataDir, "secret.key"));
  const store = new AddonStore({ dataDir: config.dataDir, db, clock, logger });
  // Der Host meldet Statuswechsel an die Verwaltung, die ihn selbst enthält
  const publish = { current: () => undefined as void };
  const host = createHost(deps, store, box, () => publish.current());
  const i18n = new AddonI18n(deps.i18n, logger);
  const manager = new AddonManager({ store, host, i18n, box, events: deps.events, logger });
  publish.current = () => manager.publish();
  deps.events.register(ADDONS_TOPIC, () => ({ addons: manager.statusEntries() }));
  return manager;
}

function createHost(deps: Deps, store: AddonStore, box: SecretBox, onStatus: () => void) {
  const { db, clock, logger } = deps;
  const kv = new AddonKvStore(db);
  // Wirksamer Level beim Start eines Workers (folgt dem Log-Level zur Laufzeit)
  const logLevel = (): CoreLogLevel => (logger.isDebug ? "debug" : "info");
  return new AddonHost({ store, kv, box, clock, logger, logLevel, onStatus });
}
