// Name des Gerätetyps einer Verbindung (übersetzt), sonst die ID des Typs
import type { DeviceInfo, DeviceTypeInfo } from "@voltgate/sdk/schema";
import { t } from "../../store.js";

export function typeNameOf(
  device: DeviceInfo | undefined,
  types: readonly DeviceTypeInfo[],
): string {
  if (!device) return "";
  const type = types.find((each) => each.addon === device.addon && each.type === device.type);
  return type ? t(type.name) : device.type;
}
