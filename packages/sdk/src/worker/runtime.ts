// Laufzeit im Addon: wartet auf `init`, startet das Addon, meldet `ready` und beantwortet Anfragen
import { errorMessage, HttpError } from "../internal/errors.js";
import { RpcChannel, RpcError } from "../internal/rpc-channel.js";
import type {
  AddonInit,
  HttpRequest,
  HttpResponse,
  RouteDecl,
  RouteMethod,
} from "../schema/rpc.js";
import type { MdnsService } from "../schema/discovery.js";
import type { VoltgateEvent } from "../schema/events.js";
import type { StrategyOutlook, StrategyOutlookRequest } from "../schema/outlook.js";
import type { StrategyEvaluate } from "../schema/strategy.js";
import type { SettingValues } from "../schema/settings-schema.js";
import type { AddonDefinition, RouteReply, UploadedFile } from "../worker.js";
import { WorkerClock, type RuntimeClock } from "./clock.js";
import { createAddonContext, type ContextParts } from "./context.js";
import { DeviceHost, type CommandRequest, type ConfigureRequest } from "./devices.js";
import type { CoreConnection } from "./transport.js";

const ROUTE_KEY = /^(GET|POST|PUT|PATCH|DELETE) (\/\S*)$/;

/** `clock`: Uhr des Addons; im Test-Harness eine `FakeClock` statt der Core-Uhr */
export function startRuntime(
  definition: AddonDefinition,
  connection: CoreConnection,
  clock: RuntimeClock = new WorkerClock(),
): void {
  new AddonRuntime(definition, connection, clock);
}

class AddonRuntime {
  private readonly channel: RpcChannel;
  private parts: ContextParts | null = null;
  private devices: DeviceHost | null = null;

  constructor(
    private readonly definition: AddonDefinition,
    connection: CoreConnection,
    private readonly clock: RuntimeClock,
  ) {
    this.channel = new RpcChannel({
      transport: { send: (text) => connection.send(text) },
      clock: this.clock,
      onRequest: (method, params) => this.handleRequest(method, params),
      onEvent: (event, payload) => this.handleEvent(event, payload),
      onProblem: (message) => this.parts?.ctx.logger.warn("rpc problem", { error: message }),
    });
    connection.onMessage((text) => this.channel.receive(text));
  }

  private handleEvent(event: string, payload: unknown): void {
    if (event === "init") void this.init(payload as AddonInit);
    else if (event === "settings.changed")
      this.parts?.setSettings((payload as { values: SettingValues }).values);
    else if (event === "upload.received") this.parts?.uploads.emit(payload as UploadedFile);
    else if (event === "clock.sync") this.syncClock(payload as AddonInit["clock"]);
    else if (event === "event") this.parts?.events.dispatch(payload as VoltgateEvent);
    else if (event === "log.level")
      this.parts?.setLogLevel((payload as { level: AddonInit["logLevel"] }).level);
  }

  private syncClock({ now, timeScale }: AddonInit["clock"]): void {
    this.clock.sync(now, timeScale);
  }

  private async init(init: AddonInit): Promise<void> {
    try {
      this.syncClock(init.clock);
      const routes = routeDecls(this.definition);
      this.parts = createAddonContext(init, this.channel, this.clock);
      this.devices = new DeviceHost(this.definition.devices ?? {}, this.channel, this.parts.ctx);
      await this.definition.start?.(this.parts.ctx);
      this.channel.emit("ready", { routes });
    } catch (err) {
      // Der Core beendet das Addon nach `fatal`; ein sofortiges exit könnte die Meldung verlieren
      this.channel.emit("fatal", { message: errorMessage(err).slice(0, 2000) });
    }
  }

  private async handleRequest(method: string, params: unknown): Promise<unknown> {
    if (method === "http.request") return this.http(params as HttpRequest);
    if (method === "stop") return this.stop();
    if (method.startsWith("device.")) return this.device(method, params);
    if (method.startsWith("discover.")) return this.discover(method, params);
    if (method === "strategy.evaluate") return this.evaluate(params as StrategyEvaluate);
    if (method === "strategy.outlook") return this.outlook(params as StrategyOutlookRequest);
    throw new RpcError("unknown-method", `Unknown method ${method}`);
  }

  /** Vorgaben einer Strategie; eine fehlende Strategie ist ein Fehler des Addons */
  private async evaluate(request: StrategyEvaluate): Promise<{ directives: unknown[] }> {
    const { strategy, ctx } = this.strategyOf(request.strategy);
    const { image, targets, now } = request;
    return { directives: await strategy.evaluate(image, targets, now, ctx) };
  }

  /**
   * Ausblick einer Strategie; ohne `outlook` `unknown-method` wie bei einer älteren Runtime (der
   * Core zeigt dann „Kein Zeitplan“), `null` = nichts geplant
   */
  private async outlook(request: StrategyOutlookRequest): Promise<StrategyOutlook> {
    const { strategy, ctx } = this.strategyOf(request.strategy);
    if (!strategy.outlook)
      throw new RpcError("unknown-method", `Strategy ${request.strategy} has no outlook`);
    const { target, image, now } = request;
    return (await strategy.outlook(target, image, now, ctx)) ?? { slots: [], note: null };
  }

  private strategyOf(id: string) {
    const ctx = this.parts?.ctx;
    if (!ctx) throw new RpcError("not-ready", "Addon not started");
    const strategy = this.definition.strategies?.[id];
    if (!strategy) throw new RpcError("unknown-strategy", `Strategy ${id} is not defined`);
    return { strategy, ctx };
  }

  /** Ohne passende Funktion erkennt das Addon nichts (`null` bzw. leere Liste) */
  private async discover(method: string, params: unknown): Promise<unknown> {
    const ctx = this.parts?.ctx;
    if (!ctx) throw new RpcError("not-ready", "Addon not started");
    const discover = this.definition.discover;
    if (method === "discover.identify")
      return { device: (await discover?.identify?.(params as MdnsService, ctx)) ?? null };
    if (method === "discover.scan") return { devices: (await discover?.scan?.(ctx)) ?? [] };
    throw new RpcError("unknown-method", `Unknown method ${method}`);
  }

  /** Erst die Geräte, dann das Addon */
  private async stop(): Promise<object> {
    await this.devices?.stopAll();
    await this.definition.stop?.();
    return {};
  }

  private async device(method: string, params: unknown): Promise<unknown> {
    const devices = this.devices;
    if (!devices) throw new RpcError("not-ready", "Addon not started");
    const p = params as ConfigureRequest & CommandRequest;
    if (method === "device.configure") return (await devices.configure(p), {});
    if (method === "device.remove") return (await devices.remove(p.id), {});
    if (method === "device.command") return (await devices.command(p), {});
    if (method === "device.test") return devices.test(p.type, p.config, p.provides);
    throw new RpcError("unknown-method", `Unknown method ${method}`);
  }

  private async http(request: HttpRequest): Promise<HttpResponse> {
    const route = this.definition.routes?.[`${request.method} ${request.route}` as never];
    if (!route || !this.parts) throw new HttpError(404, "not-found", `No route ${request.route}`);
    try {
      return toResponse(await route.handler(request, this.parts.ctx));
    } catch (err) {
      if (!(err instanceof HttpError)) throw err;
      return {
        status: err.status,
        body: { code: err.code, message: err.message, details: err.details },
      };
    }
  }
}

function toResponse(result: unknown): HttpResponse {
  if (isReply(result)) return { status: result.status, body: result.body };
  return { status: 200, body: result };
}

function isReply(value: unknown): value is RouteReply {
  return typeof value === "object" && value !== null && (value as RouteReply).reply === true;
}

/** `"GET /items/:id"` → `{method, path, scope}`; ungültige Schlüssel verhindern den Start */
function routeDecls(definition: AddonDefinition): RouteDecl[] {
  return Object.entries(definition.routes ?? {}).map(([key, route]) => {
    const match = ROUTE_KEY.exec(key);
    if (!match) throw new Error(`Invalid route key "${key}" (expected "GET /path")`);
    return { method: match[1] as RouteMethod, path: match[2] ?? "/", scope: route.scope };
  });
}
