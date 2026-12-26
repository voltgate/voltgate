// Verhalten der Regelung über viele Zyklen (→ ADR-028): Gezählt werden die Befehle je Gerät, damit
// Takten an einer Grenze auffällt, das ein einzelner Zyklus nicht zeigt.
import type { AppliedDirective, CommandBody } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import { Appliance, Charger, node, Plant, type FakeDevice, type PlantOptions } from "./plant.js";

const AMP = 230;

/** Netz → Kreis „keller“ (16 A) mit Grundlast und einer Pumpe (8 A ohne eigenen Zähler) */
function cellar(options: Options = {}) {
  const { metered = true, limit = { maxCurrent: 16 }, ...rest } = options;
  const pump = options.pump ?? new Appliance(8 * AMP);
  const second = options.second;
  const house = { base: 3 * AMP, pv: 0 };
  const load = () => (metered ? house.base : 0) + pump.power + (second?.power ?? 0);
  const devices = {
    zaehler: { values: () => ({ "meter.power@1/power": house.base + load() - house.pv }) },
    uv: { values: () => ({ "meter.power@1/power": load() }) },
    pumpe: pump,
    ...(second && { ofen: second }),
  };
  const consumer = (id: string) =>
    node(id, "consumer", "keller", { device: id, capability: "switch@1" });
  const meter = metered ? { device: "uv", capability: "meter.power@1" } : {};
  const nodes = [
    node("netz", "grid", null, { device: "zaehler", capability: "meter.power@1" }),
    node("keller", "circuit", "netz", { ...meter, settings: limit }),
    ...(second ? [consumer("ofen")] : []),
    consumer("pumpe"),
  ];
  const plant = new Plant({ nodes, devices, ...rest });
  plant.service.saveConsumerSettings("pumpe", PUMP);
  if (second) plant.service.saveConsumerSettings("ofen", { nominalPower: second.watts });
  return { plant, pump, house };
}

interface Options extends Partial<Pick<PlantOptions, "db" | "clock">> {
  metered?: boolean;
  limit?: { maxCurrent?: number; maxPower?: number };
  pump?: Appliance;
  second?: Appliance;
}

const PUMP = { nominalPower: 8 * AMP, onDelay: 0 };

describe("Stromkreisgrenze über mehrere Zyklen", () => {
  for (const metered of [true, false]) {
    const kind = metered ? "mit Zähler" : "ohne Zähler";

    it(`Modus „An“, Kreis ${kind}: ein Befehl in 60 Zyklen`, async () => {
      const { plant } = cellar({ metered });
      plant.service.setMode("pumpe", "on");
      await plant.warmUp();
      await plant.run(60);
      expect(plant.switches("pumpe").map(([, on]) => on)).toEqual([true]);
    });

    it(`Smart, Kreis ${kind}: ein Befehl in 60 Zyklen, auch unter dem doppelten Bedarf`, async () => {
      const { plant, house } = cellar({ metered });
      const base = metered ? 2 * house.base : house.base;
      house.pv = base + 2500;
      await plant.warmUp();
      await plant.run(60);
      expect(plant.switches("pumpe").map(([, on]) => on)).toEqual([true]);
    });
  }

  it("Kreis ohne Zähler: ein zweiter Verbraucher, der nicht mehr passt, bleibt aus", async () => {
    const second = new Appliance(9 * AMP);
    const { plant } = cellar({ metered: false, second });
    plant.service.setMode("ofen", "on");
    plant.service.setMode("pumpe", "on");
    await plant.warmUp();
    await plant.run(60);
    expect(plant.switches("ofen").map(([, on]) => on)).toEqual([true]);
    expect(plant.switches("pumpe")).toEqual([]);
    expect(plant.reasonOf("pumpe")).toBe("circuitLimit");
  });

  for (const [minOffTime, wait] of [
    [0, 300],
    [600, 600],
  ]) {
    it(`Grenze kurz überschritten: „aus“, mit minOffTime ${minOffTime} nach ${wait} s wieder „an“`, async () => {
      const { plant, house } = cellar();
      plant.service.saveConsumerSettings("pumpe", { ...PUMP, minOffTime });
      plant.service.setMode("pumpe", "on");
      await plant.warmUp();
      await plant.run(5);
      house.base = 10 * AMP;
      const over = plant.clock.now();
      await plant.run(1);
      house.base = 3 * AMP;
      await plant.run(2);
      expect(plant.reasonOf("pumpe")).toBe("circuitLimitHold");
      await plant.run(70);
      const after = plant.switches("pumpe", over).filter(([at]) => at >= 0);
      expect(after).toEqual([
        [0, false],
        [wait, true],
      ]);
    });
  }

  it("Smart wartet nach einer Abschaltung an der Grenze ebenso 5 min", async () => {
    const { plant, house } = cellar();
    house.pv = 5000;
    await plant.warmUp();
    await plant.run(5);
    house.base = 10 * AMP;
    house.pv = 10_000;
    const over = plant.clock.now();
    await plant.run(1);
    house.base = 3 * AMP;
    await plant.run(60);
    expect(plant.switches("pumpe", over).filter(([at]) => at >= 0)).toEqual([
      [0, false],
      [300, true],
    ]);
  });

  it("die Sperre übersteht einen Neustart", async () => {
    const first = cellar();
    first.plant.service.setMode("pumpe", "on");
    await first.plant.warmUp();
    await first.plant.run(3);
    first.house.base = 10 * AMP;
    const over = first.plant.clock.now();
    await first.plant.run(2);
    const { db, clock } = first.plant;
    const second = cellar({ db, clock });
    await second.plant.run(40);
    expect(second.plant.switches("pumpe", over)).toEqual([[300, true]]);
  });

  for (const standby of [0, 1]) {
    it(`zu niedrige Nennleistung, ${standby} W Standby: höchstens ein „aus“, kein erneutes „an“`, async () => {
      const pump = new Appliance(3000, { metered: true, standby });
      const { plant } = cellar({ pump, limit: { maxPower: 2000 } });
      plant.service.saveConsumerSettings("pumpe", { ...PUMP, nominalPower: 1000 });
      plant.service.setMode("pumpe", "on");
      await plant.warmUp();
      await plant.run(90);
      expect(plant.switches("pumpe").map(([, on]) => on)).toEqual([true, false]);
    });
  }

  it("Messwert fällt aus: erst der letzte Wert, dann der Bedarf, keine Abschaltung", async () => {
    const pump = new Appliance(6 * AMP, { metered: true });
    const { plant } = cellar({ pump });
    plant.service.setMode("pumpe", "on");
    await plant.warmUp();
    await plant.run(5);
    pump.meterLost = { quality: "stale", ts: plant.clock.now(), value: pump.power };
    await plant.run(30);
    expect(plant.switches("pumpe").map(([, on]) => on)).toEqual([true]);
  });

  it("Schattenbetrieb: kein Abzug für Verbraucher, die nur in der Simulation laufen", async () => {
    const { plant, house } = cellar();
    plant.service.saveSettings({ dryRun: true, reserve: 0 });
    plant.service.setMode("pumpe", "on");
    await plant.warmUp();
    await plant.run(3);
    expect(plant.service.consumers().consumers[0]?.on).toBe(true);
    // 10 A Grundlast + 8 A Bedarf > 16 A; mit Abzug (−8 A) sähe der Kreis frei aus
    house.base = 10 * AMP;
    await plant.run(1);
    expect(plant.service.consumers().consumers[0]?.on).toBe(false);
    expect(plant.reasonOf("pumpe")).toBe("circuitLimit");
    expect(plant.sent).toEqual([]);
  });
});

describe("Netzanschluss ohne Phasenströme über mehrere Zyklen", () => {
  it("Grenze 35 A, Haus 3000 W: die Wallbox lädt dauerhaft mit 16 A", async () => {
    const box = new Charger();
    const devices = {
      zaehler: { values: () => ({ "meter.power@1/power": 3000 + box.power }) },
      wallbox: box,
    };
    const nodes = [
      node("netz", "grid", null, {
        ...{ device: "zaehler", capability: "meter.power@1", settings: { maxCurrent: 35 } },
      }),
      node("wallbox", "consumer", "netz", { device: "wallbox", capability: "charger@1" }),
    ];
    const plant = new Plant({ nodes, devices });
    plant.service.setMode("wallbox", "on");
    await plant.warmUp();
    await plant.run(60);
    expect(plant.sent.map(({ body }) => [body.name, Object.values(body.args)[0]])).toEqual([
      ["setCurrent", 16],
      ["enable", true],
    ]);
  });
});

describe("Speicher über mehrere Zyklen", () => {
  /** Speicher ohne Leistung, der seinen Modus übernimmt; dazu eine Steckdose ohne eigenen Zähler */
  function storagePlant(holdWhile: string[], strategies?: PlantOptions["strategies"]) {
    let mode: unknown = "normal";
    const plug = new Appliance(1000);
    const values = () => ({
      ...{ "battery@1/power": 0, "battery@1/soc": 60, "battery.control@1/mode": mode },
    });
    const devices = {
      zaehler: { values: () => ({ "meter.power@1/power": 500 + plug.power }) },
      akku: { values, command: (body: CommandBody) => void (mode = body.args.mode) },
      plug,
    };
    const nodes = [
      node("netz", "grid", null, { device: "zaehler", capability: "meter.power@1" }),
      node("akku", "storage", "netz", {
        ...{ device: "akku", capability: "battery@1", settings: { holdWhile } },
      }),
      node("plug", "consumer", "netz", { device: "plug", capability: "switch@1" }),
    ];
    const plant = new Plant({ nodes, devices, strategies });
    const modes = () =>
      plant.sent.filter(({ body }) => body.name === "setMode").map(({ body }) => body.args.mode);
    return { plant, modes };
  }

  it("unveränderte Vorgabe einer Strategie über 30 Zyklen: ein Befehl", async () => {
    const directive: AppliedDirective = {
      ...{ target: "akku", kind: "battery-mode", value: "charge", until: Number.MAX_SAFE_INTEGER },
      ...{ reason: { key: "x" }, addon: "test", strategy: "laden", name: "x" },
    };
    const { plant, modes } = storagePlant([], {
      collect: () => Promise.resolve([directive]),
      storageTargets: () => new Set(["akku"]),
    });
    await plant.warmUp();
    await plant.run(30);
    expect(modes()).toEqual(["charge"]);
  });

  it("„Halten, solange läuft“ mit Schalter ohne Messung: ein „hold“, danach ein „normal“", async () => {
    const { plant, modes } = storagePlant(["plug"]);
    plant.service.setMode("plug", "on");
    await plant.warmUp();
    await plant.run(30);
    expect(modes()).toEqual(["hold"]);
    plant.service.setMode("plug", "off");
    await plant.run(30);
    expect(modes()).toEqual(["hold", "normal"]);
  });
});

describe("Netzwert zu alt über mehrere Zyklen", () => {
  it("`good`, aber älter als 30 s: der Netzanschluss mit Grenze gilt als ohne Messung", async () => {
    const devices = {
      zaehler: { values: () => ({ "meter.power@1/power": 500 }) } as FakeDevice,
      plug: new Appliance(1000),
    };
    const nodes = [
      node("netz", "grid", null, {
        ...{ device: "zaehler", capability: "meter.power@1", settings: { maxCurrent: 35 } },
      }),
      node("plug", "consumer", "netz", { device: "plug", capability: "switch@1" }),
    ];
    const plant = new Plant({ nodes, devices });
    plant.service.saveConsumerSettings("plug", { nominalPower: 1000, safeState: "on" });
    await plant.warmUp();
    devices.zaehler.meterLost = { quality: "good", ts: plant.clock.now(), value: 500 };
    await plant.run(20);
    expect(plant.service.pause()?.key).toBe("core.reason.gridStale");
    expect(plant.reasonOf("plug")).toBe("circuitUnmeasured");
    expect(plant.sent).toEqual([]);
  });
});
