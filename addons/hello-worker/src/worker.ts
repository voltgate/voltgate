// Testaddon (wird nicht ausgeliefert): Settings, KV, Routen, Upload, Modus `crash`, Route `/hang`
// die Strategie `hello` sowie Ereignisse, Standort, Historie und Übersetzung über Routen
import {
  defineAddon,
  HttpError,
  reply,
  type AddonContext,
  type BatteryMode,
  type DeviceContext,
  type DeviceType,
  type Directive,
  type DiscoveredDevice,
  type HistoryImport,
  type MdnsService,
  type RouteRequest,
  type SettingValues,
  type Strategy,
  type TestResult,
  type TimerHandle,
  type VoltgateEvent,
} from "@voltgate/sdk/worker";

type Body = Record<string, unknown>;

/** Empfangene Ereignisse (Route `GET /events`); `POST /events/subscribe` ersetzt das Abonnement */
const received: VoltgateEvent[] = [];
let unsubscribe: (() => void) | null = null;

function subscribe(ctx: AddonContext, pattern: string): void {
  unsubscribe?.();
  unsubscribe = ctx.events.on(pattern, (event) => void received.push(event));
}

async function increment(ctx: AddonContext): Promise<number> {
  const counter = ((await ctx.kv.get<number>("counter")) ?? 0) + 1;
  await ctx.kv.set("counter", counter);
  return counter;
}

/** Was beim Worker ankam (Routen `PUT`, `PATCH` und `DELETE /items/:id`) */
const echo = (request: RouteRequest) => ({
  method: request.method,
  id: request.params.id,
  body: request.body ?? null,
});

/** Gerät `hello-switch`: merkt sich den Zustand, meldet ihn sofort und alle 5 s */
const helloSwitch: DeviceType = {
  create(ctx) {
    let on = false;
    let timer: TimerHandle | null = null;
    const report = () => ctx.publish("switch@1", { on });
    return {
      start: () => {
        report();
        timer = ctx.clock.setInterval(report, 5000);
      },
      stop: () => timer?.cancel(),
      command: (_capability, _name, args) => {
        on = args.on === true;
        report();
      },
    };
  },
};

/** Wirksame Capabilities je Gerät aus `device.configure` (Route `GET /plug/:id`) */
const configured = new Map<string, readonly string[]>();

/** Feste Kennung von `hello-plug` (Seriennummer) */
const PLUG_IDENTITY = "HELLO-PLUG-0001";

/** Was `hello-plug` im Test meldet: nach den Feldern `switch` und `meter`, Modell „Hello Plug“ */
function plugTest(config: SettingValues): TestResult {
  const answer = config.answer;
  const provides = [
    ...(config.switch === true ? ["switch@1"] : []),
    ...(config.meter === true ? ["meter.power@1"] : []),
    ...(answer === "foreign" ? ["battery@1"] : []),
  ];
  const model = answer === "long-model" ? "Hello Plug ".padEnd(81, "x") : "Hello Plug";
  const message = { key: "hello-worker.test.ok" };
  return { ok: true, message, provides, model, identity: PLUG_IDENTITY };
}

/**
 * Meldung von `hello-plug`: nur, was `ctx.provides` erlaubt; Schalter und 100 W bei „an“. Die
 * Kennung geht mit jeder Meldung mit (das SDK sendet sie nur einmal)
 */
function reportPlug(ctx: DeviceContext, on: boolean): void {
  ctx.identity(PLUG_IDENTITY);
  if (ctx.provides.includes("switch@1")) ctx.publish("switch@1", { on });
  if (ctx.provides.includes("meter.power@1"))
    ctx.publish("meter.power@1", { power: on ? 100 : 0, energyImport: 0 });
}

/** Gerät `hello-plug` (Meldungen über `reportPlug`) */
const helloPlug: DeviceType = {
  create(ctx, config) {
    let on = false;
    const report = () => reportPlug(ctx, on);
    return {
      start: () => {
        configured.set(ctx.id, ctx.provides);
        report();
      },
      stop: () => void configured.delete(ctx.id),
      command: (_capability, _name, args) => {
        on = args.on === true;
        report();
      },
      // Im Test ist `ctx.identity` ein No-op (Prüfung im Worker-Harness)
      test: () => {
        report();
        return plugTest(config);
      },
    };
  },
};

/** Strategie-Fixture: Vorgaben nach der Config des Ziels, gültig 1 min; `stall` antwortet nie */
const hello: Strategy = {
  evaluate(_image, targets, now) {
    if (targets.some((target) => target.config.stall === true)) return new Promise(() => undefined);
    return targets.map((target): Directive => {
      const until = now + 60_000;
      const reason = { key: "hello-worker.strategy.reason" };
      if (target.type === "storage") {
        const mode = String(target.config.mode) as BatteryMode;
        return { target: target.node, kind: "battery-mode", value: mode, until, reason };
      }
      const kind = String(target.config.action) as Directive["kind"];
      const value = kind === "min-power" ? Number(target.config.value) : undefined;
      return {
        target: target.node,
        kind,
        ...(value === undefined ? {} : { value }),
        until,
        reason,
      };
    });
  },
};

/** Discovery-Fixture: `_hello._tcp` mit TXT `kind=switch` ist ein `hello-switch` */
function identify(service: MdnsService): DiscoveredDevice | null {
  const host = service.addresses[0];
  if (service.txt.kind !== "switch" || !host) return null;
  const details = { port: service.port };
  return { type: "hello-switch", name: service.name, host, config: { host }, details };
}

export default defineAddon({
  devices: { "hello-switch": helloSwitch, "hello-plug": helloPlug },
  strategies: { hello },
  discover: { identify },
  start(ctx) {
    if (ctx.settings.get("mode") === "crash")
      throw new Error("crash requested by setting mode=crash");
    ctx.onUpload((file) => void ctx.kv.set("lastUpload", { name: file.name, size: file.size }));
    ctx.settings.onChange((values) =>
      ctx.logger.info("settings changed", { greeting: String(values.greeting) }),
    );
    ctx.logger.info("hello worker started", { greeting: String(ctx.settings.get("greeting")) });
  },
  routes: {
    "GET /greeting": {
      scope: "read",
      handler: (_request, ctx) => ({ greeting: ctx.settings.get("greeting") }),
    },
    "GET /counter": {
      scope: "read",
      handler: async (_request, ctx) => ({ counter: (await ctx.kv.get("counter")) ?? 0 }),
    },
    "POST /counter": {
      scope: "control",
      handler: async (_request, ctx) => reply(201, { counter: await increment(ctx) }),
    },
    "GET /items/:id": {
      scope: "read",
      handler: (request) => ({ id: request.params.id, query: request.query }),
    },
    // Schreibende Methoden neben POST (Test des Routen-Proxys)
    "PUT /items/:id": { scope: "admin", handler: echo },
    "PATCH /items/:id": { scope: "control", handler: echo },
    "DELETE /items/:id": { scope: "admin", handler: echo },
    "POST /events/subscribe": {
      scope: "admin",
      handler: (request, ctx) => (subscribe(ctx, String((request.body as Body).pattern)), {}),
    },
    "GET /events": { scope: "read", handler: () => ({ events: received }) },
    "POST /events/emit": {
      scope: "admin",
      handler: async (request, ctx) => {
        const body = request.body as Body;
        const assets = Array.isArray(body.assets) ? body.assets.map(String) : undefined;
        const options = assets && { assets };
        const text = { key: String(body.key) };
        await ctx.events.emit(String(body.name), text, { from: "hello" }, options);
        return {};
      },
    },
    // Zustell-Addon mit so vielen Kanälen (Tests der Benachrichtigungen)
    "POST /notifications": {
      scope: "admin",
      handler: async (request, ctx) => {
        await ctx.notifications.status(Number((request.body as Body).channels));
        return {};
      },
    },
    "GET /location": { scope: "read", handler: (_request, ctx) => ctx.location() },
    "GET /plug/:id": {
      scope: "read",
      handler: (request) => ({ provides: configured.get(request.params.id ?? "") ?? null }),
    },
    // Schreibende Route mit Stufe `read` (Test der Sperre nach einem Startpasswort)
    "POST /ping": { scope: "read", handler: () => ({ pong: true }) },
    // debug-Zeile des Workers (Test des Log-Levels zur Laufzeit)
    "POST /log-debug": {
      scope: "admin",
      handler: (_request, ctx) => (ctx.logger.child({ part: "child" }).debug("hello debug"), {}),
    },
    "GET /history": {
      scope: "read",
      handler: (request, ctx) =>
        ctx.history.query({
          ...{ key: "grid.power", resolution: "15m" },
          ...{ from: Number(request.query.from), to: Number(request.query.to) },
        }),
    },
    // Schreibt nur mit `permissions.history: "write"`; hello-worker hat sie nicht (Test der Prüfung)
    "POST /history/import": {
      scope: "admin",
      handler: (request, ctx) => ctx.history.import(request.body as HistoryImport),
    },
    "GET /translate": {
      scope: "read",
      handler: async (request, ctx) => {
        const text = { key: String(request.query.key), params: { greeting: "Hallo" } };
        return { texts: await ctx.translate(String(request.query.lang), [text]) };
      },
    },
    "GET /upload": {
      scope: "read",
      handler: async (_request, ctx) => ({ last: (await ctx.kv.get("lastUpload")) ?? null }),
    },
    "GET /missing": {
      scope: "read",
      handler: () => {
        throw new HttpError(404, "item-missing", "No such item");
      },
    },
    "GET /fail": {
      scope: "read",
      handler: () => {
        throw new Error("unexpected failure");
      },
    },
    "POST /hang": {
      scope: "admin",
      handler: () => {
        for (;;) {
          // Endlosschleife: blockiert den Worker, bis der Watchdog ihn beendet
        }
      },
    },
  },
});
