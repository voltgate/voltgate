// Verhalten der Regelung über viele Zyklen (→ ADR-028): Gezählt werden die Befehle je Gerät, damit
// Takten an einer Grenze auffällt, das ein einzelner Zyklus nicht zeigt.
import type { AppliedDirective, BatteryMode, CommandBody } from "@voltgate/sdk/schema";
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

type Resting = Partial<Pick<Charger, "plugged" | "full">>;

/**
 * Netzanschluss 25 A ohne Phasenströme, eine freigegebene Wallbox, die nicht lädt (Standard ohne
 * Auto), und ein Baum mit 5 W im Modus „An“, dessen Leistung nicht bekannt ist (unter der Lerngrenze)
 */
async function treePlant(options: { metered?: boolean; resting?: Resting } = {}) {
  const { metered = true, resting = { plugged: false } } = options;
  const box = new Charger({ metered });
  Object.assign(box, { enabled: true, current: 16, ...resting });
  const tree = new Appliance(5, { metered: true });
  const house = { base: 289 };
  const total = () => house.base + box.power + tree.power;
  const devices = {
    zaehler: { values: () => ({ "meter.power@1/power": total() }) },
    ...{ wallbox: box, baum: tree },
  };
  const grid = { device: "zaehler", capability: "meter.power@1", settings: { maxCurrent: 25 } };
  const nodes = [
    node("netz", "grid", null, grid),
    node("wallbox", "consumer", "netz", { device: "wallbox", capability: "charger@1" }),
    node("baum", "consumer", "netz", { device: "baum", capability: "switch@1" }),
  ];
  const plant = new Plant({ nodes, devices });
  plant.service.setMode("baum", "on");
  await plant.warmUp();
  await plant.run(3);
  const switches = () => plant.switches("baum").map(([, on]) => on);
  return { plant, box, tree, house, total, switches };
}

const RESTING: [string, Resting][] = [
  ["ohne Auto", { plugged: false }],
  ["mit vollem Auto", { full: true }],
];

describe("Netzanschluss 25 A, Wallbox lädt nicht, Baum mit unbekannter Leistung", () => {
  for (const [car, resting] of RESTING) {
    for (const metered of [true, false]) {
      const box = `Wallbox ${car}, ${metered ? "mit" : "ohne"} Leistungsmessung`;

      it(`${box}: belegt nichts, 2448 W im Haus schalten nichts ab`, async () => {
        const { plant, house, switches } = await treePlant({ metered, resting });
        house.base = 2448;
        await plant.run(70);
        expect(switches()).toEqual([true]);
      });

      it(`${box}: gibt keinen Spielraum frei, über 25 A geht der Baum aus`, async () => {
        const { plant, house, switches } = await treePlant({ metered, resting });
        house.base = 26 * AMP;
        await plant.run(1);
        expect(switches()).toEqual([true, false]);
      });
    }
  }

  it("volles Auto zieht noch 3000 W: Die gemessene Last bleibt belegt", async () => {
    const { plant, box, house, switches } = await treePlant({ resting: { full: true } });
    box.residual = 3000;
    // 3000 W dreiphasig sind 4,3 A, dazu 22 A im Haus
    house.base = 22 * AMP;
    await plant.run(1);
    expect(switches()).toEqual([true, false]);
  });

  it("Grenze 12 min überschritten: ein „aus“, ein „an“ erst, wenn sie wieder passt", async () => {
    const { plant, house } = await treePlant();
    house.base = 6000;
    const over = plant.clock.now();
    await plant.run(72);
    expect(plant.reasonOf("baum")).toBe("circuitLimit");
    house.base = 400;
    await plant.run(10);
    expect(plant.switches("baum", over).filter(([at]) => at >= 0)).toEqual([
      [0, false],
      [720, true],
    ]);
  });

  it.each(RESTING)("%s, dann lädt es: ab dem nächsten Zyklus unter 25 A", async (_car, resting) => {
    const { plant, box, house, total } = await treePlant({ resting });
    plant.service.setMode("wallbox", "on");
    house.base = 2448;
    await plant.run(2);
    Object.assign(box, { plugged: true, full: false, current: 16 });
    await plant.run(1);
    expect(box.power).toBeGreaterThan(0);
    for (let i = 0; i < 30; i++) {
      expect((total() - box.power) / AMP + box.current).toBeLessThanOrEqual(25);
      await plant.run(1);
    }
  });
});

/** Umschaltbare Wallbox, die lädt; `sun.surplus` ist der Überschuss ohne ihre Leistung */
async function phasePlant(phases: 1 | 3, params: Record<string, unknown> = {}) {
  const box = new Charger({ switchable: true });
  Object.assign(box, { phases, enabled: true });
  const sun = { surplus: 4000 };
  const devices = {
    zaehler: { values: () => ({ "meter.power@1/power": box.power - sun.surplus }) },
    wallbox: box,
  };
  const nodes = [
    node("netz", "grid", null, { device: "zaehler", capability: "meter.power@1" }),
    node("wallbox", "consumer", "netz", { device: "wallbox", capability: "charger@1" }),
  ];
  const plant = new Plant({ nodes, devices });
  plant.service.saveConsumerSettings("wallbox", { phaseSwitch: "auto", ...params });
  await plant.run(3);
  const phaseSwitches = () =>
    plant.sent.filter(({ body }) => body.name === "setPhases").map(({ body }) => body.args.phases);
  const pauses = () =>
    plant.sent.filter(({ body }) => body.name === "enable" && body.args.enabled === false).length;
  return { plant, box, sun, phaseSwitches, pauses };
}

describe("Phasen der Wallbox über mehrere Zyklen", () => {
  for (const { phases, minutes } of [
    { phases: 1, minutes: 10 },
    { phases: 3, minutes: 1 },
  ] as const) {
    it(`Überschuss pendelt 2 h zwischen 4000 und 4500 W ab ${phases} Phase(n): kein Wechsel`, async () => {
      const { plant, box, sun, phaseSwitches, pauses } = await phasePlant(phases);
      for (let elapsed = 0; elapsed < 120; elapsed += minutes) {
        sun.surplus = sun.surplus === 4000 ? 4500 : 4000;
        await plant.run(minutes * 6);
      }
      expect(phaseSwitches()).toEqual([]);
      expect(pauses()).toBe(0);
      expect(box.enabled).toBe(true);
    });
  }

  it("Auto wartet auf drei Phasen, 2,1 kW Überschuss: lädt nach gut einer Minute mit einer Phase", async () => {
    const { plant, box, sun, phaseSwitches, pauses } = await phasePlant(1, {});
    Object.assign(box, { enabled: false, phases: 3, current: 16, plugged: false });
    sun.surplus = 2100;
    await plant.run(20);
    expect(phaseSwitches()).toEqual([]);
    box.plugged = true;
    await plant.run(10);
    expect(box).toMatchObject({ enabled: true, phases: 1, current: 9 });
    await plant.run(180);
    expect(phaseSwitches()).toEqual([1]);
    expect(pauses()).toBe(0);
  });

  it("dauerhaft 4000 W: ein Wechsel auf eine Phase; zurück erst ab 500 W über der Mindestleistung", async () => {
    const { plant, box, sun, phaseSwitches, pauses } = await phasePlant(3, {
      ...{ phaseSwitchDelay: 120, offDelay: 180 },
    });
    await plant.run(60);
    expect(phaseSwitches()).toEqual([1]);
    expect(pauses()).toBe(1);
    expect(box).toMatchObject({ enabled: true, phases: 1 });
    sun.surplus = 4500;
    await plant.run(60);
    expect(phaseSwitches()).toEqual([1]);
    sun.surplus = 4700;
    await plant.run(60);
    expect(phaseSwitches()).toEqual([1, 3]);
    expect(box).toMatchObject({ enabled: true, phases: 3 });
  });

  it("lässt sich die Wallbox nicht pausieren, bricht der Wechsel ab und wartet 5 min", async () => {
    const { plant, box, phaseSwitches } = await phasePlant(3, {
      ...{ phaseSwitchDelay: 60, offDelay: 1800 },
    });
    const { command } = box;
    box.command = (body) => {
      if (body.name !== "enable" || body.args.enabled !== false) command(body);
    };
    await plant.run(80);
    expect(phaseSwitches()).toEqual([]);
    expect(box).toMatchObject({ enabled: true, phases: 3 });
    const aborted = plant.lines.filter((line) => line.includes('msg="phase switch aborted"'));
    const times = aborted.map((line) => Date.parse(/ts=(\S+)/.exec(line)?.[1] ?? ""));
    expect(times.length).toBeGreaterThan(1);
    expect(times[1] - times[0]).toBeGreaterThanOrEqual(300_000);
  });
});

interface StorageOptions extends Partial<Pick<PlantOptions, "db" | "clock">> {
  holdWhile?: string[];
  /** „Reserve aus dem Netz halten“; der Speicher meldet 10 % Entladegrenze */
  keepReserve?: boolean;
  /** Verbraucher „last“ (Standard: Steckdose ohne eigenen Zähler) */
  load?: Appliance | Charger;
  /** Gemeldeter Modus beim Start */
  mode?: BatteryMode;
  /** Mit Vorgabe führt eine Strategie den Speicher */
  directive?: BatteryMode;
}

/** Speicher ohne Leistung, der seinen Modus übernimmt; dazu ein Verbraucher */
function storagePlant(options: StorageOptions = {}) {
  const { holdWhile = [], keepReserve, load = new Appliance(1000), db, clock } = options;
  const wish = { mode: options.directive };
  const akku: FakeDevice & { mode: unknown; soc: number } = {
    mode: options.mode ?? "normal",
    soc: 60,
    values: () => ({
      ...{ "battery@1/power": 0, "battery@1/soc": akku.soc, "battery@1/reserveSoc": 10 },
      "battery.control@1/mode": akku.mode,
    }),
    command: (body: CommandBody) => void (akku.mode = body.args.mode),
  };
  const zaehler: FakeDevice = { values: () => ({ "meter.power@1/power": 500 + load.power }) };
  const capability = load instanceof Charger ? "charger@1" : "switch@1";
  const nodes = [
    node("netz", "grid", null, { device: "zaehler", capability: "meter.power@1" }),
    node("akku", "storage", "netz", {
      ...{ device: "akku", capability: "battery@1" },
      settings: { holdWhile, ...(keepReserve && { keepReserve }) },
    }),
    node("last", "consumer", "netz", { device: "last", capability }),
  ];
  const strategies = options.directive && {
    collect: () => Promise.resolve([batteryDirective(wish.mode ?? "normal")]),
    storageTargets: () => new Set(["akku"]),
  };
  const plant = new Plant({ nodes, devices: { zaehler, akku, last: load }, strategies, db, clock });
  /** Gesendete Modi als `[Sekunden seit from, Modus]` */
  const sentModes = (from = 0) =>
    plant.sent
      .filter(({ body }) => body.name === "setMode")
      .map(({ at, body }) => [(at - from) / 1000, body.args.mode] as [number, BatteryMode]);
  const modes = () => sentModes().map(([, mode]) => mode);
  const reason = () => plant.service.decisions({})[0]?.batteries[0]?.reason.key;
  return { plant, akku, zaehler, load, wish, sentModes, modes, reason };
}

const batteryDirective = (value: BatteryMode): AppliedDirective => ({
  ...{ target: "akku", kind: "battery-mode", value, until: Number.MAX_SAFE_INTEGER },
  ...{ reason: { key: "x" }, addon: "test", strategy: "laden", name: "x" },
});

const HOUR = 3_600_000;

describe("Speicher über mehrere Zyklen", () => {
  it("unveränderte Vorgabe einer Strategie über 30 Zyklen: ein Befehl", async () => {
    const { plant, modes } = storagePlant({ directive: "charge" });
    await plant.warmUp();
    await plant.run(30);
    expect(modes()).toEqual(["charge"]);
  });

  it("„Halten, solange läuft“ mit Schalter ohne Messung: ein „hold“, danach ein „normal“", async () => {
    const { plant, modes } = storagePlant({ holdWhile: ["last"] });
    plant.service.setMode("last", "on");
    await plant.warmUp();
    await plant.run(30);
    expect(modes()).toEqual(["hold"]);
    plant.service.setMode("last", "off");
    await plant.run(30);
    expect(modes()).toEqual(["hold", "normal"]);
  });
});

describe("Reserve aus dem Netz halten über mehrere Zyklen", () => {
  /** Ladestand fällt langsam auf 8 %, steigt auf 10,5 % und fällt wieder bis knapp über 8 % */
  async function drain(options: StorageOptions) {
    const { plant, akku, modes } = storagePlant(options);
    akku.soc = 10;
    await plant.warmUp();
    const steps = [...[9.5, 9, 8.5, 8.1, 8, 8.5, 9, 9.5, 9.9, 10.5], ...[10, 9.5, 9, 8.5, 8.1]];
    for (const soc of steps) {
      akku.soc = soc;
      await plant.run(10);
    }
    return modes();
  }

  it("ein „charge“ bei 8 %, ein „normal“ ab 10 %, dazwischen kein Takten", async () => {
    expect(await drain({ keepReserve: true })).toEqual(["charge", "normal"]);
  });

  it("ohne Option kein Befehl", async () => {
    expect(await drain({})).toEqual([]);
  });
});

describe("Mindestabstand des Speichermodus", () => {
  it("wechselnde Vorgabe je Zyklus (2 s, 10 min): höchstens 10 Befehle im Abstand ≥ 60 s", async () => {
    const { plant, wish, sentModes } = storagePlant({ directive: "hold" });
    await plant.warmUp();
    for (let i = 0; i < 300; i++) {
      wish.mode = i % 2 === 0 ? "hold" : "normal";
      await plant.run(1, 2000);
    }
    const times = sentModes().map(([at]) => at);
    expect(times.length).toBeGreaterThan(2);
    expect(times.length).toBeLessThanOrEqual(10);
    for (let i = 1; i < times.length; i++) {
      expect(times[i] - times[i - 1]).toBeGreaterThanOrEqual(60);
    }
  });

  it("ein gesperrter Wechsel zeigt den geltenden Modus und die Restzeit", async () => {
    const { plant, wish } = storagePlant({ directive: "hold" });
    await plant.warmUp();
    await plant.run(1);
    wish.mode = "normal";
    await plant.run(1);
    expect(plant.service.decisions({})[0]?.batteries).toEqual([
      {
        ...{ storage: "akku", mode: "hold", changed: false },
        reason: { key: "core.reason.batteryModeHeld", params: { seconds: 50 } },
      },
    ]);
  });

  for (const next of ["normal", "hold"] as const) {
    it(`„charge“ endet sofort mit der Vorgabe „${next}“`, async () => {
      const { plant, wish, sentModes } = storagePlant({ directive: "charge" });
      await plant.warmUp();
      const from = plant.clock.now();
      await plant.run(1);
      wish.mode = next;
      await plant.run(1);
      expect(sentModes(from)).toEqual([
        [0, "charge"],
        [10, next],
      ]);
    });
  }

  it("ohne Netzwert geht der Speicher kurz nach einem Wechsel sofort auf normal", async () => {
    const { plant, zaehler, sentModes } = storagePlant({ directive: "hold" });
    plant.service.saveSettings({ dryRun: false, reserve: 0, holdAfterStale: 10 });
    await plant.warmUp();
    const from = plant.clock.now();
    await plant.run(1, 5000);
    zaehler.meterLost = { quality: "error", ts: plant.clock.now(), value: 500 };
    await plant.run(10, 2000);
    const [first, second, ...rest] = sentModes(from);
    expect(first).toEqual([0, "hold"]);
    expect(second?.[1]).toBe("normal");
    expect(second?.[0]).toBeLessThan(20);
    expect(rest).toEqual([]);
  });

  it("der Wechsel in den Schattenbetrieb geht sofort auf normal", async () => {
    const { plant, sentModes } = storagePlant({ directive: "hold" });
    await plant.warmUp();
    const from = plant.clock.now();
    await plant.run(1, 5000);
    plant.service.saveSettings({ dryRun: true, reserve: 0 });
    await plant.run(3, 5000);
    expect(sentModes(from)).toEqual([
      [0, "hold"],
      [5, "normal"],
    ]);
  });

  it("ein nicht mehr geführter Speicher geht erst nach 60 s auf normal", async () => {
    const { plant, sentModes } = storagePlant({ holdWhile: ["last"], directive: "normal" });
    const strategies = plant.service["opts"].strategies!;
    await plant.warmUp();
    plant.service.setMode("last", "on");
    await plant.run(1);
    const from = plant.clock.now();
    await plant.run(1);
    // Ziel und Liste entfallen zugleich
    strategies.storageTargets = () => new Set();
    strategies.collect = () => Promise.resolve([]);
    plant.service["opts"].site.get().nodes.find((each) => each.id === "akku")!.settings = {};
    await plant.run(10);
    expect(sentModes(from)).toEqual([
      [0, "hold"],
      [60, "normal"],
    ]);
  });

  it("ein gescheiterter Befehl wird wiederholt, ein anderer Modus wartet 60 s", async () => {
    const { plant, akku, wish, sentModes } = storagePlant({ directive: "hold" });
    await plant.warmUp();
    const from = plant.clock.now();
    akku.failing = true;
    await plant.run(3);
    akku.failing = false;
    wish.mode = "charge";
    await plant.run(10);
    expect(sentModes(from)).toEqual([
      [0, "hold"],
      [10, "hold"],
      [20, "hold"],
      [80, "charge"],
    ]);
  });
});

describe("Höchstdauer von „Halten, solange läuft“", () => {
  it("Schalter ohne Messung: nach 12 h normal, nach Aus und An wieder hold, auch über einen Neustart", async () => {
    const first = storagePlant({ holdWhile: ["last"] });
    first.plant.service.setMode("last", "on");
    await first.plant.warmUp();
    const from = first.plant.clock.now();
    await first.plant.run(13 * 60, 60_000);
    expect(first.modes()).toEqual(["hold", "normal"]);
    const [, [ended]] = first.sentModes(from) as [unknown, [number]];
    expect(ended).toBeGreaterThanOrEqual((12 * HOUR) / 1000 - 30);
    expect(ended).toBeLessThanOrEqual((12 * HOUR) / 1000 + 120);
    expect(first.plant.service.decisions({})[0]?.batteries[0]).toMatchObject({
      mode: "normal",
      reason: { key: "core.reason.batteryHoldExpired", params: { consumer: "last", hours: 12 } },
    });
    const { db, clock } = first.plant;
    const second = storagePlant({ holdWhile: ["last"], load: first.load, db, clock });
    await second.plant.run(5);
    expect(second.modes()).toEqual([]);
    expect(second.reason()).toBe("core.reason.batteryHoldExpired");
    second.plant.service.setMode("last", "off");
    await second.plant.run(10);
    second.plant.service.setMode("last", "on");
    await second.plant.run(3);
    expect(second.modes()).toEqual(["hold"]);
  });

  it("Wallbox lädt 20 h: ein „hold“ ohne Unterbrechung", async () => {
    const { plant, modes } = storagePlant({ holdWhile: ["last"], load: new Charger() });
    plant.service.setMode("last", "on");
    await plant.warmUp();
    await plant.run(20 * 60, 60_000);
    expect(modes()).toEqual(["hold"]);
  });
});

describe("Pause und Beenden", () => {
  it("fehlender Netzwert: Beginn und Ende der Pause stehen je einmal im Log", async () => {
    const { plant, zaehler } = storagePlant();
    await plant.warmUp();
    zaehler.meterLost = { quality: "stale", ts: plant.clock.now(), value: 500 };
    await plant.run(3);
    expect(plant.service.pause()?.key).toBe("core.reason.gridStale");
    zaehler.meterLost = undefined;
    await plant.run(3);
    expect(plant.service.pause()).toBeNull();
    const logged = plant.lines.filter((line) => /msg="control (paused|resumed)"/.test(line));
    expect(logged).toEqual([
      expect.stringContaining('msg="control paused" reason=core.reason.gridStale'),
      expect.stringContaining('msg="control resumed" after=core.reason.gridStale'),
    ]);
  });

  it("ein Fehler beim Beenden steht im Log und hält den Core nicht auf", async () => {
    const { plant } = storagePlant();
    plant.service["opts"].site.get = () => {
      throw new Error("kaputt");
    };
    await plant.service.shutdown();
    expect(plant.lines.at(-1)).toContain('msg="control shutdown failed" error=kaputt');
  });
});

/**
 * Netzanschluss 25 A ohne Ströme je Phase, Hausgrundlast `house.base`, dreiphasiger Speicher, der im Modus
 * `charge` mit 4 kW lädt, und ein Ofen mit 1 kW; die Strategie gibt `charge` vor
 */
function chargingPlant(options: { oven?: number; chargePower?: number } = {}) {
  const house = { base: 2000 };
  const oven = new Appliance(options.oven ?? 1000);
  const wish: { mode: BatteryMode } = { mode: "charge" };
  const akku: FakeDevice & { mode: unknown; stuck: boolean } = {
    ...{ mode: "normal", stuck: false },
    values: () => ({
      ...{ "battery@1/power": akku.mode === "charge" ? -4000 : 0, "battery@1/soc": 50 },
      "battery.control@1/mode": akku.mode,
    }),
    command: (body: CommandBody) => void (akku.stuck || (akku.mode = body.args.mode)),
  };
  const load = () => house.base + oven.power + (akku.mode === "charge" ? 4000 : 0);
  const zaehler: FakeDevice = { values: () => ({ "meter.power@1/power": load() }) };
  const { chargePower } = options;
  const nodes = [
    node("netz", "grid", null, {
      ...{ device: "zaehler", capability: "meter.power@1", settings: { maxCurrent: 25 } },
    }),
    node("akku", "storage", "netz", {
      ...{ device: "akku", capability: "battery@1" },
      settings: { phases: "3", ...(chargePower && { chargePower }) },
    }),
    node("ofen", "consumer", "netz", { device: "ofen", capability: "switch@1" }),
  ];
  const strategies = {
    collect: () => Promise.resolve([batteryDirective(wish.mode)]),
    storageTargets: () => new Set(["akku"]),
  };
  const plant = new Plant({ nodes, devices: { zaehler, akku, ofen: oven }, strategies });
  plant.service.saveConsumerSettings("ofen", { nominalPower: oven.watts });
  const modes = () =>
    plant.sent.filter((each) => each.device === "akku").map((e) => e.body.args.mode);
  const switches = () => plant.switches("ofen").map(([, on]) => on);
  const reason = () => plant.service.batteryDecision("akku")?.reason.key;
  /** Zähler zeigt weiter den Wert von jetzt */
  const freeze = () => {
    zaehler.meterLost = { quality: "good", ts: plant.clock.now(), value: load() };
  };
  const warned = () => plant.lines.filter((line) => line.includes("grid charging limited"));
  return { plant, house, wish, akku, zaehler, modes, switches, reason, freeze, warned };
}

describe("Netzladen an der Grenze des Netzanschlusses über mehrere Zyklen", () => {
  /** Speicher lädt, der Ofen im Modus „An“ läuft; 22,8 A von 25 A */
  async function charging(options: Parameters<typeof chargingPlant>[0] = {}) {
    const ctx = chargingPlant({ chargePower: 4000, ...options });
    ctx.house.base = 2900;
    ctx.plant.service.setMode("ofen", "on");
    await ctx.plant.warmUp();
    await ctx.plant.run(3);
    expect(ctx.modes()).toEqual(["charge"]);
    expect(ctx.switches()).toEqual([true]);
    return ctx;
  }

  it("der laufende Verbraucher bleibt an, der Speicher lädt nach 5 min wieder", async () => {
    const { plant, house, modes, switches, warned } = await charging();
    house.base = 3800;
    await plant.run(3);
    expect(modes()).toEqual(["charge", "normal"]);
    house.base = 2000;
    await plant.run(25);
    expect(modes()).toEqual(["charge", "normal"]);
    await plant.run(4);
    expect(modes()).toEqual(["charge", "normal", "charge"]);
    expect(switches()).toEqual([true]);
    expect(warned()).toEqual([
      expect.stringMatching(
        /storage=akku node=netz maxCurrent=25 w=8800 a=26.7 basis=assumed threePhaseW=4000 singlePhaseW=4800/,
      ),
    ]);
  });

  it("bleibt es knapp, lädt der Speicher nicht wieder und nennt den fehlenden Platz", async () => {
    const { plant, house, modes, switches, reason } = await charging();
    house.base = 3800;
    await plant.run(200);
    expect(modes()).toEqual(["charge", "normal"]);
    expect(switches()).toEqual([true]);
    expect(reason()).toBe("core.reason.batteryChargeNoRoom");
  });

  it("auch ohne Netzladen überlastet: der Verbraucher geht aus", async () => {
    const { plant, house, modes, switches } = await charging();
    house.base = 5000;
    await plant.run(3);
    expect(modes()).toEqual(["charge", "normal"]);
    expect(switches()).toEqual([true, false]);
  });

  it("Takt 2 s, Zähler noch alt: nach dem Ende geht kein Verbraucher aus", async () => {
    const { plant, house, zaehler, freeze, switches, modes } = await charging();
    house.base = 3800;
    freeze();
    await plant.run(6, 2000);
    expect(modes()).toEqual(["charge", "normal"]);
    zaehler.meterLost = undefined;
    await plant.run(10, 2000);
    expect(switches()).toEqual([true]);
  });

  it("normal wirkt am Gerät nicht: nach 60 s geht der Verbraucher aus", async () => {
    const { plant, house, akku, switches } = await charging();
    house.base = 3800;
    akku.stuck = true;
    await plant.run(6);
    expect(switches()).toEqual([true]);
    await plant.run(2);
    expect(switches()).toEqual([true, false]);
  });

  it("ein Verbraucher, der beim Netzladen auf „An“ geht, schaltet ein, sobald die Last sinkt", async () => {
    const { plant, house, modes, switches, warned } = chargingPlant({ chargePower: 4000 });
    house.base = 3800;
    await plant.warmUp();
    await plant.run(3);
    expect(modes()).toEqual(["charge"]);
    plant.service.setMode("ofen", "on");
    await plant.run(4);
    expect(modes()).toEqual(["charge", "normal"]);
    expect(switches()).toEqual([true]);
    expect(warned()).toEqual([expect.stringContaining("consumer=ofen")]);
  });

  it("ein Verbraucher „An“, der nie passt, unterbricht das Netzladen nicht", async () => {
    const { plant, house, modes, switches } = chargingPlant({ oven: 3000, chargePower: 4000 });
    house.base = 3800;
    plant.service.setMode("ofen", "on");
    await plant.warmUp();
    await plant.run(180);
    expect(modes()).toEqual(["charge"]);
    expect(switches()).toEqual([]);
  });

  it("schaltet im selben Zyklus ein Verbraucher ein, zählt er beim Platz für den Beginn mit", async () => {
    const { plant, house, wish, modes, switches, reason } = chargingPlant({ chargePower: 4000 });
    house.base = 3800;
    wish.mode = "normal";
    await plant.warmUp();
    await plant.run(2);
    wish.mode = "charge";
    plant.service.setMode("ofen", "on");
    await plant.run(1);
    expect(switches()).toEqual([true]);
    expect(modes()).toEqual([]);
    expect(reason()).toBe("core.reason.batteryChargeNoRoom");
  });

  it("Netzwert älter als 30 s und Startphase: keine Sperre", async () => {
    const { plant, house, freeze, warned, modes } = await charging();
    house.base = 3800;
    freeze();
    await plant.clock.advanceAsync(31_000);
    await plant.run(2);
    expect(plant.service.pause()?.key).toBe("core.reason.gridStale");
    expect(warned()).toEqual([]);
    expect(modes()).toEqual(["charge"]);
    const fresh = chargingPlant();
    fresh.akku.mode = "charge";
    fresh.house.base = 5000;
    await fresh.plant.warmUp();
    expect(fresh.warned()).toEqual([]);
  });

  it("loggt Beginn und Ende des Netzladens, offenes beim Beenden", async () => {
    const { plant, house } = await charging();
    house.base = 3800;
    await plant.run(3);
    const lines = () => plant.lines.filter((line) => /grid charging (started|finished)/.test(line));
    expect(lines()).toEqual([
      expect.stringMatching(/started" storage=akku soc=50 reason=x$/),
      expect.stringMatching(/finished" .*cause=core.reason.batteryChargeLimited seconds=\d+ /),
    ]);
    const second = await charging();
    await second.plant.service.shutdown();
    expect(second.plant.lines.join("\n")).toMatch(/grid charging finished" .*cause=shutdown/);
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
