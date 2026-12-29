// Abhängigkeiten und Zustand eines Updater-Laufs
import type { ErrorBody, ReleaseAsset, UpdateRequest, UpdateState } from "@voltgate/sdk/internal";
import type { UpdaterConfig } from "./config.js";
import type { SystemTools } from "./dpkg.js";
import type { UpdaterLogger } from "./log.js";
import type { AsServiceUser } from "./service-user.js";

export interface UpdaterDeps {
  config: UpdaterConfig;
  /** Zustandsverzeichnis (root): status.json, installed.deb */
  stateDir: string;
  requestFile: string;
  /** Erwarteter Eigentümer des Anforderungsverzeichnisses, Standard 0 (root); für Tests */
  requestOwnerUid?: number;
  /** Hier entsteht ein Temp-Verzeichnis für das neue .deb */
  tmpDir: string;
  logger: UpdaterLogger;
  system: SystemTools;
  /** Snapshot, Restore und Aufräumen als Dienst-User */
  asServiceUser: AsServiceUser;
  fetch?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** Wartezeit auf health.json, Standard 120 s */
  healthTimeoutMs?: number;
}

export interface Run {
  deps: UpdaterDeps;
  request: UpdateRequest;
  /** Schreibt status.json; `error` ist der Grund bei `failed` und `rolled-back` */
  setStatus: (state: UpdateState, error?: ErrorBody) => Promise<void>;
}

/** Geprüftes Release der angeforderten Version für diese Architektur */
export interface Target {
  /** Basis-URL der Assets dieser Version */
  base: string;
  asset: ReleaseAsset;
  /** Installierte Version (semver) */
  installed: string;
  arch: string;
}
