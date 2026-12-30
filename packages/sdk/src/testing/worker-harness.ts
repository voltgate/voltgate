// Worker-Harness: startet den Worker eines Addons im Testprozess gegen einen Fake-Core. Die Nachrichten
// laufen als JSON über dieselbe RPC-Laufzeit wie im Core; Zeit und Timer über eine `FakeClock`
import { copyFile, mkdir, mkdtemp, stat } from "node:fs/promises";
import Type from "typebox";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { argsErrors, commandOf } from "../internal/capabilities.js";
import { eventMatches } from "../internal/events.js";
import { HttpError } from "../internal/errors.js";
import { requireRoute } from "../internal/routes.js";
import { checkSettingValues, resolveSettings } from "../internal/settings.js";
import { formatIssues, schemaIssues } from "../internal/validate.js";
import { DeviceTestResult } from "../schema/api/devices.js";
import { Directive } from "../schema/control.js";
import { StrategyOutlook as StrategyOutlookSchema } from "../schema/outlook.js";
import { CORE_CAPABILITIES } from "../schema/core-capabilities.js";
import type { DiscoveredDevice, MdnsService } from "../schema/discovery.js";
import type { VoltgateEvent } from "../schema/events.js";
import type { AddonManifest, DeviceTypeDef, StrategyDef } from "../schema/manifest.js";
import type { HttpResponse, RouteMethod } from "../schema/rpc.js";
import type { StrategyOutlook } from "../schema/outlook.js";
import type { SettingsSchema, SettingValues } from "../schema/settings-schema.js";
import type { StrategyImage, StrategyTargetInput } from "../schema/strategy.js";
import type { TestResult, UploadedFile } from "../worker.js";
import type { RuntimeClock } from "../worker/clock.js";
import { startRuntime } from "../worker/runtime.js";
import type { TestAddonOptions } from "./addon-context.js";
import { FakeClock, flushPromises } from "./fake-clock.js";
import { HarnessDevice } from "./harness/device.js";
import { FakeCore } from "./harness/fake-core.js";
import type { ImportedHistory } from "./history-import.js";
import { loadDefinition, readAddonManifest } from "./harness/load.js";
import { createPipe } from "./harness/pipe.js";

export { HarnessDevice } from "./harness/device.js";
export type { DeviceState, Publication } from "./harness/fake-core.js";

/** Berechtigungen kommen aus dem Manifest, nicht aus den Optionen */
export interface WorkerHarnessOptions extends Omit<TestAddonOptions, "clock" | "permissions"> {
  clock?: FakeClock;
  /** Worker-Modul statt `src/<worker>.ts` (bzw. der gebauten Datei) */
  module?: string;
  /** Datenordner des Addons; Standard: neuer temporärer Ordner */
  dataDir?: string;
  logLevel?: "info" | "debug";
}

/** Ziel einer Strategie; ohne `type` die erste Art aus dem Manifest, Config mit Defaults */
export interface HarnessTarget {
  node: string;
  type?: StrategyTargetInput["type"];
  config?: SettingValues;
}

export interface HarnessStrategy {
  evaluate(image: StrategyImage, targets?: HarnessTarget[], now?: number): Promise<Directive[]>;
  /**
   * `strategy.outlook` für ein Ziel; Abweichungen vom Schema landen in `problems`. Ohne `outlook`
   * lehnt die Runtime mit `unknown-method` ab (wie für den Core)
   */
  outlook(image: StrategyImage, target: HarnessTarget, now?: number): Promise<StrategyOutlook>;
}

export interface HarnessResponse {
  status: number;
  body: unknown;
}

/** Optionen eines Geräts im Harness */
export interface HarnessDeviceOptions {
  /** Erkannte Capabilities der Verbindung (`ctx.provides`); Standard: die des Typs */
  provides?: readonly string[];
}

let deviceCount = 0;

/** Startet das Addon (`start`) und wartet auf `ready`; `fatal` lehnt mit der Meldung ab */
export async function createWorkerHarness(
  addonDir: string,
  options: WorkerHarnessOptions = {},
): Promise<WorkerHarness> {
  const manifest = await readAddonManifest(addonDir);
  const definition = await loadDefinition(addonDir, manifest, options.module);
  const dataDir = options.dataDir ?? (await mkdtemp(join(tmpdir(), `${manifest.id}-data-`)));
  const harness = new WorkerHarness(manifest, dataDir, options);
  startRuntime(definition, harness.pipe.addon, followTestClock(harness.clock));
  await harness.init(options);
  return harness;
}

export class WorkerHarness {
  readonly clock: FakeClock;
  readonly pipe = createPipe();
  private readonly core: FakeCore;
  private settingsValues: SettingValues = {};

  constructor(
    readonly manifest: AddonManifest,
    readonly dataDir: string,
    options: WorkerHarnessOptions,
  ) {
    this.clock = options.clock ?? new FakeClock();
    const capabilities = [...CORE_CAPABILITIES, ...(manifest.capabilities ?? [])];
    const permissions = manifest.permissions ?? {};
    this.core = new FakeCore(
      { ...options, id: manifest.id, clock: this.clock, capabilities, permissions },
      this.pipe,
    );
  }

  /** Inhalt des KV-Speichers (JSON-Kopien) */
  get kv(): Map<string, unknown> {
    return this.core.kv;
  }

  /** logfmt-Zeilen des Addons */
  get logs(): readonly string[] {
    return this.core.lines;
  }

  /** Verstöße gegen den Vertrag; leer, wenn sich das Addon wie vom Core erwartet verhält */
  get problems(): readonly string[] {
    return this.core.problems;
  }

  /** Über `ctx.history.import` übernommene Zeilen (nur mit `permissions.history: "write"`) */
  get imported(): ImportedHistory {
    return this.core.imported;
  }

  /** Eigene Ereignisse (`ctx.events.emit`), ohne Präfix */
  get emitted(): FakeCore["emitted"] {
    return this.core.emitted;
  }

  /** Über `ctx.notifications.status` gemeldete Zahlen der Kanäle */
  get reportedChannels(): readonly number[] {
    return this.core.reportedChannels;
  }

  get settings(): SettingValues {
    return { ...this.settingsValues };
  }

  /** @internal Sendet `init` und wartet auf `ready` */
  async init(options: WorkerHarnessOptions): Promise<void> {
    this.settingsValues = checkedSettings(
      this.manifest.settings,
      options.settings ?? {},
      "settings",
    );
    const { id, version } = this.manifest;
    const clock = { now: this.clock.now(), timeScale: 1 };
    const init = { id, version, dataDir: this.dataDir, settings: this.settingsValues, clock };
    this.core.channel.emit("init", { ...init, logLevel: options.logLevel ?? "info" });
    await this.core.started;
  }

  /**
   * Legt ein Gerät an und startet es wie der Core (Config geprüft, mit Defaults); `provides` muss
   * wie beim Anlegen im Core eine nicht leere Teilmenge der `provides` des Typs sein
   */
  async device(
    type: string,
    config: SettingValues = {},
    id?: string,
    options: HarnessDeviceOptions = {},
  ): Promise<HarnessDevice> {
    const def = this.deviceType(type);
    const provides = checkedProvides(def, options.provides ?? def.provides);
    const deviceId = id ?? `${type}-${++deviceCount}`;
    this.core.devices.set(deviceId, { ...def, provides });
    const resolved = checkedSettings(def.config, config, `config of ${type}`);
    const request = { id: deviceId, type, config: resolved, provides };
    await this.core.channel.request("device.configure", request);
    return new HarnessDevice(this.core, this, deviceId, type);
  }

  /** Befehl an ein Gerät; Capability, Befehl und Argumente prüft der Harness wie der Core */
  async command(id: string, capability: string, name: string, args: Record<string, unknown> = {}) {
    this.assertCommand(id, capability, name, args);
    await this.core.channel.request("device.command", { id, capability, name, args });
  }

  async removeDevice(id: string): Promise<void> {
    await this.core.channel.request("device.remove", { id });
    this.core.devices.delete(id);
  }

  /**
   * „Verbindung testen“ ohne Gerät anzulegen; ein Ergebnis, das der Core verwerfen würde (Schema,
   * `provides` außerhalb des Typs oder leer), steht in `problems`
   */
  async test(type: string, config: SettingValues = {}): Promise<TestResult> {
    const def = this.deviceType(type);
    const resolved = checkedSettings(def.config, config, `config of ${type}`);
    const request = { type, config: resolved, provides: def.provides };
    const result = await this.core.channel.request<TestResult>("device.test", request);
    this.core.problems.push(...testResultProblems(def, result));
    return result;
  }

  strategy(id: string): HarnessStrategy {
    const def = this.manifest.strategies?.find((strategy) => strategy.id === id);
    if (!def) throw new Error(`${this.manifest.id} has no strategy ${id} in its manifest`);
    return {
      evaluate: (image, targets = [], now = this.clock.now()) =>
        this.evaluate(
          def,
          image,
          targets.map((target) => targetInput(def, target)),
          now,
        ),
      outlook: (image, target, now = this.clock.now()) =>
        this.outlook(def, image, targetInput(def, target), now),
    };
  }

  /** Anfrage an eine Route wie über `/api/v1/addons/<id>/routes<path>` (ohne Scope-Prüfung) */
  async request(method: RouteMethod, path: string, body?: unknown): Promise<HarnessResponse> {
    const url = new URL(path, "http://addon");
    try {
      const { route, params } = requireRoute(this.core.routes, method, url.pathname);
      const query = Object.fromEntries(url.searchParams);
      const request = { method, route: route.path, path: url.pathname, params, query, body };
      const response = await this.core.channel.request<HttpResponse>("http.request", request);
      return { status: response.status, body: response.body };
    } catch (err) {
      if (!(err instanceof HttpError)) throw err;
      return {
        status: err.status,
        body: { code: err.code, message: err.message, details: err.details },
      };
    }
  }

  /** Speichert Settings (geprüft, mit Defaults) und meldet `settings.changed` */
  async setSettings(values: SettingValues): Promise<void> {
    this.settingsValues = checkedSettings(this.manifest.settings, values, "settings");
    this.core.channel.emit("settings.changed", { values: this.settingsValues });
    await flushPromises();
  }

  /** Stellt ein Ereignis zu, wenn das Addon es abonniert hat; liefert, ob es zugestellt wurde */
  async deliver(event: VoltgateEvent): Promise<boolean> {
    const wanted = this.core.patterns.some((pattern) => eventMatches(pattern, event.event));
    if (wanted) this.core.channel.emit("event", event);
    await flushPromises();
    return wanted;
  }

  /**
   * Wie `POST /api/v1/addons/<id>/uploads`: kopiert die Datei nach `<dataDir>/uploads/<name>` und
   * meldet `upload.received`; braucht `permissions.upload` im Manifest
   */
  async upload(file: string, name = basename(file)): Promise<UploadedFile> {
    if (!this.manifest.permissions?.upload)
      throw new Error(`${this.manifest.id} does not accept uploads (permissions.upload)`);
    const dir = join(this.dataDir, "uploads");
    await mkdir(dir, { recursive: true });
    const uploaded = { path: join(dir, name), name, size: (await stat(file)).size };
    await copyFile(file, uploaded.path);
    this.core.channel.emit("upload.received", uploaded);
    await flushPromises();
    return uploaded;
  }

  async identify(service: MdnsService): Promise<DiscoveredDevice | null> {
    const result = await this.core.channel.request<{ device: DiscoveredDevice | null }>(
      "discover.identify",
      service,
    );
    return result.device;
  }

  async scan(): Promise<DiscoveredDevice[]> {
    return (await this.core.channel.request<{ devices: DiscoveredDevice[] }>("discover.scan", {}))
      .devices;
  }

  /** Stoppt Geräte und Addon (`stop`) und schließt die Verbindung */
  async stop(): Promise<void> {
    await this.core.channel.request("stop", {});
    this.core.channel.close("harness stopped");
  }

  private async evaluate(
    def: StrategyDef,
    image: StrategyImage,
    targets: StrategyTargetInput[],
    now: number,
  ): Promise<Directive[]> {
    const request = { strategy: def.id, image, targets, now };
    const { directives } = await this.core.channel.request<{ directives: Directive[] }>(
      "strategy.evaluate",
      request,
    );
    const issues = schemaIssues(DIRECTIVES, directives);
    if (issues.length > 0) this.core.problems.push(`${def.id} directives: ${formatIssues(issues)}`);
    return directives;
  }

  private async outlook(
    def: StrategyDef,
    image: StrategyImage,
    target: StrategyTargetInput,
    now: number,
  ): Promise<StrategyOutlook> {
    const request = { strategy: def.id, target, image, now };
    const outlook = await this.core.channel.request<StrategyOutlook>("strategy.outlook", request);
    const issues = schemaIssues(StrategyOutlookSchema, outlook);
    if (issues.length > 0) this.core.problems.push(`${def.id} outlook: ${formatIssues(issues)}`);
    return outlook;
  }

  private deviceType(type: string): DeviceTypeDef {
    const def = this.manifest.devices?.find((device) => device.type === type);
    if (!def) throw new Error(`${this.manifest.id} has no device type ${type} in its manifest`);
    return def;
  }

  private assertCommand(
    id: string,
    capability: string,
    name: string,
    args: Record<string, unknown>,
  ) {
    const type = this.core.devices.get(id);
    if (!type) throw new HttpError(404, "device-not-found", `Device ${id} not configured`);
    const def = [...CORE_CAPABILITIES, ...(this.manifest.capabilities ?? [])].find(
      (c) => c.id === capability && type.provides.includes(c.id),
    );
    const command = def && commandOf(def, name);
    if (!command)
      throw new HttpError(422, "command-unknown", `${capability} has no command ${name}`);
    const errors = argsErrors(command, args);
    if (Object.keys(errors).length > 0)
      throw new HttpError(422, "args-invalid", `Invalid arguments for ${name}`, { errors });
  }
}

const DIRECTIVES = Type.Array(Directive);

/** Wie `checkProvides` im Core: Teilmenge des Typs, nicht leer, wenn der Typ Capabilities hat */
function providesProblem(def: DeviceTypeDef, provides: readonly string[]): string | null {
  const foreign = provides.find((capability) => !def.provides.includes(capability));
  if (foreign) return `${foreign} is not in provides of ${def.type}`;
  if (provides.length === 0 && def.provides.length > 0) return `provides of ${def.type} is empty`;
  return null;
}

function checkedProvides(def: DeviceTypeDef, provides: readonly string[]): string[] {
  const problem = providesProblem(def, provides);
  if (problem) throw new HttpError(422, "provides-invalid", problem);
  return [...provides];
}

/** Verstöße eines Testergebnisses gegen `DeviceTestResult` und die `provides` des Typs */
function testResultProblems(def: DeviceTypeDef, result: TestResult): string[] {
  const issues = schemaIssues(DeviceTestResult, result);
  if (issues.length > 0) return [`test ${def.type}: ${formatIssues(issues)}`];
  const problem = result.provides ? providesProblem(def, result.provides) : null;
  return problem ? [`test ${def.type}: ${problem}`] : [];
}

/** Die Zeit steuert der Test; `init` und `clock.sync` ändern die Uhr nicht */
function followTestClock(clock: FakeClock): RuntimeClock {
  return {
    now: () => clock.now(),
    timeScale: clock.timeScale,
    setTimeout: (fn, ms) => clock.setTimeout(fn, ms),
    setInterval: (fn, ms) => clock.setInterval(fn, ms),
    sync: () => undefined,
  };
}

/** Prüft wie der Core (422 `settings-invalid` mit Fehlern pro Feld) und ergänzt die Defaults */
function checkedSettings(
  schema: SettingsSchema | undefined,
  input: SettingValues,
  what: string,
): SettingValues {
  const fields = schema ?? { fields: [] };
  const check = checkSettingValues(fields, input);
  if (Object.keys(check.errors).length > 0) {
    throw new HttpError(422, "settings-invalid", `Invalid ${what}`, { errors: check.errors });
  }
  return resolveSettings(fields, check.values);
}

function targetInput(def: StrategyDef, target: HarnessTarget): StrategyTargetInput {
  const type = target.type ?? def.targets[0] ?? "consumer";
  const config = checkedSettings(def.config?.[type], target.config ?? {}, `${def.id} config`);
  return { node: target.node, type, config };
}
