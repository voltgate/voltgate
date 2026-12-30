import type { NotificationKind, NotificationMode } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import type { HostListener } from "../../src/addons/worker-host.js";
import type { AssetRecord } from "../../src/assets/asset-repo.js";
import type { StoredTarget } from "../../src/control/strategy-repo.js";
import { createLogger } from "../../src/logger.js";
import type { NotificationRuleRepo } from "../../src/notifications/rule-repo.js";
import { NotificationService, type NotificationAuth } from "../../src/notifications/service.js";

const ADMIN: NotificationAuth = { scope: "admin", switchable: "all", user: {}, actor: { by: "a" } };
const USER: NotificationAuth = { scope: "read", switchable: [], user: {}, actor: { by: "anna" } };

const asset = (id: string, fn: AssetRecord["function"], device = id): AssetRecord => ({
  ...{ id, device, function: fn, name: id, icon: null, room: null, circuit: null },
  ...{ switchable: false, settings: {}, sort: 1, created: 1 },
});

const PROVIDES = new Map([
  ["washer", ["switch@1", "meter.power@1"]],
  ["meter", ["meter.power@1"]],
  ["wallbox", ["charger@1", "meter.power@1"]],
  ["lamp", ["switch@1"]],
  ["ess", ["battery@1", "meter.power@1"]],
]);

function setup() {
  const assets = [
    ...["washer", "meter", "wallbox", "lamp"].map((id) => asset(id, "consumer")),
    ...[asset("ess", "storage"), asset("pv", "producer", "ess"), asset("ntfy", "service")],
  ];
  const stored = new Map<string, Parameters<NotificationRuleRepo["save"]>[0]>();
  const targets: StoredTarget[] = [];
  const topics: (string | null)[] = [];
  const hosts: HostListener[] = [];
  const planListeners: ((node: string | null) => void)[] = [];
  const lines: string[] = [];
  const sink = { out: (l: string) => void lines.push(l), err: (l: string) => void lines.push(l) };
  const service = new NotificationService({
    rules: {
      find: (id: string) => stored.get(id),
      save: (entry: Parameters<NotificationRuleRepo["save"]>[0]) =>
        void stored.set(entry.asset, entry),
    } as unknown as NotificationRuleRepo,
    assets: { find: (id) => assets.find((each) => each.id === id) },
    devices: { providesMap: () => new Map(PROVIDES) },
    strategies: {
      repo: { list: () => targets },
      onChanged: (listener) => (planListeners.push(listener), () => undefined),
    },
    host: { listen: (listener) => (hosts.push(listener), () => undefined) },
    events: {
      register: () => undefined,
      publish: (_topic, payload) => void topics.push((payload as { asset: string | null }).asset),
    },
    logger: createLogger({ level: "info", now: () => 0, sink }),
  });
  const modes = (id: string) =>
    Object.fromEntries(service.read(id).rules.map(({ kind, mode }) => [kind, mode]));
  const set = (id: string, kind: NotificationKind, mode: NotificationMode) =>
    service.setMode(id, kind, mode, ADMIN);
  return { service, stored, targets, topics, hosts, planListeners, lines, modes, set };
}

describe("NotificationService: Regeln", () => {
  it("bietet Verbrauchern Gestartet, Fertig und Nicht erreichbar mit Vorgaben", () => {
    const { modes } = setup();
    for (const id of ["washer", "meter", "wallbox", "lamp"])
      expect(modes(id), id).toEqual({ started: "off", finished: "off", unreachable: "always" });
    for (const id of ["ess", "pv", "ntfy"])
      expect(modes(id), id).toEqual({ unreachable: "always" });
  });

  it("bietet „Ladeplan verfehlt“ nur mit aktivem Ladeplan", () => {
    const { service, targets, modes, set, planListeners, topics } = setup();
    const plan = { addon: "strategy-plan", strategy: "plan", node: "wallbox", config: {} };
    targets.push({ ...plan, enabled: false });
    expect(modes("wallbox")).not.toHaveProperty("planMissed");
    expect(() => set("wallbox", "planMissed", "off")).toThrow(
      expect.objectContaining({ status: 422, code: "notification-kind-invalid" }),
    );
    targets[0].enabled = true;
    expect(modes("wallbox").planMissed).toBe("always");
    expect(modes("washer")).not.toHaveProperty("planMissed");
    planListeners.forEach((listener) => listener("wallbox"));
    expect(topics).toEqual(["wallbox"]);
    expect(service.decide("strategy-plan.plan.missed", ["wallbox"])).toBe(true);
  });

  it("nennt die Erkennung je Art und ob das Gerät läuft", () => {
    const { service } = setup();
    expect(service.read("washer").run).toEqual({ source: "power", threshold: 10, delay: 5 });
    expect(service.read("wallbox").run).toMatchObject({ source: "charger", delay: 5 });
    expect(service.read("lamp").run).toBeNull();
    expect(service.read("ess").run).toBeNull();
    expect(service.read("washer").running).toBe(false);
    service.setRuns({ isRunning: (id) => id === "washer" });
    expect(service.read("washer").running).toBe(true);
  });

  it("speichert Schwelle und Wartezeit, bei der Wallbox nur die Wartezeit", () => {
    const { service, stored, topics, lines } = setup();
    service.setMode("washer", "finished", "once", ADMIN);
    const saved = service.setRun("washer", { threshold: 4, delay: 12 }, ADMIN);
    expect(saved.run).toEqual({ source: "power", threshold: 4, delay: 12 });
    expect(service.runSettings("washer")).toEqual({ threshold: 4, delay: 12 });
    expect(stored.get("washer")?.rules).toEqual({ finished: "once" });
    expect(topics).toEqual(["washer", "washer"]);
    expect(lines.join("\n")).toContain(
      'msg="consumer run settings changed" asset=washer threshold=4 delay=12 by=a',
    );
    service.setRun("wallbox", { threshold: 4, delay: 3 }, ADMIN);
    expect(service.runSettings("wallbox")).toEqual({ threshold: 10, delay: 3 });
    for (const id of ["lamp", "ess"])
      expect(() => service.setRun(id, { threshold: 4, delay: 3 }, ADMIN), id).toThrow(
        expect.objectContaining({ code: "notification-kind-invalid" }),
      );
  });

  it("prüft Gerät, Recht und Meldung in dieser Reihenfolge", () => {
    const { service, lines } = setup();
    const fails = (id: string, kind: NotificationKind, auth: NotificationAuth, status: number) =>
      expect(() => service.setMode(id, kind, "off", auth)).toThrow(
        expect.objectContaining({ status }),
      );
    fails("missing", "finished", ADMIN, 404);
    fails("washer", "unreachable", USER, 403);
    fails("ess", "finished", USER, 422);
    service.setMode("washer", "finished", "always", USER);
    expect(lines.join("\n")).toContain(
      'msg="notification rule changed" asset=washer kind=finished mode=always by=anna',
    );
  });
});

describe("NotificationService: Entscheidung", () => {
  it("folgt der Regel des Geräts", () => {
    const { service, set } = setup();
    expect(service.decide("consumer.finished", ["washer"])).toBe(false);
    set("washer", "finished", "always");
    expect(service.decide("consumer.finished", ["washer"])).toBe(true);
    expect(service.decide("consumer.started", ["washer"])).toBe(false);
    expect(service.decide("device.unreachable", ["washer"])).toBe(true);
  });

  it("verbraucht „Nur einmal“ nur, wenn jemand zustellt", () => {
    const { service, set, modes, topics, lines } = setup();
    set("washer", "finished", "once");
    expect(service.decide("consumer.finished", ["washer"])).toBe(true);
    expect(modes("washer").finished).toBe("once");
    service.setChannels("notify", 0);
    expect(service.decide("consumer.finished", ["washer"])).toBe(true);
    expect(modes("washer").finished).toBe("once");
    service.setChannels("notify", 2);
    topics.length = 0;
    expect(service.decide("consumer.finished", ["washer"])).toBe(true);
    expect(modes("washer").finished).toBe("off");
    expect(topics).toEqual(["washer"]);
    expect(lines.join("\n")).toContain('msg="notification rule used" asset=washer kind=finished');
    expect(service.decide("consumer.finished", ["washer"])).toBe(false);
  });

  it("meldet eine Verbindung, sobald eines ihrer Geräte will, und verbraucht alle „Nur einmal“", () => {
    const { service, set, modes } = setup();
    service.setChannels("notify", 1);
    set("ess", "unreachable", "off");
    set("pv", "unreachable", "once");
    expect(service.decide("device.unreachable", ["ess", "pv"])).toBe(true);
    expect(modes("pv").unreachable).toBe("off");
    expect(service.decide("device.unreachable", ["ess", "pv"])).toBe(false);
    // Verbindung ohne Gerät
    expect(service.decide("device.unreachable", [])).toBe(true);
  });

  it("stellt Sitzungen nie zu und lässt allgemeine Ereignisse ohne Entscheidung", () => {
    const { service } = setup();
    expect(service.decide("session.started", ["washer"])).toBe(false);
    expect(service.decide("session.ended", ["washer"])).toBe(false);
    for (const event of ["control.paused", "update.available", "addon.failed", "tibber.price.low"])
      expect(service.decide(event, ["washer"]), event).toBeUndefined();
  });
});

describe("NotificationService: Zustellung", () => {
  const failed = { state: "failed", error: "x", restarts: 1, nextRetryAt: null } as const;

  it("meldet missing, no-channel und ready und veröffentlicht nur Wechsel", () => {
    const { service, topics, hosts } = setup();
    expect(service.delivery()).toBe("missing");
    service.setChannels("notify", 0);
    expect(service.delivery()).toBe("no-channel");
    service.setChannels("notify", 1);
    service.setChannels("notify", 3);
    expect(service.delivery()).toBe("ready");
    expect(topics).toEqual([null, null]);
    hosts.forEach((listener) => listener.status?.("other", failed));
    expect(service.delivery()).toBe("ready");
    hosts.forEach((listener) => listener.status?.("notify", failed));
    expect(service.delivery()).toBe("missing");
    expect(topics).toEqual([null, null, null]);
  });
});
