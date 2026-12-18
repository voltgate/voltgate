// Name des Gerätetyps einer Verbindung (übersetzt), sonst die ID des Typs; Modell aus dem Test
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

/** Zeile „Typ“ in Liste und Detail: das erkannte Modell, sonst der Typname */
export function deviceLabelOf(
  device: DeviceInfo | undefined,
  types: readonly DeviceTypeInfo[],
): string {
  return device?.model ?? typeNameOf(device, types);
}

/** Fakt „Typ“ der Verbindungskarte: „Typname · Modell“ bzw. nur der Typname */
export function typeFactOf(device: DeviceInfo, types: readonly DeviceTypeInfo[]): string {
  return [typeNameOf(device, types), device.model].filter(Boolean).join(" · ");
}

/** Suchtext einer Verbindung: Modell und Typname */
export function searchTextOf(
  device: DeviceInfo | undefined,
  types: readonly DeviceTypeInfo[],
): string {
  return [device?.model ?? "", typeNameOf(device, types)].join(" ");
}
