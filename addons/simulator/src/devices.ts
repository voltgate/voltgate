// Gerätetypen des Simulators: Mitglieder des Anlagenmodells, Meldungen, Befehle, Fehlermodi
import {
  HttpError,
  type DeviceContext,
  type DeviceHandle,
  type DeviceType,
  type SettingValues,
  type TestResult,
} from "@voltgate/sdk/worker";
import {
  MIN_CURRENT,
  newEnergy,
  type BatteryMember,
  type BatteryMode,
  type ChargerMember,
  type Member,
  type PvMember,
} from "./model.js";
import type { Weather } from "./profiles.js";
import type { Fault, Simulation } from "./simulation.js";

type Args = Record<string, unknown>;

/** Das erste Mitglied trägt die ID des Geräts (Fehlermodus, Routen) */
interface SimDevice {
  members: Member[];
  command?(capability: string, name: string, args: Args): void;
}

type Build = (id: string, config: SettingValues) => SimDevice;

const round = (value: number) => Math.round(value * 10) / 10;

/** Gerätetyp aus einem Bauplan; `simulation()` liefert die laufende Simulation */
function simType(simulation: () => Simulation, build: Build): DeviceType {
  return {
    create: (ctx, config) => createHandle(simulation(), ctx, config, build(ctx.id, config)),
  };
}

function createHandle(
  sim: Simulation,
  ctx: DeviceContext,
  config: SettingValues,
  device: SimDevice,
): DeviceHandle {
  const configured = (config.fault ?? "none") as Fault;
  const fault = () => sim.faults.get(ctx.id) ?? configured;
  const report = reporter(ctx, device.members, fault, () => sim.identityOf(ctx.type));
  return {
    start: () => {
      sim.types.set(ctx.id, ctx.type);
      sim.attach(device.members, report);
    },
    stop: () => sim.detach(device.members),
    command: (capability, name, args) => runCommand(sim, device, fault(), [capability, name, args]),
    test: () => testResult(ctx, fault(), sim.identityOf(ctx.type)),
  };
}

/**
 * Test: Zeitüberschreitung im Fehlermodus, sonst die Capabilities des Typs, Modell „Simulator“ und
 * die Kennung, die gerade unter der „Adresse“ antwortet
 */
function testResult(ctx: DeviceContext, fault: Fault, identity: string): TestResult {
  if (fault === "timeout") return { ok: false, message: { key: "simulator.test.timeout" } };
  const message = { key: "simulator.test.ok" };
  return { ok: true, message, provides: [...ctx.provides], model: "Simulator", identity };
}

/** Befehl ausführen und sofort neu berechnen, damit die Bestätigung schnell kommt */
function runCommand(
  sim: Simulation,
  device: SimDevice,
  fault: Fault,
  [capability, name, args]: [string, string, Args],
): void {
  if (fault === "timeout") throw new HttpError(504, "timeout", "simulator.error.timeout");
  if (!device.command) throw new HttpError(501, "command-unsupported", name);
  device.command(capability, name, args);
  sim.refresh();
}

/** Meldet Werte, Kennung und Status; `stale` meldet nichts, `timeout` nur den Fehler */
function reporter(
  ctx: DeviceContext,
  members: readonly Member[],
  fault: () => Fault,
  identity: () => string,
): () => void {
  let reported: "ok" | "error" | null = null;
  return () => {
    const current = fault();
    if (current === "stale") return;
    const state = current === "timeout" ? "error" : "ok";
    if (state !== reported)
      ctx.status(state, state === "error" ? "simulator.error.timeout" : undefined);
    reported = state;
    if (state !== "ok") return;
    ctx.identity(identity());
    for (const member of members) PUBLISH[member.kind](ctx, member as never);
  };
}

function meter(ctx: DeviceContext, member: Member, withExport = false): void {
  ctx.publish("meter.power@1", {
    power: round(member.power),
    energyImport: Math.round(member.energy.import),
    ...(withExport ? { energyExport: Math.round(member.energy.export) } : {}),
  });
}

const PUBLISH: {
  [K in Member["kind"]]: (ctx: DeviceContext, member: Extract<Member, { kind: K }>) => void;
} = {
  grid: (ctx, member) => meter(ctx, member, true),
  pv: (ctx, member) => meter(ctx, member),
  house: (ctx, member) => meter(ctx, member),
  switch: (ctx, member) => {
    ctx.publish("switch@1", { on: member.on });
    meter(ctx, member);
  },
  charger: (ctx, member) => {
    const { status, enabled, current, maxCurrent } = member;
    ctx.publish("charger@1", { status, enabled, current, minCurrent: MIN_CURRENT, maxCurrent });
    ctx.publish("charger.phases@1", { phases: member.phases });
    meter(ctx, member);
  },
  battery: (ctx, member) => {
    const { soc, power, capacity, reserveSoc, phases } = member;
    const values = { soc: round(soc), power: round(power), capacity, reserveSoc };
    ctx.publish("battery@1", phases === undefined ? values : { ...values, phases });
    ctx.publish("battery.control@1", { mode: member.mode });
  },
};

function base(id: string) {
  return { id, power: 0, energy: newEnergy() };
}

const num = (config: SettingValues, key: string, fallback: number) =>
  typeof config[key] === "number" ? config[key] : fallback;

function chargerCommand(member: ChargerMember, name: string, args: Args): void {
  if (name === "enable") member.enabled = args.enabled === true;
  else if (name === "setPhases") member.phases = args.phases === 1 ? 1 : 3;
  else if (name === "setCurrent") {
    const current = Number(args.current);
    if (current < MIN_CURRENT || current > member.maxCurrent)
      throw new HttpError(422, "current-out-of-range", `${MIN_CURRENT}–${member.maxCurrent} A`);
    member.current = current;
  }
}

function batteryCommand(member: BatteryMember, args: Args): void {
  member.mode = args.mode as BatteryMode;
}

/** Baupläne pro Gerätetyp (Schlüssel wie `devices[].type` im Manifest) */
const BUILDS: Record<string, Build> = {
  "sim-grid": (id) => ({ members: [{ ...base(id), kind: "grid" }] }),
  "sim-pv": (id, config) => ({ members: [pvMember(id, config)] }),
  "sim-house": (id, config) => ({
    members: [{ ...base(id), kind: "house", baseLoad: num(config, "baseLoad", 400) }],
  }),
  "sim-switch": (id, config) => {
    const member = {
      ...{ ...base(id), kind: "switch" as const, on: false },
      ...{ rated: num(config, "power", 2000), manual: config.manual === true },
    };
    return { members: [member], command: (_c, _n, args) => void (member.on = args.on === true) };
  },
  "sim-charger": (id, config) => {
    const member: ChargerMember = {
      ...base(id),
      ...{ kind: "charger", connected: config.connected !== false, enabled: false, phases: 3 },
      ...{ current: MIN_CURRENT, maxCurrent: num(config, "maxCurrent", 16), status: "idle" },
      remaining: num(config, "demandKwh", 20) * 1000,
    };
    return { members: [member], command: (_c, name, args) => chargerCommand(member, name, args) };
  },
  "sim-battery": (id, config) => {
    const member = batteryMember(id, config);
    return { members: [member], command: (_c, _n, args) => batteryCommand(member, args) };
  },
  // Speichersystem: PV (`meter.power@1`) und Batterie an einer Verbindung
  "sim-ess": (id, config) => {
    const battery = batteryMember(`${id}:battery`, config);
    return {
      members: [pvMember(id, config), battery],
      command: (_c, _n, args) => batteryCommand(battery, args),
    };
  },
};

function pvMember(id: string, config: SettingValues): PvMember {
  const weather = config.profile === "scenario" ? null : (config.profile ?? null);
  return {
    ...base(id),
    kind: "pv",
    kwp: num(config, "kwp", 10),
    weather: weather as Weather | null,
  };
}

function batteryMember(id: string, config: SettingValues): BatteryMember {
  return {
    ...base(id),
    ...{ kind: "battery", capacity: num(config, "capacity", 10000), mode: "normal" },
    ...{ maxPower: num(config, "maxPower", 5000), soc: num(config, "soc", 50) },
    reserveSoc: num(config, "reserveSoc", 0),
    ...(config.phases === "1" || config.phases === "3"
      ? { phases: config.phases === "3" ? 3 : 1 }
      : {}),
  };
}

export function deviceTypes(simulation: () => Simulation): Record<string, DeviceType> {
  return Object.fromEntries(
    Object.entries(BUILDS).map(([type, build]) => [type, simType(simulation, build)]),
  );
}
