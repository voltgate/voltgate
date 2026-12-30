// Core-Seite des Worker-Harness: beantwortet die Anfragen des Addons wie der Core (KV, Standort,
// Historie, Ereignisse, Übersetzung) und sammelt seine Meldungen (Logs, Datenpunkte, Status)
import type { Clock } from "../../clock.js";
import { publishErrors } from "../../internal/capabilities.js";
import { errorMessage } from "../../internal/errors.js";
import { formatLine } from "../../internal/logfmt.js";
import { RpcChannel, RpcError } from "../../internal/rpc-channel.js";
import { formatIssues, schemaIssues } from "../../internal/validate.js";
import type { CapabilityDef } from "../../schema/capabilities.js";
import type { Reason } from "../../schema/control.js";
import type { EventEmit } from "../../schema/events.js";
import type { AddonHistoryQuery, HistoryImport, HistorySeries } from "../../schema/history.js";
import type { AddonPermissions, DeviceTypeDef } from "../../schema/manifest.js";
import { RPC_METHODS, type LogEvent, type RouteDecl } from "../../schema/rpc.js";
import type { Location } from "../../schema/system-settings.js";
import { emptySeries, keyText, locationFor } from "../addon-context.js";
import { ImportedHistory } from "../history-import.js";
import type { Pipe } from "./pipe.js";

export interface FakeCoreOptions {
  id: string;
  clock: Clock;
  /** Capabilities des Cores und des Addons (für die Prüfung der Datenpunkte) */
  capabilities: readonly CapabilityDef[];
  location?: Location;
  /** Berechtigungen aus dem Manifest (`location`, `history`) */
  permissions?: AddonPermissions;
  /** Antwort auf `history.query`; ohne leere Reihen */
  history?: (query: AddonHistoryQuery) => HistorySeries;
  /** Übersetzung; ohne `key` bzw. `key {"param":…}` */
  translate?: (lang: string, text: Reason) => string;
}

export interface Publication {
  capability: string;
  values: Record<string, unknown>;
  ts: number;
}

export interface DeviceState {
  state: "ok" | "error";
  message: string | null;
}

type CoreMethod = keyof typeof RPC_METHODS.core;
type CoreEvent = keyof typeof RPC_METHODS.coreEvents;
type Handler = (params: never) => unknown;

export class FakeCore {
  readonly channel: RpcChannel;
  readonly kv = new Map<string, unknown>();
  /** logfmt-Zeilen des Addons, jede mit `addon=<id>` */
  readonly lines: string[] = [];
  /** Verstöße gegen den Vertrag (ungültige Datenpunkte, Parameter, Vorgaben) */
  readonly problems: string[] = [];
  readonly emitted: EventEmit[] = [];
  /** Über `notifications.status` gemeldete Zahlen der Kanäle */
  readonly reportedChannels: number[] = [];
  /** Über `history.import` übernommene Zeilen */
  readonly imported = new ImportedHistory();
  readonly publications = new Map<string, Publication[]>();
  readonly states = new Map<string, DeviceState[]>();
  /** Gemeldete Kennungen (`ctx.identity`) je Gerät */
  readonly identities = new Map<string, string[]>();
  /** Gerätetypen der konfigurierten Geräte (für `provides`) */
  readonly devices = new Map<string, DeviceTypeDef>();
  patterns: string[] = [];
  routes: RouteDecl[] = [];
  private startup = Promise.withResolvers<void>();

  constructor(
    private readonly opts: FakeCoreOptions,
    pipe: Pipe,
  ) {
    this.channel = new RpcChannel({
      transport: pipe.core((text) => this.channel.receive(text)),
      clock: opts.clock,
      onRequest: (method, params) => this.handle(method, params),
      onEvent: (event, payload) => this.event(event, payload),
      onProblem: (message) => void this.problems.push(`rpc: ${message}`),
    });
  }

  /** Erfüllt sich mit `ready`, scheitert mit `fatal` */
  get started(): Promise<void> {
    return this.startup.promise;
  }

  private handle(method: string, params: unknown): unknown {
    const entry = RPC_METHODS.core[method as CoreMethod];
    const handler = this.handlers()[method as CoreMethod] as Handler | undefined;
    if (!entry || !handler) throw new RpcError("unknown-method", `Unknown method ${method}`);
    const issues = schemaIssues(entry.params, params ?? {});
    if (issues.length > 0) {
      this.problems.push(`${method}: ${formatIssues(issues)}`);
      throw new RpcError("invalid-params", `${method}: ${formatIssues(issues)}`);
    }
    return handler(params as never);
  }

  private handlers(): Record<CoreMethod, Handler> {
    return {
      "kv.get": ({ key }: { key: string }) => ({ value: this.kv.get(key) }),
      "kv.set": ({ key, value }: { key: string; value: unknown }) =>
        empty(() => this.kv.set(key, jsonCopy(value))),
      "kv.delete": ({ key }: { key: string }) => empty(() => this.kv.delete(key)),
      "core.location": () => locationFor(this.opts.location, this.opts.permissions),
      "history.query": (query: AddonHistoryQuery) =>
        this.opts.history?.(query) ?? emptySeries(query),
      "history.import": (batch: HistoryImport) => this.importHistory(batch),
      "events.subscribe": ({ patterns }: { patterns: string[] }) =>
        empty(() => (this.patterns = patterns)),
      "events.emit": (event: EventEmit) => empty(() => this.emitted.push(event)),
      "notifications.status": ({ channels }: { channels: number }) =>
        empty(() => this.reportedChannels.push(channels)),
      "i18n.translate": ({ lang, texts }: { lang: string; texts: Reason[] }) => ({
        texts: texts.map((text) => (this.opts.translate ?? keyText)(lang, text)),
      }),
    };
  }

  private importHistory(batch: HistoryImport) {
    if (this.opts.permissions?.history !== "write")
      throw new RpcError("permission-denied", 'history.import needs permissions.history "write"');
    return this.imported.add(batch);
  }

  private event(event: string, payload: unknown): void {
    const entry = RPC_METHODS.coreEvents[event as CoreEvent];
    const issues = entry ? schemaIssues(entry.params, payload) : [];
    if (!entry || issues.length > 0) {
      this.problems.push(`event ${event}: ${entry ? formatIssues(issues) : "unknown"}`);
      return;
    }
    this.eventHandlers()[event as CoreEvent](payload as never);
  }

  private eventHandlers(): Record<CoreEvent, Handler> {
    return {
      ready: ({ routes }: { routes: RouteDecl[] }) => {
        this.routes = routes;
        this.startup.resolve();
      },
      fatal: ({ message }: { message: string }) =>
        this.startup.reject(new Error(`Addon start failed: ${message}`)),
      log: ({ level, msg, fields }: LogEvent) =>
        void this.lines.push(formatLine(level, msg, { addon: this.opts.id, ...fields })),
      "datapoints.publish": (input: { device: string } & Publication) => this.publish(input),
      "device.status": ({ device, ...state }: { device: string } & DeviceState) =>
        void listOf(this.states, device).push(state),
      "device.identity": ({ device, identity }: { device: string; identity: string }) => {
        if (!this.devices.has(device)) this.problems.push(`identity for unknown device ${device}`);
        else listOf(this.identities, device).push(identity);
      },
    };
  }

  /**
   * Prüft wie der Core: bekanntes Gerät, Capability aus `provides`, gültige Werte; ein Zeitstempel
   * aus der Zukunft gilt als jetzt
   */
  private publish({ device, ...input }: { device: string } & Publication): void {
    const publication = { ...input, ts: Math.min(input.ts, this.opts.clock.now()) };
    const type = this.devices.get(device);
    const where = `${device} ${publication.capability}`;
    if (!type) return void this.problems.push(`publish for unknown device ${device}`);
    if (!type.provides.includes(publication.capability))
      return void this.problems.push(`${where}: capability not in provides of ${type.type}`);
    const capability = this.opts.capabilities.find((c) => c.id === publication.capability);
    const errors = capability ? publishErrors(capability, publication.values) : {};
    for (const [key, error] of Object.entries(errors))
      this.problems.push(`${where} ${key}: ${error}`);
    listOf(this.publications, device).push(publication);
  }
}

function listOf<T>(map: Map<string, T[]>, key: string): T[] {
  const list = map.get(key) ?? [];
  map.set(key, list);
  return list;
}

/** Der Core speichert JSON: Werte ohne JSON-Form (Funktionen, Zyklen) fallen hier schon auf */
function jsonCopy(value: unknown): unknown {
  try {
    return value === undefined ? undefined : (JSON.parse(JSON.stringify(value)) as unknown);
  } catch (err) {
    throw new RpcError("kv-invalid", `KV value is not JSON: ${errorMessage(err)}`);
  }
}

/** Antwort `{}` einer Methode, die nur etwas ausführt */
function empty(action: () => unknown): Record<string, never> {
  action();
  return {};
}
