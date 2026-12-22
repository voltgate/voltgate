import { HttpError } from "@voltgate/sdk/internal";
import type {
  Asset,
  ConsumerStatus,
  OutlookStrategy,
  OutlookSwitching,
  OutlookThreshold,
} from "@voltgate/sdk/schema";
import { FakeClock } from "@voltgate/sdk/testing";
import { describe, expect, it } from "vitest";
import { OUTLOOK_CACHE_MS, OUTLOOK_SPAN_MS, OutlookService } from "../../src/control/outlook.js";

const T0 = Date.UTC(2026, 0, 1);
const WAITING = { key: "core.reason.waitingSurplus", params: { available: 300, need: 1200 } };
const THRESHOLD: OutlookThreshold = { watts: 1200, need: 1500, sunShare: 80, basis: "nominal" };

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
    batteryDecision: () => options.battery ?? null,
  };
  const calls: { node: string; now: number }[] = [];
  const strategies = {
    outlook: async (_nodes: unknown, node: string, now: number) => {
      calls.push({ node, now });
      const list = options.strategies ?? [];
      return list.filter((each) => each.targets.includes(node)).map((each) => each.outlook);
    },
  };
  const site = { get: () => ({ nodes: [] }) };
  return Object.assign(new OutlookService({ assets, control, strategies, site, clock }), {
    clock,
    calls,
  });
}

describe("OutlookService", () => {
  it("Verbraucher mit Erlaubnis: Modus, Begründung, Schwelle, 24 h ab jetzt", async () => {
    const outlook = await setup().outlook("trockner");
    expect(outlook).toEqual({
      ...{ asset: "trockner", function: "consumer", from: T0, to: T0 + OUTLOOK_SPAN_MS },
      ...{ switching: "allowed", mode: "smart", manual: null, reason: WAITING },
      ...{ threshold: THRESHOLD, battery: null, strategies: [] },
    });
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
    const hold = { mode: "hold" as const, reason: { key: "strategy-battery.reason.hold" } };
    expect(await setup({ battery: hold }).outlook("speicher")).toMatchObject({
      ...{ function: "storage", mode: null, reason: null, threshold: null, battery: hold },
    });
    expect((await setup().outlook("speicher")).battery).toBeNull();
    const unsupported = await setup({ switching: { speicher: "unsupported" } }).outlook("speicher");
    expect(unsupported.switching).toBe("unsupported");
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

  it("404 für unbekannte, 422 outlook-unsupported für andere Funktionen", async () => {
    const service = setup();
    await expect(service.outlook("weg")).rejects.toMatchObject({ code: "asset-not-found" });
    await expect(service.outlook("pv")).rejects.toMatchObject({
      ...{ status: 422, code: "outlook-unsupported" },
    });
  });
});
