import {
  OutlookStrategy,
  type Directive,
  type SiteNode,
  type StrategyDef,
} from "@voltgate/sdk/schema";
import { RpcError, schemaIssues } from "@voltgate/sdk/internal";
import { FakeClock } from "@voltgate/sdk/testing";
import { describe, expect, it } from "vitest";
import { openDatabase } from "../../src/db/database.js";
import { migrate } from "../../src/db/migrate.js";
import { VOLTGATE_MIGRATIONS } from "../../src/db/migrations/voltgate/index.js";
import { SettingsRepo } from "../../src/db/settings-repo.js";
import { buildImage } from "../../src/control/process-image.js";
import { StrategyRepo } from "../../src/control/strategy-repo.js";
import { StrategyService, type CollectInput } from "../../src/control/strategies.js";
import { draftTarget, StrategyTargetService } from "../../src/control/strategy-targets.js";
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
  /** Antwort auf `strategy.outlook`; fehlt sie, antwortet das Addon mit `unknown-method` */
  outlook?: (params: OutlookParams) => Promise<unknown>;
}

interface OutlookParams {
  strategy: string;
  target: { node: string };
  image: { ts: number };
  now: number;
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
    call: (id: string, method: string, params: never) => {
      const found = addons.find((a) => a.id === id)!;
      if (method === "strategy.evaluate") return found.answer(params);
      if (found.outlook) return found.outlook(params);
      return Promise.reject(new RpcError("unknown-method", `Unknown method ${method}`));
    },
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
  const site = { get: () => ({ nodes: NODES }) as never };
  const targets = new StrategyTargetService({ strategies: service, site, logger });
  return { clock, service, targets, repo, logs, input };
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
    const { targets } = setup([addon("eins", async () => ({}))]);
    const ids = { addon: "eins", id: "eins", node: "heizstab" };
    expect(targets.read(ids)).toMatchObject({
      enabled: false,
      config: { limit: 15 },
    });
    const saved = targets.save(ids, { enabled: true, config: { partner: "pumpe" } });
    expect(saved).toMatchObject({ enabled: true, config: { limit: 15, partner: "pumpe" } });
    const bad = { enabled: true, config: { limit: "x", partner: "speicher" } };
    expect(() => targets.save(ids, bad)).toThrow(
      expect.objectContaining({
        code: "settings-invalid",
        details: { fields: { limit: { code: "type" }, partner: { code: "option" } } },
      }),
    );
    const storage = { ...ids, node: "speicher" };
    expect(() => targets.read(storage)).toThrow(
      expect.objectContaining({ code: "strategy-target-invalid" }),
    );
    expect(() => targets.read({ ...ids, node: "fehlt" })).toThrow(
      expect.objectContaining({ code: "node-not-found" }),
    );
  });
});

describe("StrategyService.onChanged", () => {
  const ids = { addon: "eins", id: "eins", node: "heizstab" };

  function changedSetup() {
    const env = setup([addon("eins", async () => ({})), addon("zwei", async () => ({}))]);
    const changes: (string | null)[] = [];
    env.service.onChanged((node) => void changes.push(node));
    return { ...env, changes };
  }

  it("meldet den Knoten nach dem Speichern eines Ziels, mit Log samt Urheber", () => {
    const { targets, changes, logs } = changedSetup();
    targets.save(ids, { enabled: true, config: {} }, "anna");
    expect(changes).toEqual(["heizstab"]);
    const line =
      /msg="strategy target changed" strategy=eins\/eins node=heizstab enabled=true by=anna/;
    expect(logs.join("")).toMatch(line);
  });

  it("meldet null nach einer neuen Reihenfolge, wenn sie gespeichert ist", () => {
    const { service, changes } = changedSetup();
    const orders: string[][] = [];
    service.onChanged(() => void orders.push(service.list(NODES).map((s) => s.key)));
    service.setOrder(["zwei/zwei", "eins/eins"]);
    expect(changes).toEqual([null]);
    expect(orders).toEqual([["zwei/zwei", "eins/eins"]]);
  });

  it("meldet und loggt nichts nach einem Fehler", () => {
    const { service, targets, changes, logs } = changedSetup();
    expect(() => targets.save(ids, { enabled: true, config: { limit: "x" } })).toThrow();
    expect(() => targets.save({ ...ids, node: "fehlt" }, { enabled: true, config: {} })).toThrow();
    expect(() => service.setOrder(["drei/drei"])).toThrow();
    expect(changes).toEqual([]);
    expect(logs).toEqual([]);
  });
});

describe("StrategyService.outlook", () => {
  const H = 3_600_000;
  const slot = (start: number, end: number) => ({ start, end, kind: "force-on" });

  /** Zwei Strategien mit Ziel auf dem Heizstab, `eins` ohne `outlook` */
  function outlookSetup(zwei: FakeAddon["outlook"], others: FakeAddon[] = []) {
    const eins = addon("eins", async () => ({ directives: [] }));
    const env = setup([
      eins,
      { ...addon("zwei", async () => ({ directives: [] })), outlook: zwei },
      ...others,
    ]);
    for (const a of ["eins", "zwei", ...others.map((o) => o.id)])
      env.repo.save({ addon: a, strategy: a, node: "heizstab", enabled: true, config: {} });
    return env;
  }

  it("vor dem ersten Zyklus alle none, ohne Aufruf", async () => {
    let calls = 0;
    const { service } = outlookSetup(async () => (calls++, { slots: [], note: null }));
    const result = await service.outlook(NODES, "heizstab", T0);
    expect(result.map((s) => [s.key, s.state])).toEqual([
      ["eins/eins", "none"],
      ["zwei/zwei", "none"],
    ]);
    expect(calls).toBe(0);
  });

  it("Slots auf 24 h geschnitten und sortiert, Ziel und Abbild des letzten Zyklus, Reihenfolge", async () => {
    const seen: OutlookParams[] = [];
    const { service, input, logs, clock } = outlookSetup(async (params) => {
      seen.push(params);
      const slots = [
        slot(T0 + 30 * H, T0 + 31 * H),
        slot(T0 + 23 * H, T0 + 25 * H),
        slot(T0 - H, T0 + H),
      ];
      return {
        slots: [...slots, slot(T0 - 2 * H, T0 - H)],
        note: { key: "zwei.note", params: { limit: 20 } },
      };
    });
    await service.collect(input());
    clock.advance(5000);
    const result = await service.outlook(NODES, "heizstab", clock.now());
    const now = T0 + 5000;
    expect(result[1]).toEqual({
      ...{ key: "zwei/zwei", addon: "zwei", id: "zwei", name: "zwei.name", state: "ok" },
      slots: [slot(now, T0 + H), slot(T0 + 23 * H, now + 24 * H)],
      note: { key: "zwei.note", params: { limit: 20 } },
      deadline: null,
      storage: null,
    });
    expect(result[0]).toMatchObject({ key: "eins/eins", state: "none", storage: null });
    expect(seen[0]).toMatchObject({
      strategy: "zwei",
      target: { node: "heizstab" },
      image: { ts: T0 },
      now,
    });
    expect(logs.join("")).not.toMatch(/outlook/);
    service.setOrder(["zwei/zwei", "eins/eins"]);
    const reordered = await service.outlook(NODES, "heizstab", now);
    expect(reordered.map((s) => s.key)).toEqual(["zwei/zwei", "eins/eins"]);
    expect(await service.outlook(NODES, "pumpe", now)).toEqual([]);
  });

  it("Timeout: failed, Warn-Log höchstens einmal je Minute", async () => {
    const { service, input, clock, logs } = outlookSetup(() => new Promise(() => undefined));
    await service.collect(input());
    const failed = async () => {
      const pending = service.outlook(NODES, "heizstab", clock.now());
      await clock.advanceAsync(2000);
      return (await pending)[1];
    };
    expect(await failed()).toMatchObject({ state: "failed", slots: [], note: null });
    await failed();
    const count = () => logs.filter((l) => l.includes('msg="strategy outlook failed"')).length;
    expect(count()).toBe(1);
    expect(logs.join("")).toMatch(/strategy=zwei\/zwei node=heizstab error="timed out/);
    clock.advance(60_000);
    await failed();
    expect(count()).toBe(2);
  });

  it("ungültiges Ergebnis und fremder Hinweis: failed", async () => {
    for (const answer of [
      { slots: [{ start: 1, end: 2, kind: "boost" }], note: null },
      { slots: [], note: { key: "eins.note" } },
      null,
    ]) {
      const { service, input, logs } = outlookSetup(async () => answer);
      await service.collect(input());
      expect((await service.outlook(NODES, "heizstab", T0))[1]?.state).toBe("failed");
      expect(logs.join("")).toMatch(/strategy outlook failed/);
    }
  });

  it("Addon läuft nicht: failed ohne Aufruf", async () => {
    let calls = 0;
    const stopped = { ...addon("drei", async () => ({ directives: [] })), running: false };
    const { service, input } = outlookSetup(
      async () => (calls++, { slots: [], note: null }),
      [{ ...stopped, outlook: async () => (calls++, { slots: [], note: null }) }],
    );
    await service.collect(input());
    const result = await service.outlook(NODES, "heizstab", T0);
    expect(result.find((s) => s.addon === "drei")?.state).toBe("failed");
    expect(calls).toBe(1);
  });
});

describe("StrategyService.outlook: geplanter Ladestand", () => {
  const H = 3_600_000;
  const PLAN = {
    soc: [T0 - H, T0 + H, T0 + 30 * H].map((ts) => ({ ts, value: 50 })),
    ...{ reserveSoc: 10, chargePowerW: 4000, gridWh: 0, demandWh: 9000, pvWh: 0 },
    ...{ targetSoc: null, holdMs: 0, nextChargeAt: null },
  };

  /** Strategie `zwei` für Speicher und Verbraucher, antwortet für beide mit `storage` */
  async function storageSetup(storage: unknown) {
    const zwei = addon("zwei", async () => ({ directives: [] }));
    const env = setup([
      {
        ...zwei,
        strategies: zwei.strategies?.map((s) => ({ ...s, targets: ["consumer", "storage"] })),
        outlook: async () => ({ slots: [], note: null, ...(storage ? { storage } : {}) }),
      },
    ]);
    for (const node of ["heizstab", "speicher"])
      env.repo.save({ addon: "zwei", strategy: "zwei", node, enabled: true, config: {} });
    await env.service.collect(env.input());
    const ask = async (node: string) => (await env.service.outlook(NODES, node, T0))[0];
    return { ...env, ask };
  }

  it("Speicher bekommt die geschnittene Kurve, ein Verbraucher null", async () => {
    const { ask } = await storageSetup(PLAN);
    const soc = [T0, T0 + H, T0 + 24 * H].map((ts) => ({ ts, value: 50 }));
    const shown = await ask("speicher");
    expect(shown).toMatchObject({ state: "ok", storage: { ...PLAN, soc } });
    expect(schemaIssues(OutlookStrategy, shown)).toEqual([]);
    expect(await ask("heizstab")).toMatchObject({ state: "ok", storage: null });
  });

  it("ohne storage null, mit ungültigem failed samt Log", async () => {
    const without = await storageSetup(undefined);
    expect(await without.ask("speicher")).toMatchObject({ state: "ok", storage: null });
    const invalid = await storageSetup({ ...PLAN, reserveSoc: 120 });
    expect(await invalid.ask("speicher")).toMatchObject({ state: "failed", storage: null });
    expect(invalid.logs.join("")).toMatch(
      /strategy=zwei\/zwei node=speicher error="invalid outlook: storage/,
    );
  });
});

describe("StrategyService.preview", () => {
  /** `zwei` mit gespeichertem Ziel auf dem Heizstab, `eins` ohne; beide mit `outlook` */
  function previewSetup() {
    const seen: OutlookParams[] = [];
    const answer = async (params: OutlookParams) => {
      seen.push(params);
      return { slots: [], note: null, deadline: T0 + 7 * 3_600_000 };
    };
    const env = setup([
      { ...addon("eins", async () => ({ directives: [] })), outlook: answer },
      { ...addon("zwei", async () => ({ directives: [] })), outlook: answer },
    ]);
    env.repo.save({ addon: "zwei", strategy: "zwei", node: "heizstab", enabled: true, config: {} });
    const image = strategyImageAt(T0 - 1000);
    return { ...env, seen, image };
  }

  const ids = (strategy: string) => ({ addon: strategy, id: strategy, node: "heizstab" });

  it("Entwurf ersetzt das gespeicherte Ziel, mit Defaults; übergebenes Abbild, deadline", async () => {
    const { service, seen, image } = previewSetup();
    const draft = draftTarget(
      service,
      ids("zwei"),
      { enabled: true, config: { limit: 20 } },
      NODES,
    );
    expect(draft).toEqual({ node: "heizstab", type: "consumer", config: { limit: 20 } });
    const drafts = new Map([["zwei/zwei", draft]]);
    const result = await service.preview({
      nodes: NODES,
      node: "heizstab",
      now: T0,
      drafts,
      image,
    });
    expect(result).toEqual([
      expect.objectContaining({ key: "zwei/zwei", state: "ok", deadline: T0 + 7 * 3_600_000 }),
    ]);
    expect(seen).toEqual([
      expect.objectContaining({ target: draft, image: { ts: T0 - 1000 }, now: T0 }),
    ]);
  });

  it("enabled false blendet ein gespeichertes aus, ein Entwurf ohne gespeichertes Ziel erscheint", async () => {
    const { service, image } = previewSetup();
    const off = draftTarget(service, ids("zwei"), { enabled: false, config: {} }, NODES);
    expect(off).toBeNull();
    const on = draftTarget(service, ids("eins"), { enabled: true, config: {} }, NODES);
    const drafts = new Map([
      ["zwei/zwei", off],
      ["eins/eins", on],
    ]);
    const result = await service.preview({
      nodes: NODES,
      node: "heizstab",
      now: T0,
      drafts,
      image,
    });
    expect(result.map((each) => each.key)).toEqual(["eins/eins"]);
    expect(service.repo.get("zwei", "zwei", "heizstab")?.enabled).toBe(true);
  });

  it("ohne Abbild none; Entwurf geprüft wie beim Speichern", async () => {
    const { service } = previewSetup();
    const drafts = new Map();
    const result = await service.preview({
      nodes: NODES,
      node: "heizstab",
      now: T0,
      drafts,
      image: null,
    });
    expect(result).toEqual([expect.objectContaining({ key: "zwei/zwei", state: "none" })]);
    const bad = { enabled: true, config: { limit: "x" } };
    expect(() => draftTarget(service, ids("zwei"), bad, NODES)).toThrow(
      expect.objectContaining({ code: "settings-invalid" }),
    );
    expect(() => draftTarget(service, ids("weg"), { enabled: true, config: {} }, NODES)).toThrow(
      expect.objectContaining({ code: "strategy-not-found" }),
    );
    const storage = { ...ids("zwei"), node: "speicher" };
    expect(() => draftTarget(service, storage, { enabled: true, config: {} }, NODES)).toThrow(
      expect.objectContaining({ code: "strategy-target-invalid" }),
    );
  });
});

/** Minimales Abbild für `strategy.outlook` (nur `ts` wird geprüft) */
function strategyImageAt(ts: number) {
  return { ts } as never;
}
