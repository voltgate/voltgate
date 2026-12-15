import type { Directive, SiteNode, StrategyDef } from "@voltgate/sdk/schema";
import { FakeClock } from "@voltgate/sdk/testing";
import { describe, expect, it } from "vitest";
import { openDatabase } from "../../src/db/database.js";
import { migrate } from "../../src/db/migrate.js";
import { VOLTGATE_MIGRATIONS } from "../../src/db/migrations/voltgate/index.js";
import { SettingsRepo } from "../../src/db/settings-repo.js";
import { buildImage } from "../../src/control/process-image.js";
import { StrategyRepo } from "../../src/control/strategy-repo.js";
import { StrategyService, type CollectInput } from "../../src/control/strategies.js";
import { readTarget, saveTarget } from "../../src/control/strategy-targets.js";
import { createLogger } from "../../src/logger.js";

const node = (id: string, type: SiteNode["type"], capability?: string): SiteNode => ({
  ...{ id, type, name: id, parent: type === "grid" ? null : "netz", settings: {} },
  ...(capability ? { device: id, capability } : {}),
});

const NODES = [
  node("netz", "grid", "meter.power@1"),
  node("heizstab", "consumer", "switch@1"),
  node("pumpe", "consumer", "switch@1"),
  node("speicher", "storage", "battery@1"),
];

const DEF = (id: string): StrategyDef => ({
  id,
  name: `${id}.name`,
  uses: ["switch@1"],
  targets: ["consumer"],
  config: {
    consumer: {
      fields: [
        { type: "number", key: "limit", label: "x.limit", default: 15 },
        { type: "nodeRef", key: "partner", label: "x.partner", nodeType: "consumer" },
      ],
    },
  },
});

/** Addon mit einer Strategie; `answer` liefert die Antwort auf `strategy.evaluate` */
interface FakeAddon {
  id: string;
  enabled: boolean;
  running: boolean;
  strategies: StrategyDef[];
  answer: (params: { targets: unknown[] }) => Promise<unknown>;
}

function setup(addons: FakeAddon[]) {
  const clock = new FakeClock();
  const db = openDatabase(":memory:");
  migrate(db, VOLTGATE_MIGRATIONS);
  const logs: string[] = [];
  const logger = createLogger({
    level: "info",
    now: () => clock.now(),
    sink: { out: (l) => void logs.push(l), err: (l) => void logs.push(l) },
  });
  const repo = new StrategyRepo(db, new SettingsRepo(db));
  const store = {
    list: () =>
      addons.map((a) => ({ enabled: a.enabled, manifest: { id: a.id, strategies: a.strategies } })),
  };
  const host = {
    isRunning: (id: string) => addons.find((a) => a.id === id)?.running ?? false,
    call: (id: string, _method: string, params: { targets: unknown[] }) =>
      addons.find((a) => a.id === id)!.answer(params),
  };
  const service = new StrategyService({
    addons: { store, host } as never,
    ...{ repo, clock, logger, timezone: () => "Europe/Berlin", siteWide: () => [] },
  });
  const input = (): CollectInput => ({
    nodes: NODES,
    image: buildImage(NODES, () => [], clock.now()),
    consumers: [],
    dryRun: true,
  });
  return { clock, service, repo, logs, input };
}

/** Startzeit der FakeClock */
const T0 = Date.UTC(2026, 0, 1);

const forceOn = (until: number, target = "heizstab"): Directive => ({
  target,
  kind: "force-on",
  until,
  reason: { key: "eins.reason.on" },
});

function addon(id: string, answer: FakeAddon["answer"]): FakeAddon {
  return { id, enabled: true, running: true, strategies: [DEF(id)], answer };
}

describe("StrategyService", () => {
  it("listet Strategien aktiver Addons in der gespeicherten Reihenfolge", () => {
    const off = { ...addon("drei", async () => ({ directives: [] })), enabled: false };
    const { service } = setup([
      addon("zwei", async () => ({})),
      addon("eins", async () => ({})),
      off,
    ]);
    expect(service.list(NODES).map((s) => [s.key, s.priority])).toEqual([
      ["eins/eins", 1],
      ["zwei/zwei", 2],
    ]);
    service.setOrder(["zwei/zwei", "eins/eins"]);
    expect(service.list(NODES).map((s) => s.key)).toEqual(["zwei/zwei", "eins/eins"]);
    expect(() => service.setOrder(["drei/drei"])).toThrow(/not found/);
  });

  it("gibt nur aktiven Zielen eine Config mit Defaults und arbitriert nach Priorität", async () => {
    const seen: unknown[] = [];
    const eins = addon("eins", async (params) => {
      seen.push(params.targets);
      return { directives: [forceOn(T0 + 10_000)] };
    });
    const zwei = addon("zwei", async () => ({
      directives: [
        { ...forceOn(T0 + 10_000), kind: "force-off", reason: { key: "zwei.reason.off" } },
      ],
    }));
    const { service, repo, input } = setup([eins, zwei]);
    for (const a of ["eins", "zwei"])
      repo.save({ addon: a, strategy: a, node: "heizstab", enabled: true, config: {} });
    repo.save({ addon: "eins", strategy: "eins", node: "pumpe", enabled: false, config: {} });
    expect((await service.collect(input())).map((d) => [d.addon, d.kind])).toEqual([
      ["eins", "force-on"],
    ]);
    expect(seen[0]).toEqual([{ node: "heizstab", type: "consumer", config: { limit: 15 } }]);
    service.setOrder(["zwei/zwei", "eins/eins"]);
    expect((await service.collect(input())).map((d) => [d.addon, d.kind])).toEqual([
      ["zwei", "force-off"],
    ]);
  });

  it("Timeout: die Vorgaben der Strategie verfallen, die anderen gelten, Warnung im Log", async () => {
    const stall = addon("eins", () => new Promise(() => undefined));
    const ok = addon("zwei", async () => ({
      directives: [{ ...forceOn(T0 + 10_000, "pumpe"), reason: { key: "zwei.reason.on" } }],
    }));
    const { service, repo, clock, logs, input } = setup([stall, ok]);
    repo.save({ addon: "eins", strategy: "eins", node: "heizstab", enabled: true, config: {} });
    repo.save({ addon: "zwei", strategy: "zwei", node: "pumpe", enabled: true, config: {} });
    const pending = service.collect(input());
    await clock.advanceAsync(2000);
    expect((await pending).map((d) => d.target)).toEqual(["pumpe"]);
    expect(logs.join("")).toMatch(/msg="strategy failed" strategy=eins\/eins error="timed out/);
  });

  it("verwirft ungültige Vorgaben (einmal geloggt) und nimmt die gültigen", async () => {
    const eins = addon("eins", async () => ({
      directives: [forceOn(T0), forceOn(T0 + 10_000), forceOn(T0 + 10_000, "speicher")],
    }));
    const { service, repo, logs, input } = setup([eins]);
    repo.save({ addon: "eins", strategy: "eins", node: "heizstab", enabled: true, config: {} });
    await service.collect(input());
    expect(await service.collect(input())).toHaveLength(1);
    const rejected = logs.filter((l) => l.includes("directive rejected"));
    expect(rejected).toHaveLength(2);
    expect(rejected.join("")).toMatch(/until is not in the future/);
    expect(rejected.join("")).toMatch(/speicher is not a target/);
  });

  it("fragt nicht laufende Addons nicht", async () => {
    let calls = 0;
    const down = { ...addon("eins", async () => (calls++, { directives: [] })), running: false };
    const { service, repo, input } = setup([down]);
    repo.save({ addon: "eins", strategy: "eins", node: "heizstab", enabled: true, config: {} });
    expect(await service.collect(input())).toEqual([]);
    expect(calls).toBe(0);
  });

  it("Config pro Ziel: Art des Knotens, Schema und nodeRef werden geprüft", () => {
    const { service } = setup([addon("eins", async () => ({}))]);
    const ids = { addon: "eins", id: "eins", node: "heizstab" };
    expect(readTarget(service, ids, NODES)).toMatchObject({
      enabled: false,
      config: { limit: 15 },
    });
    const saved = saveTarget(service, ids, { enabled: true, config: { partner: "pumpe" } }, NODES);
    expect(saved).toMatchObject({ enabled: true, config: { limit: 15, partner: "pumpe" } });
    const bad = { enabled: true, config: { limit: "x", partner: "speicher" } };
    expect(() => saveTarget(service, ids, bad as never, NODES)).toThrow(
      expect.objectContaining({
        code: "settings-invalid",
        details: { fields: { limit: { code: "type" }, partner: { code: "option" } } },
      }),
    );
    const storage = { ...ids, node: "speicher" };
    expect(() => readTarget(service, storage, NODES)).toThrow(
      expect.objectContaining({ code: "strategy-target-invalid" }),
    );
    expect(() => readTarget(service, { ...ids, node: "fehlt" }, NODES)).toThrow(
      expect.objectContaining({ code: "node-not-found" }),
    );
  });
});
