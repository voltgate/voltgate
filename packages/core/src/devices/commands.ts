// Befehle an Geräte: offen, bis der gemeldete Zustand passt (höchstens 15 s), dazu die Erkennung
// externer Zustandswechsel nach dem Muster commandGeneration/commandsInFlight (switches-tapo)
import type { Clock } from "@voltgate/sdk";
import {
  argsErrors,
  commandOf,
  HttpError,
  isConfirmed,
  type Listeners,
  realFloor,
  RpcError,
} from "@voltgate/sdk/internal";
import type { CommandDef, CommandResult, DatapointEntry } from "@voltgate/sdk/schema";
import { listenersOf } from "../listeners.js";
import type { CoreLogger } from "../logger.js";
import type { CapabilityRegistry } from "./capability-registry.js";
import type { DatapointStore, PublishInput } from "./datapoints.js";
import { DeviceError } from "./errors.js";

export const COMMAND_TIMEOUT_MS = 15_000;
/** Darunter gilt eine Wallbox als stromlos [W] (Phasenwechsel in API und Regelung) */
export const IDLE_POWER_W = 100;

/** Datenpunkte einer Capability eines Geräts mit Qualität und Zeitstempel */
export type ReadEntries = (device: string, capability: string) => DatapointEntry[];

/**
 * Wallbox stromlos: Der Status ist gültig und nicht `charging`, die Leistung (falls das Gerät sie
 * liefert) gültig und unter `IDLE_POWER_W`. Mit `since` zählen nur Werte, die danach gemeldet wurden.
 */
export function isIdleCharger(read: ReadEntries, device: string, since = -Infinity): boolean {
  const valueOf = (capability: string, key: string): unknown => {
    const entry = read(device, capability).find((each) => each.key === key);
    if (!entry) return undefined;
    return entry.quality === "good" && entry.ts > since ? entry.value : null;
  };
  const status = valueOf("charger@1", "status");
  if (typeof status !== "string" || status === "charging") return false;
  const power = valueOf("meter.power@1", "power");
  return power === undefined || (typeof power === "number" && power < IDLE_POWER_W);
}

export interface CommandTarget {
  id: string;
  addon: string;
  provides: string[];
}

/** Zustandswechsel ohne offenen Befehl, z. B. eine Handschaltung am Gerät (Phase 6) */
export interface ExternalChange {
  device: string;
  capability: string;
  key: string;
  from: unknown;
  to: unknown;
  ts: number;
}

interface Waiter {
  check: () => boolean;
  resolve: () => void;
}

/** Zustand pro Gerät und Capability */
interface Slot {
  generation: number;
  inFlight: number;
  /** Meldungen bis zu diesem Zeitstempel zeigen noch den Zustand vor dem letzten Befehl */
  settledAt: number;
  /** Bestätigter Zustand der Datenpunkte, die Befehle setzen */
  known: Map<string, unknown>;
  waiters: Set<Waiter>;
}

export interface CommandOptions {
  clock: Clock;
  logger: CoreLogger;
  registry: CapabilityRegistry;
  datapoints: DatapointStore;
  send: (addon: string, params: unknown, timeoutMs: number) => Promise<unknown>;
  timeoutMs?: number;
}

export class CommandService {
  private readonly slots = new Map<string, Slot>();
  private readonly external: Listeners<ExternalChange>;
  private readonly timeoutMs: number;

  constructor(private readonly opts: CommandOptions) {
    this.timeoutMs = opts.timeoutMs ?? COMMAND_TIMEOUT_MS;
    this.external = listenersOf(opts.logger, "external change");
    opts.datapoints.onValues((input) => this.observe(input));
  }

  onExternalChange(listener: (change: ExternalChange) => void): () => void {
    return this.external.add(listener);
  }

  async execute(
    target: CommandTarget,
    capability: string,
    name: string,
    args: Record<string, unknown>,
  ): Promise<CommandResult> {
    const command = this.commandFor(target, capability, name, args);
    const slot = this.slotOf(target.id, capability);
    const started = this.opts.clock.now();
    let confirmed = false;
    this.begin(slot);
    try {
      await this.send(target, capability, name, args);
      await this.confirm(target.id, capability, command, args, slot, started);
      confirmed = true;
      return { confirmed: true, ms: this.opts.clock.now() - started };
    } finally {
      this.end(slot, command, args, confirmed);
    }
  }

  private commandFor(
    target: CommandTarget,
    capability: string,
    name: string,
    args: Record<string, unknown>,
  ): CommandDef {
    const command = target.provides.includes(capability)
      ? commandOf(this.opts.registry.get(capability), name)
      : undefined;
    if (!command) throw unknownCommand(target.id, capability, name);
    const errors = argsErrors(command, args);
    if (Object.keys(errors).length > 0)
      throw new DeviceError("command-invalid", `Invalid arguments for ${name}`, { fields: errors });
    return command;
  }

  private begin(slot: Slot): void {
    slot.inFlight++;
    slot.generation++;
  }

  /** Bestätigt: Zustand übernehmen; sonst ist er unklar, und die nächste Meldung gilt */
  private end(slot: Slot, command: CommandDef, args: Record<string, unknown>, confirmed: boolean) {
    slot.inFlight--;
    slot.generation++;
    slot.settledAt = this.opts.clock.now();
    for (const [datapoint, arg] of Object.entries(command.confirms ?? {})) {
      if (confirmed) slot.known.set(datapoint, args[arg]);
      else slot.known.delete(datapoint);
    }
  }

  private async send(
    target: CommandTarget,
    capability: string,
    name: string,
    args: Record<string, unknown>,
  ): Promise<void> {
    const params = { id: target.id, capability, name, args };
    try {
      await this.opts.send(target.addon, params, this.timeoutMs);
    } catch (err) {
      throw commandFailure(target.id, err);
    }
  }

  private confirm(
    device: string,
    capability: string,
    command: CommandDef,
    args: Record<string, unknown>,
    slot: Slot,
    started: number,
  ): Promise<void> {
    const check = () => isConfirmed(command, args, this.opts.datapoints.values(device, capability));
    if (check()) return Promise.resolve();
    const timeoutMs = realFloor(this.opts.clock, this.timeoutMs);
    const remaining = Math.max(0, started + timeoutMs - this.opts.clock.now());
    return this.wait(slot, check, remaining, () => unconfirmed(device, command));
  }

  /** Wartet, bis `check` nach einer Meldung passt, höchstens `ms` */
  private wait(slot: Slot, check: () => boolean, ms: number, timeout: () => Error): Promise<void> {
    return new Promise((resolve, reject) => {
      const waiter: Waiter = { check, resolve: () => finish() };
      const timer = this.opts.clock.setTimeout(() => finish(timeout()), ms);
      const finish = (err?: Error) => {
        slot.waiters.delete(waiter);
        timer.cancel();
        if (err) reject(err);
        else resolve();
      };
      slot.waiters.add(waiter);
    });
  }

  /** Jede gültige Meldung: offene Befehle prüfen, externe Wechsel erkennen */
  private observe(input: PublishInput): void {
    const slot = this.slotOf(input.device, input.capability);
    for (const waiter of [...slot.waiters]) if (waiter.check()) waiter.resolve();
    if (slot.inFlight > 0 || input.ts <= slot.settledAt) return;
    for (const key of this.commandedKeys(input.capability)) {
      if (Object.hasOwn(input.values, key)) this.compare(input, slot, key);
    }
  }

  private compare(input: PublishInput, slot: Slot, key: string): void {
    const to = input.values[key];
    const known = slot.known.has(key);
    const from = slot.known.get(key);
    slot.known.set(key, to);
    if (!known || from === to) return;
    const change = {
      device: input.device,
      capability: input.capability,
      key,
      from,
      to,
      ts: input.ts,
    };
    this.opts.logger.info("state changed externally", {
      ...{ device: change.device, capability: change.capability, key },
      ...{ from: String(from), to: String(to) },
    });
    this.external.notify(change);
  }

  private commandedKeys(capability: string): string[] {
    const commands = this.opts.registry.find(capability)?.commands ?? [];
    return [...new Set(commands.flatMap((command) => Object.keys(command.confirms ?? {})))];
  }

  private slotOf(device: string, capability: string): Slot {
    const key = `${device}\u0000${capability}`;
    let slot = this.slots.get(key);
    if (!slot) {
      slot = { generation: 0, inFlight: 0, settledAt: 0, known: new Map(), waiters: new Set() };
      this.slots.set(key, slot);
    }
    return slot;
  }

  /** Vergisst den Zustand eines Geräts (gelöscht oder neu konfiguriert) */
  forget(device: string): void {
    for (const key of this.slots.keys())
      if (key.startsWith(`${device}\u0000`)) this.slots.delete(key);
  }
}

function unknownCommand(device: string, capability: string, name: string): DeviceError {
  const message = `${device} has no command ${capability}/${name}`;
  return new DeviceError("command-unknown", message, { device, capability, name });
}

function unconfirmed(device: string, command: CommandDef): DeviceError {
  return new DeviceError(
    "command-unconfirmed",
    `${device} did not report the state of ${command.name} in time`,
    { device, command: command.name },
  );
}

/** Läuft das Addon nicht, bleibt der Fehler; ein Timeout heißt „unbestätigt“ */
function commandFailure(device: string, err: unknown): Error {
  if (err instanceof RpcError && err.code === "rpc-timeout")
    return new DeviceError("command-unconfirmed", `${device} did not answer in time`, { device });
  if (err instanceof RpcError) {
    return new DeviceError("command-failed", `${device}: ${err.message}`, {
      device,
      code: err.code,
    });
  }
  if (err instanceof HttpError) return err;
  return err instanceof Error ? err : new Error(String(err));
}
