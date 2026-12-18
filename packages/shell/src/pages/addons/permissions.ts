// Texte der Berechtigungen eines Addons für Bestätigungsdialoge (Addons, Marketplace, „Gerät hinzufügen“)
import type { AddonInfo } from "@voltgate/sdk/schema";
import { t } from "../../store.js";

/** Berechtigung mit Icon für die Zeilen „Das Addon darf“ */
export interface PermissionItem {
  icon: string;
  text: string;
}

/** Berechtigungen, die eine Bestätigung brauchen oder Netzwerk nutzen, mit Icon */
export function permissionItems(addon: Pick<AddonInfo, "permissions">): PermissionItem[] {
  const { network, history, upload } = addon.permissions;
  const items: PermissionItem[] = [];
  if (network?.length)
    items.push({
      icon: "globe",
      text: t("core.addon.permission.network", { hosts: network.join(", ") }),
    });
  if (history === "write") items.push({ icon: "chart", text: t("core.addon.permission.history") });
  if (upload)
    items.push({
      icon: "upload",
      text: t("core.addon.permission.upload", { maxMb: upload.maxMb }),
    });
  return items;
}

/** Nur die Texte der Berechtigungen */
export function permissionTexts(addon: Pick<AddonInfo, "permissions">): string[] {
  return permissionItems(addon).map((item) => item.text);
}
