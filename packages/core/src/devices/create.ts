// Aufbau der Geräteverwaltung aus den Diensten des Cores
import { join } from "node:path";
import type { CoreContext } from "../context.js";
import { SecretBox } from "../secrets/secret-box.js";
import { CapabilityRegistry } from "./capability-registry.js";
import { CommandService } from "./commands.js";
import { DATAPOINTS_TOPIC, DatapointStore, narrowDatapoints } from "./datapoints.js";
import { DeviceManager } from "./device-registry.js";
import { DeviceStore } from "./device-store.js";

type Deps = Pick<CoreContext, "config" | "db" | "clock" | "logger" | "events" | "addons">;

export function createDevices(deps: Deps): DeviceManager {
  const { clock, logger, events, addons } = deps;
  const registry = new CapabilityRegistry(addons.store);
  const onChange = (datapoints: unknown[]) => events.publish(DATAPOINTS_TOPIC, { datapoints });
  const datapoints = new DatapointStore({ clock, logger, registry, onChange });
  const send = (addon: string, params: unknown, timeoutMs: number) =>
    addons.host.call(addon, "device.command", params, timeoutMs);
  const commands = new CommandService({ clock, logger, registry, datapoints, send });
  events.register(DATAPOINTS_TOPIC, {
    snapshot: (filter) => ({ datapoints: datapoints.entries(filter) }),
    narrow: (payload, filter) => narrowDatapoints(payload, filter),
  });
  const box = new SecretBox(join(deps.config.dataDir, "secret.key"));
  const store = new DeviceStore(deps.db);
  return new DeviceManager({ store, addons, box, registry, datapoints, commands, clock, logger });
}
