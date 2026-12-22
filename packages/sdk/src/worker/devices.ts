// Geräte im Addon: Instanzen anlegen, ersetzen und stoppen, Befehle und Tests weiterreichen
import { errorMessage, HttpError } from "../internal/errors.js";
import type { RpcChannel } from "../internal/rpc-channel.js";
import type { SettingValues } from "../schema/settings-schema.js";
import type {
  AddonContext,
  DeviceContext,
  DeviceHandle,
  DeviceType,
  TestResult,
} from "../worker.js";

export interface ConfigureRequest {
  id: string;
  type: string;
  config: SettingValues;
  /** Wirksame Capabilities der Verbindung */
  provides: readonly string[];
}

export interface CommandRequest {
  id: string;
  capability: string;
  name: string;
  args: Record<string, unknown>;
}

interface Running {
  type: string;
  handle: DeviceHandle;
}

export class DeviceHost {
  private readonly running = new Map<string, Running>();

  constructor(
    private readonly types: Record<string, DeviceType<never>>,
    private readonly channel: RpcChannel,
    private readonly addon: AddonContext,
  ) {}

  /** Ersetzt eine laufende Instanz (neue Config) und startet sie */
  async configure({ id, type, config, provides }: ConfigureRequest): Promise<void> {
    await this.remove(id);
    const ctx = this.contextOf(id, type, provides);
    const handle = await this.typeOf(type).create(ctx, config as never);
    this.running.set(id, { type, handle });
    await handle.start?.();
  }

  async remove(id: string): Promise<void> {
    const entry = this.running.get(id);
    if (!entry) return;
    this.running.delete(id);
    await entry.handle.stop?.();
  }

  async command({ id, capability, name, args }: CommandRequest): Promise<void> {
    const handle = this.running.get(id)?.handle;
    if (!handle) throw new HttpError(404, "device-not-running", `Device ${id} is not running`);
    if (!handle.command) throw new HttpError(501, "command-unsupported", `${id} has no commands`);
    await handle.command(capability, name, args);
  }

  /** Testet mit einer eigenen Instanz, die nicht gestartet wird und nichts meldet */
  async test(
    type: string,
    config: SettingValues,
    provides: readonly string[],
  ): Promise<TestResult> {
    const ctx = {
      ...this.contextOf("test", type, provides),
      ...{ publish: () => {}, status: () => {}, identity: () => {} },
    };
    const handle = await this.typeOf(type).create(ctx, config as never);
    try {
      return handle.test ? await handle.test() : { ok: true, message: { key: "core.test.ok" } };
    } finally {
      await handle.stop?.();
    }
  }

  /** Stoppt alle Geräte; ein Fehler betrifft nur das jeweilige Gerät */
  async stopAll(): Promise<void> {
    for (const id of [...this.running.keys()]) {
      await this.remove(id).catch((err: unknown) =>
        this.addon.logger.warn("device stop failed", { device: id, error: errorMessage(err) }),
      );
    }
  }

  private typeOf(type: string): DeviceType<never> {
    const deviceType = this.types[type];
    if (!deviceType) throw new HttpError(404, "device-type-unknown", `Unknown device type ${type}`);
    return deviceType;
  }

  private contextOf(id: string, type: string, provides: readonly string[]): DeviceContext {
    const { addon } = this;
    return {
      id,
      type,
      // Ältere Cores senden kein `provides`
      provides: [...(provides ?? [])],
      logger: addon.logger.child({ device: id }),
      clock: addon.clock,
      addon,
      ...this.emitters(id),
    };
  }

  /** Meldungen an den Core; die Kennung nur bei einer Änderung */
  private emitters(id: string): Pick<DeviceContext, "publish" | "status" | "identity"> {
    const { channel, addon } = this;
    let reported: string | null = null;
    return {
      publish: (capability, values, options) =>
        channel.emit("datapoints.publish", {
          device: id,
          capability,
          values,
          ts: options?.ts ?? addon.clock.now(),
        }),
      status: (state, message) =>
        channel.emit("device.status", { device: id, state, message: message ?? null }),
      identity: (value) => {
        if (value === reported) return;
        reported = value;
        channel.emit("device.identity", { device: id, identity: value });
      },
    };
  }
}
