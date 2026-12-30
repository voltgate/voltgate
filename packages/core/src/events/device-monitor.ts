// `device.unreachable`: aktives Gerät seit 10 min mit Fehler bzw. ohne laufendes Addon, einmal pro Ausfall
import type { Clock, TimerHandle } from "@voltgate/sdk";
import type { DeviceInfo } from "@voltgate/sdk/schema";
import type { EventBus } from "./bus.js";

export const UNREACHABLE_AFTER_MS = 10 * 60_000;
const CHECK_EVERY_MS = 60_000;

export interface DeviceMonitorDeps {
  bus: EventBus;
  clock: Clock;
  devices: { list(): DeviceInfo[] };
  /** Geräte an einer Verbindung */
  assets: { byDevice(device: string): { id: string; name: string }[] };
}

export class DeviceMonitor {
  /** Gerät → seit wann nicht erreichbar, ob schon gemeldet */
  private readonly down = new Map<string, { since: number; reported: boolean }>();
  private timer: TimerHandle | null = null;

  constructor(private readonly deps: DeviceMonitorDeps) {}

  start(): void {
    this.check();
    this.timer ??= this.deps.clock.setInterval(() => this.check(), CHECK_EVERY_MS);
  }

  stop(): void {
    this.timer?.cancel();
    this.timer = null;
  }

  check(): void {
    const now = this.deps.clock.now();
    const seen = new Set<string>();
    for (const device of this.deps.devices.list()) {
      if (!isDown(device)) continue;
      seen.add(device.id);
      const entry = this.down.get(device.id) ?? { since: now, reported: false };
      this.down.set(device.id, entry);
      if (!entry.reported && now - entry.since >= UNREACHABLE_AFTER_MS) {
        entry.reported = true;
        this.report(device, now - entry.since);
      }
    }
    for (const id of [...this.down.keys()]) if (!seen.has(id)) this.down.delete(id);
  }

  /** Eine Meldung je Verbindung, die alle ihre Geräte nennt (ohne Gerät ihren eigenen Namen) */
  private report(device: DeviceInfo, downMs: number): void {
    const minutes = Math.round(downMs / 60_000);
    const { id, name, addon, status } = device;
    const assets = this.deps.assets.byDevice(id);
    const names = assets.map((asset) => asset.name).join(", ") || name;
    const text = { key: "core.event.deviceUnreachable", params: { device: names, minutes } };
    const data = { device: id, name, addon, minutes, message: status.message };
    const ids = assets.map((asset) => asset.id);
    this.deps.bus.emit("core", "device.unreachable", text, data, ids);
  }
}

function isDown(device: DeviceInfo): boolean {
  return device.enabled && (device.status.state === "error" || device.status.state === "offline");
}
