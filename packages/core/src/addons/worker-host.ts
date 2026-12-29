// Lebenszyklus der Addon-Laufzeiten (Worker/Sidecar): abgleichen, starten, stoppen, Anfragen weiterreichen
import type { Clock, TimerHandle } from "@voltgate/sdk";
import { errorMessage, HttpError, isRecord, realFloor, schemaIssues } from "@voltgate/sdk/internal";
import {
  RPC_METHODS,
  type AddonInit,
  type HttpRequest,
  type HttpResponse,
  type RouteDecl,
} from "@voltgate/sdk/schema";
import type { TSchema } from "typebox";
import { chmod, mkdir } from "node:fs/promises";
import { callListener } from "../listeners.js";
import type { CoreLogger } from "../logger.js";
import type { SecretBox } from "../secrets/secret-box.js";
import { AddonError } from "./errors.js";
import type { AddonKvStore } from "./kv.js";
import { spawnProcess } from "./process-runtime.js";
import type { RpcHandlers } from "./rpc.js";
import { revealSettings, schemaOf } from "./settings.js";
import type { AddonStore, InstalledAddon } from "./store.js";
import { AddonSupervisor, type RuntimeStatus } from "./supervisor.js";
import type { WatchdogTiming } from "./watchdog.js";
import { spawnWorker } from "./worker-runtime.js";

/** Abstand, in dem die Addons die Core-Uhr übernehmen */
const CLOCK_SYNC_MS = 60_000;

export interface AddonHostOptions {
  store: AddonStore;
  kv: AddonKvStore;
  box: SecretBox;
  clock: Clock;
  logger: CoreLogger;
  /** Wirksamer Level beim Start eines Workers (`init.logLevel`) */
  logLevel: () => "info" | "debug";
  /** Statuswechsel eines Addons (für das WS-Thema `addons`) */
  onStatus: (id: string) => void;
  timing?: Partial<WatchdogTiming>;
}

/** Beobachter der Laufzeiten (z. B. die Geräteverwaltung) */
export interface HostListener {
  /** Addon hat `ready` gemeldet (auch nach jedem Neustart) */
  ready?(id: string): void;
  status?(id: string, status: RuntimeStatus | null): void;
  event?(id: string, event: string, payload: unknown): void;
}

/** Methode, die Addons beim Core aufrufen (`core.location`, `history.query` …) */
export type CoreMethod = (addon: string, params: unknown) => unknown;

/** Wartezeit auf `running` nach dem Aktivieren */
const RUNNING_TIMEOUT_MS = 30_000;

interface Loaded {
  installedAt: number;
  supervisor: AddonSupervisor;
  routes: RouteDecl[];
}

export class AddonHost {
  private readonly loaded = new Map<string, Loaded>();
  private readonly queues = new Map<string, Promise<unknown>>();
  private clockSync: TimerHandle | null = null;
  private readonly listeners = new Set<HostListener>();
  private readonly methods = new Map<string, CoreMethod>();

  constructor(private readonly opts: AddonHostOptions) {}

  /** Weitere Methode für Anfragen der Addons; die Parameter sind schon gegen `RPC_METHODS` geprüft */
  handle(method: string, handler: CoreMethod): void {
    this.methods.set(method, handler);
  }

  listen(listener: HostListener): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  /** Startet alle aktiven Addons; ein Fehler betrifft nur das jeweilige Addon */
  async startAll(): Promise<void> {
    this.clockSync ??= this.opts.clock.setInterval(() => this.syncClocks(), CLOCK_SYNC_MS);
    await this.reconcile();
  }

  /** Gleicht mit dem Store ab (alle oder nur `id`): installiert, aktiv, Installationszeit */
  async reconcile(id?: string): Promise<void> {
    if (id !== undefined) return this.serialized(id, () => this.apply(id, false));
    const ids = new Set([
      ...this.opts.store.list().map((a) => a.manifest.id),
      ...this.loaded.keys(),
    ]);
    for (const each of ids) {
      await this.serialized(each, () => this.apply(each, false)).catch((err: unknown) =>
        this.opts.logger.warn("addon reconcile failed", { addon: each, error: errorMessage(err) }),
      );
    }
  }

  /** Startet neu, wenn installiert und aktiv (nach Installation, Aktivierung) */
  sync(id: string): Promise<void> {
    return this.serialized(id, () => this.apply(id, true));
  }

  stop(id: string): Promise<void> {
    return this.serialized(id, () => this.unload(id));
  }

  async stopAll(): Promise<void> {
    this.clockSync?.cancel();
    this.clockSync = null;
    await Promise.all([...this.loaded.keys()].map((id) => this.stop(id)));
  }

  status(id: string): RuntimeStatus | null {
    return this.loaded.get(id)?.supervisor.state ?? null;
  }

  /** Deklarierte Routen eines laufenden Addons */
  routes(id: string): RouteDecl[] | null {
    const entry = this.loaded.get(id);
    return entry?.supervisor.channel ? entry.routes : null;
  }

  async request(id: string, request: HttpRequest): Promise<HttpResponse> {
    return this.channelOf(id).request<HttpResponse>("http.request", request);
  }

  /** RPC an ein laufendes Addon (z. B. `device.command`) */
  call<T>(id: string, method: string, params: unknown, timeoutMs?: number): Promise<T> {
    return this.channelOf(id).request<T>(method, params, timeoutMs);
  }

  isRunning(id: string): boolean {
    return Boolean(this.loaded.get(id)?.supervisor.channel);
  }

  /** Erfüllt sich, sobald das Addon läuft; lehnt bei `failed` oder nach `timeoutMs` ab */
  whenRunning(id: string, timeoutMs = RUNNING_TIMEOUT_MS): Promise<void> {
    if (this.isRunning(id)) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const done = (err?: Error) => (unlisten(), timer.cancel(), err ? reject(err) : resolve());
      const ms = realFloor(this.opts.clock, timeoutMs);
      const timer = this.opts.clock.setTimeout(() => done(notRunning(id, "timeout")), ms);
      const unlisten = this.listen({
        ready: (readyId) => readyId === id && done(),
        status: (statusId, status) =>
          statusId === id && status?.state === "failed" && done(notRunning(id, status.error)),
      });
    });
  }

  /** Neue Settings an ein laufendes Addon */
  settingsChanged(addon: InstalledAddon): void {
    const values = revealSettings(schemaOf(addon.manifest.settings), addon.settings, this.opts.box);
    this.loaded.get(addon.manifest.id)?.supervisor.channel?.emit("settings.changed", { values });
  }

  notify(id: string, event: string, payload: unknown): void {
    this.channelOf(id).emit(event, payload);
  }

  private channelOf(id: string) {
    const channel = this.loaded.get(id)?.supervisor.channel;
    if (!channel) throw notRunning(id);
    return channel;
  }

  private emitStatus(id: string): void {
    this.opts.onStatus(id);
    const status = this.status(id);
    this.eachListener(id, (listener) => listener.status?.(id, status));
  }

  private async apply(id: string, force: boolean): Promise<void> {
    const addon = this.opts.store.find(id);
    const current = this.loaded.get(id);
    if (!addon || !addon.enabled || !hasRuntime(addon))
      return current ? this.unload(id) : undefined;
    if (current && !force && current.installedAt === addon.installedAt) return;
    if (current) await this.unload(id);
    await this.load(addon);
  }

  private async load(addon: InstalledAddon): Promise<void> {
    const { id } = addon.manifest;
    const dataDir = await ensureDataDir(this.opts.store.dataDirOf(id));
    const entry: Loaded = { installedAt: addon.installedAt, routes: [], supervisor: null as never };
    entry.supervisor = this.createSupervisor(addon, dataDir, entry);
    this.loaded.set(id, entry);
    entry.supervisor.start();
    this.opts.logger.info("addon worker started", { addon: id, version: addon.manifest.version });
  }

  private createSupervisor(addon: InstalledAddon, dataDir: string, entry: Loaded): AddonSupervisor {
    const { id } = addon.manifest;
    const { clock, logger } = this.opts;
    const runtime = addon.manifest.process ? spawnProcess : spawnWorker;
    return new AddonSupervisor({
      id,
      clock,
      logger,
      spawn: (handlers: RpcHandlers) =>
        runtime(addon, clock, logger.child({ addon: id }), handlers),
      init: () => this.initOf(id, dataDir),
      onRequest: (method, params) => this.handleRequest(id, method, params),
      onReady: (ready) => this.ready(id, entry, ready.routes),
      onStatus: () => this.emitStatus(id),
      onEvent: (event, payload) => this.eachListener(id, (l) => l.event?.(id, event, payload)),
      timing: this.opts.timing,
    });
  }

  private ready(id: string, entry: Loaded, routes: RouteDecl[]): void {
    entry.routes = routes;
    this.eachListener(id, (listener) => listener.ready?.(id));
  }

  /** Ein Fehler eines Beobachters hält weder die übrigen noch die Laufzeit auf */
  private eachListener(id: string, call: (listener: HostListener) => void): void {
    for (const listener of [...this.listeners])
      callListener(this.opts.logger, "addon host", () => call(listener), { addon: id });
  }

  /** Liest Settings bei jedem Start neu (auch nach einem Neustart durch den Watchdog) */
  private initOf(id: string, dataDir: string): AddonInit {
    const addon = this.opts.store.get(id);
    return {
      id,
      version: addon.manifest.version,
      dataDir,
      settings: revealSettings(schemaOf(addon.manifest.settings), addon.settings, this.opts.box),
      logLevel: this.opts.logLevel(),
      clock: { now: this.opts.clock.now(), timeScale: this.opts.clock.timeScale },
    };
  }

  private async unload(id: string): Promise<void> {
    const entry = this.loaded.get(id);
    if (!entry) return;
    this.loaded.delete(id);
    await entry.supervisor.stop();
    this.emitStatus(id);
    this.opts.logger.info("addon worker stopped", { addon: id });
  }

  /** Anfragen des Addons an den Core */
  private handleRequest(id: string, method: string, params: unknown): unknown {
    const p = isRecord(params) ? params : {};
    const key = typeof p.key === "string" ? p.key : "";
    if (method === "kv.get") return { value: this.opts.kv.get(id, key) };
    if (method === "kv.set") return (this.opts.kv.set(id, key, p.value), {});
    if (method === "kv.delete") return (this.opts.kv.delete(id, key), {});
    const handler = this.methods.get(method);
    if (!handler) throw new HttpError(501, "unknown-method", `Unknown method ${method}`);
    return handler(id, checkParams(method, params));
  }

  /** Neuer Log-Level an alle geladenen Worker (RPC-Ereignis `log.level`, → ADR-038) */
  setLogLevel(level: "info" | "debug"): void {
    for (const entry of this.loaded.values())
      entry.supervisor.channel?.emit("log.level", { level });
  }

  private syncClocks(): void {
    const clock = { now: this.opts.clock.now(), timeScale: this.opts.clock.timeScale };
    for (const entry of this.loaded.values()) entry.supervisor.channel?.emit("clock.sync", clock);
  }

  /** Aktionen je Addon laufen nacheinander, damit kein Addon doppelt startet */
  private serialized<T>(id: string, task: () => Promise<T>): Promise<T> {
    const run = (this.queues.get(id) ?? Promise.resolve()).then(task);
    const tail = run.catch(() => undefined);
    this.queues.set(id, tail);
    void tail.then(() => this.queues.get(id) === tail && this.queues.delete(id));
    return run;
  }
}

/** Parameter gegen das Schema der Methode (`RPC_METHODS.core`) */
function checkParams(method: string, params: unknown): unknown {
  const entry = (RPC_METHODS.core as Record<string, { params: TSchema }>)[method];
  const issue = entry ? schemaIssues(entry.params, params)[0] : undefined;
  if (issue) {
    throw new HttpError(400, "invalid-params", `${method}: ${issue.path} ${issue.message}`);
  }
  return params;
}

function notRunning(id: string, reason?: string | null): AddonError {
  const suffix = reason ? `: ${reason}` : "";
  return new AddonError("addon-not-running", `Addon ${id} is not running${suffix}`, { id });
}

export function hasRuntime(addon: InstalledAddon): boolean {
  return Boolean(addon.manifest.worker ?? addon.manifest.process);
}

/** Datenordner mit Rechten 0700 */
async function ensureDataDir(dir: string): Promise<string> {
  try {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await chmod(dir, 0o700);
  } catch (err) {
    throw new Error(`Data folder ${dir} not created: ${errorMessage(err)}`, { cause: err });
  }
  return dir;
}
