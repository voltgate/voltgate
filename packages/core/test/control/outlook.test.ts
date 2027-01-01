import { HttpError } from "@voltgate/sdk/internal";
import type {
  Asset,
  ConsumerStatus,
  ImageConsumer,
  OutlookStrategy,
  OutlookSwitching,
  OutlookThreshold,
  StrategyImage,
} from "@voltgate/sdk/schema";
import { FakeClock } from "@voltgate/sdk/testing";
import { describe, expect, it } from "vitest";
import { OUTLOOK_CACHE_MS, OUTLOOK_SPAN_MS, OutlookService } from "../../src/control/outlook.js";
import type { PreviewInput } from "../../src/control/strategies.js";

const T0 = Date.UTC(2026, 0, 1);
const WAITING = { key: "core.reason.waitingSurplus", params: { available: 300, need: 1200 } };
const THRESHOLD: OutlookThreshold = { watts: 1200, need: 1500, sunShare: 80, basis: "nominal" };
const H = 3_600_000;
/** Eintrag „als ob erlaubt“ des Trockners */
const AS_IF: ImageConsumer = {
  ...{ id: "trockner", kind: "switch", priority: 1, mode: "smart" },
  ...{ on: false, power: 0, reachable: true, charger: null },
};
/** Abbild des letzten Zyklus: Trockner nur gemessen, Tarif und Prognose über 30 h */
const IMAGE = {
  ...{ ts: T0 - 1000, timezone: "Europe/Berlin", dryRun: false },
  nodes: [
    {
      id: "trockner",
      type: "consumer",
      name: "Trockner",
      parent: null,
      capability: "meter.power@1",
      readings: {},
    },
    {
      id: "speicher",
      type: "storage",
      name: "Speicher",
      parent: null,
      capability: "battery@1",
      readings: {},
    },
  ],
  consumers: [{ ...AS_IF, kind: "meter", on: null }],
  tariff: {
    slots: Array.from({ length: 30 }, (_, i) => ({
      ...{ start: T0 - H + i * H, end: T0 + i * H, value: 20 + i },
    })),
    currency: "EUR",
  },
  forecast: { slots: [{ start: T0 - H, end: T0 + 2 * H, value: 3000 }], remainingToday: null },
} satisfies StrategyImage;

/** Ausblick einer Strategie mit Ziel auf den genannten Geräten */
const strategy = (key: string, targets: string[]) => ({
  targets,
  outlook: {
    ...{ key, addon: key.split("/")[0], id: key.split("/")[1], name: `${key}.name` },
    ...{ state: "none" as const, slots: [], note: null },
  } satisfies OutlookStrategy,
});

interface Setup {
  functions?: Record<string, Asset["function"]>;
  switching?: Record<string, OutlookSwitching>;
  consumers?: Partial<ConsumerStatus>[];
  battery?: { mode: "normal" | "hold" | "charge"; reason: { key: string } } | null;
  strategies?: ReturnType<typeof strategy>[];
  asIf?: ImageConsumer;
  image?: StrategyImage | null;
}

function setup(options: Setup = {}) {
  const clock = new FakeClock(T0);
  const functions = options.functions ?? {
    trockner: "consumer",
    speicher: "storage",
    pv: "producer",
  };
  const assets = {
    get: (id: string) => {
      const fn = functions[id];
      if (!fn) throw new HttpError(404, "asset-not-found", `Device ${id} not found`, { id });
      return { id, function: fn } as Asset;
    },
    switching: (id: string) => options.switching?.[id] ?? "allowed",
  };
  const consumers = (options.consumers ?? [{ id: "trockner", mode: "smart", reason: WAITING }]).map(
    (c) => ({ manual: null, reason: null, ...c }) as ConsumerStatus,
  );
  const control = {
    consumers: () => ({ dryRun: false, consumers }),
    threshold: (id: string) => (id === "trockner" ? THRESHOLD : null),
    previewThreshold: (id: string) => (id === "trockner" ? THRESHOLD : null),
    previewConsumer: (id: string) => (id === "trockner" ? (options.asIf ?? AS_IF) : null),
    batteryDecision: () => options.battery ?? null,
  };
  const calls: { node: string; now: number }[] = [];
  const previews: PreviewInput[] = [];
  const list = options.strategies ?? [];
  const strategies = {
    outlook: async (_nodes: unknown, node: string, now: number) => {
      calls.push({ node, now });
      return list.filter((each) => each.targets.includes(node)).map((each) => each.outlook);
    },
    preview: async (input: PreviewInput) => {
      previews.push(input);
      return list.filter((each) => each.targets.includes(input.node)).map((each) => each.outlook);
    },
    image: () => (options.image === undefined ? null : options.image),
    find: (addon: string, id: string) => {
      if (addon !== "strategy-tariff") throw new HttpError(404, "strategy-not-found", "x");
      return { ref: { addon, id, name: `${addon}.name`, priority: 1 }, def: TARIFF_DEF };
    },
  };
  const site = { get: () => ({ nodes: NODES }) };
  return Object.assign(new OutlookService({ assets, control, strategies, site, clock }), {
    clock,
    calls,
    previews,
  });
}

const TARIFF_DEF = {
  ...{ id: "tariff", name: "strategy-tariff.strategy.name", uses: [], targets: ["consumer"] },
  config: {
    consumer: {
      fields: [{ type: "number", key: "priceLimit", label: "x", default: 15, max: 100 }],
    },
  },
} as never;

const NODES = [
  { id: "trockner", type: "consumer", name: "Trockner", parent: null, settings: {} },
  { id: "speicher", type: "storage", name: "Speicher", parent: null, settings: {} },
] as never[];

describe("OutlookService", () => {
  it("Verbraucher mit Erlaubnis: Modus, Begründung, Schwelle, 24 h ab jetzt", async () => {
    const outlook = await setup().outlook("trockner");
    expect(outlook).toEqual({
      ...{ asset: "trockner", function: "consumer", from: T0, to: T0 + OUTLOOK_SPAN_MS },
      ...{ switching: "allowed", mode: "smart", manual: null, reason: WAITING },
      ...{ threshold: THRESHOLD, battery: null, strategies: [] },
      ...{ prices: null, pv: null, power: 1500 },
    });
  });

  it("Preise und PV aus dem Abbild auf 24 h geschnitten, Leistung aus der Schwelle", async () => {
    const outlook = await setup({ image: IMAGE }).outlook("trockner");
    expect(outlook.prices?.currency).toBe("EUR");
    expect(outlook.prices?.slots).toHaveLength(24);
    expect(outlook.prices?.slots[0]).toEqual({ start: T0, end: T0 + H, value: 21 });
    expect(outlook.prices?.slots.at(-1)?.end).toBe(T0 + OUTLOOK_SPAN_MS);
    expect(outlook.pv).toEqual({ slots: [{ start: T0, end: T0 + 2 * H, value: 3000 }] });
    expect(outlook.power).toBe(1500);
    expect((await setup({ image: IMAGE }).outlook("speicher")).power).toBeNull();
    const charger = { phases: 3, minPower: 4140, maxPower: 11_040 };
    const asIf: ImageConsumer = { ...AS_IF, kind: "charger", charger };
    expect((await setup({ image: IMAGE, asIf }).outlook("trockner")).power).toBe(4140);
  });

  it("ohne Erlaubnis bzw. Schaltfunktion keine Schwelle und keine Strategien", async () => {
    const strategies = [strategy("strategy-tariff/tariff", ["trockner"])];
    for (const switching of ["not-allowed", "unsupported"] as const) {
      const outlook = await setup({ switching: { trockner: switching }, strategies }).outlook(
        "trockner",
      );
      expect(outlook).toMatchObject({ switching, threshold: null, strategies: [] });
    }
  });

  it("Handschaltung und Modus An gehen mit", async () => {
    const manual = { mode: "on" as const, since: T0, until: null };
    const outlook = await setup({
      consumers: [{ id: "trockner", mode: "on", manual, reason: { key: "core.reason.manual" } }],
    }).outlook("trockner");
    expect(outlook).toMatchObject({ mode: "on", manual, reason: { key: "core.reason.manual" } });
  });

  it("Speicher mit und ohne Entscheidung einer Strategie", async () => {
    const hold = { mode: "hold" as const, reason: { key: "core.reason.batteryHoldWhile" } };
    expect(await setup({ battery: hold }).outlook("speicher")).toMatchObject({
      ...{ function: "storage", mode: null, reason: null, threshold: null, battery: hold },
    });
    expect((await setup().outlook("speicher")).battery).toBeNull();
    const unsupported = await setup({ switching: { speicher: "unsupported" } }).outlook("speicher");
    expect(unsupported.switching).toBe("unsupported");
  });

  it("Speicher an einer Grenze: die Begründung erscheint im Ausblick", async () => {
    const key = "core.reason.batteryChargeLimited";
    const reason = { key, params: { circuit: "Netz", seconds: 240 } };
    const battery = { mode: "normal" as const, reason };
    expect((await setup({ battery }).outlook("speicher")).battery).toEqual(battery);
  });

  it("Strategien mit aktivem Ziel auf dem Gerät in ihrer Reihenfolge, Zustand none", async () => {
    const strategies = [
      strategy("strategy-plan/plan", ["trockner"]),
      strategy("strategy-battery/battery", ["speicher"]),
      strategy("strategy-tariff/tariff", ["trockner", "speicher"]),
    ];
    const outlook = await setup({ strategies }).outlook("trockner");
    expect(outlook.strategies).toEqual([
      {
        ...{ key: "strategy-plan/plan", addon: "strategy-plan", id: "plan" },
        ...{ name: "strategy-plan/plan.name", state: "none", slots: [], note: null },
      },
      expect.objectContaining({ key: "strategy-tariff/tariff", state: "none" }),
    ]);
  });

  it("Ausblick der Strategien 30 s je Gerät vorgehalten", async () => {
    const service = setup({ strategies: [strategy("strategy-tariff/tariff", ["trockner"])] });
    await service.outlook("trockner");
    service.clock.advance(OUTLOOK_CACHE_MS - 1);
    await service.outlook("trockner");
    expect(service.calls).toEqual([{ node: "trockner", now: T0 }]);
    service.clock.advance(1);
    await service.outlook("trockner");
    await service.outlook("speicher");
    expect(service.calls.map((call) => call.node)).toEqual(["trockner", "trockner", "speicher"]);
  });

  it("forget: nach dem Speichern eines Ziels ohne Wartezeit neu", async () => {
    const service = setup({ strategies: [strategy("strategy-tariff/tariff", ["trockner"])] });
    await service.outlook("trockner");
    service.forget("trockner");
    await service.outlook("trockner");
    expect(service.calls).toHaveLength(2);
  });

  it("forget(null): nach einer neuen Reihenfolge alle Geräte neu", async () => {
    const service = setup();
    for (const id of ["trockner", "speicher"]) await service.outlook(id);
    service.forget(null);
    for (const id of ["trockner", "speicher"]) await service.outlook(id);
    expect(service.calls).toHaveLength(4);
  });

  it.each([null, "trockner"])(
    "eine Antwort, die forget(%s) überholt, kommt nicht in den Cache",
    async (id) => {
      const service = setup();
      const pending = service.outlook("trockner");
      service.forget(id);
      await pending;
      await service.outlook("trockner");
      expect(service.calls).toHaveLength(2);
      await service.outlook("trockner");
      expect(service.calls).toHaveLength(2);
    },
  );

  it("404 für unbekannte, 422 outlook-unsupported für andere Funktionen", async () => {
    const service = setup();
    await expect(service.outlook("weg")).rejects.toMatchObject({ code: "asset-not-found" });
    await expect(service.outlook("pv")).rejects.toMatchObject({
      ...{ status: 422, code: "outlook-unsupported" },
    });
  });
});

describe("OutlookService.preview", () => {
  it("ohne Erlaubnis mit Strategien, ohne Cache; Abbild mit dem Eintrag „als ob erlaubt“", async () => {
    const strategies = [strategy("strategy-tariff/tariff", ["trockner"])];
    const service = setup({ switching: { trockner: "not-allowed" }, strategies, image: IMAGE });
    const outlook = await service.preview("trockner", {});
    expect(outlook).toMatchObject({ switching: "not-allowed", threshold: null, power: 1500 });
    expect(outlook.strategies.map((each) => each.key)).toEqual(["strategy-tariff/tariff"]);
    await service.preview("trockner", {});
    expect(service.previews).toHaveLength(2);
    const image = service.previews[0]?.image;
    expect(image?.consumers).toEqual([AS_IF]);
    expect(image?.nodes[0]?.capability).toBe("switch@1");
    expect(image?.nodes[1]).toEqual(IMAGE.nodes[1]);
    // Das Abbild des Zyklus bleibt unverändert
    expect(IMAGE.consumers[0]?.kind).toBe("meter");
  });

  it("Entwürfe geprüft und mit Defaults, ausgeschaltet null", async () => {
    const service = setup({ image: IMAGE });
    await service.preview("trockner", {
      "strategy-tariff/tariff": { enabled: true, config: { priceLimit: 20 } },
    });
    expect([...service.previews[0].drafts]).toEqual([
      [
        "strategy-tariff/tariff",
        { node: "trockner", type: "consumer", config: { priceLimit: 20 } },
      ],
    ]);
    await service.preview("trockner", { "strategy-tariff/tariff": { enabled: false, config: {} } });
    expect(service.previews[1]?.drafts.get("strategy-tariff/tariff")).toBeNull();
    const bad = { "strategy-tariff/tariff": { enabled: true, config: { priceLimit: 500 } } };
    await expect(service.preview("trockner", bad)).rejects.toMatchObject({
      code: "settings-invalid",
    });
    for (const key of ["kaputt", "/tariff", "weg/x"])
      await expect(
        service.preview("trockner", { [key]: { enabled: true, config: {} } }),
      ).rejects.toMatchObject({ code: "strategy-not-found" });
  });

  it("Speicher: Abbild unverändert; vor dem ersten Zyklus ohne Abbild", async () => {
    const service = setup({ image: IMAGE });
    await service.preview("speicher", {});
    expect(service.previews[0]?.image).toBe(IMAGE);
    const empty = setup();
    await empty.preview("trockner", {});
    expect(empty.previews[0]?.image).toBeNull();
    await expect(empty.preview("pv", {})).rejects.toMatchObject({ code: "outlook-unsupported" });
  });
});
