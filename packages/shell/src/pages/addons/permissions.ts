// Texte der Berechtigungen eines Addons für Bestätigungsdialoge (Addons, Marketplace, „Gerät hinzufügen“)
import type { AddonInfo } from "@voltgate/sdk/schema";
import { t } from "../../store.js";

/** Berechtigung mit Icon für die Zeilen „Das Addon darf“ */
export interface PermissionItem {
  icon: string;
  text: string;
}

/**
 * Berechtigungen mit Icon, in fester Reihenfolge; die Einträge des Katalogs kommen vom Core schon
 * zusammengeführt (`permissions` und `extraPermissions`)
 */
export function permissionItems(addon: Pick<AddonInfo, "permissions">): PermissionItem[] {
  const { network, location, history, upload } = addon.permissions;
  const items: (PermissionItem | false)[] = [
    !!network?.length && {
      icon: "globe",
      text: t("core.addon.permission.network", { hosts: network.join(", ") }),
    },
    location === "read" && { icon: "pin", text: t("core.addon.permission.location") },
    history === "write" && { icon: "chart", text: t("core.addon.permission.history") },
    !!upload && {
      icon: "upload",
      text: t("core.addon.permission.upload", { maxMb: upload.maxMb }),
    },
  ];
  return items.filter((item): item is PermissionItem => item !== false);
}

/** Nur die Texte der Berechtigungen */
export function permissionTexts(addon: Pick<AddonInfo, "permissions">): string[] {
  return permissionItems(addon).map((item) => item.text);
}
