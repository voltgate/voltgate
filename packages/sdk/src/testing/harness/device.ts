// Gerät im Worker-Harness: gemeldete Werte und Zustände, Befehle und Entfernen
import type { DeviceState, FakeCore, Publication } from "./fake-core.js";

export interface DeviceCommands {
  command(
    id: string,
    capability: string,
    name: string,
    args?: Record<string, unknown>,
  ): Promise<void>;
  removeDevice(id: string): Promise<void>;
}

export class HarnessDevice {
  constructor(
    private readonly core: FakeCore,
    private readonly commands: DeviceCommands,
    readonly id: string,
    readonly type: string,
  ) {}

  /** Alle Meldungen (`publish`) in Reihenfolge */
  get published(): readonly Publication[] {
    return this.core.publications.get(this.id) ?? [];
  }

  /** Alle Zustände (`status`) in Reihenfolge */
  get states(): readonly DeviceState[] {
    return this.core.states.get(this.id) ?? [];
  }

  /** Gemeldete Kennungen (`ctx.identity`) in Reihenfolge; das SDK sendet nur Änderungen */
  get identities(): readonly string[] {
    return this.core.identities.get(this.id) ?? [];
  }

  /** Letzter Zustand oder null, wenn das Gerät noch keinen gemeldet hat */
  get status(): DeviceState | null {
    return this.states.at(-1) ?? null;
  }

  /** Zusammengeführte Werte einer Capability über alle Meldungen */
  values(capability: string): Record<string, unknown> {
    return this.published
      .filter((entry) => entry.capability === capability)
      .reduce<Record<string, unknown>>((all, entry) => ({ ...all, ...entry.values }), {});
  }

  /** Befehl wie über die API, z. B. `command("switch@1", "set", { on: true })` */
  command(capability: string, name: string, args: Record<string, unknown> = {}): Promise<void> {
    return this.commands.command(this.id, capability, name, args);
  }

  remove(): Promise<void> {
    return this.commands.removeDevice(this.id);
  }
}
