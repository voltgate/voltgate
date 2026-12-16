// Texte der Berechtigungen eines Addons für Bestätigungsdialoge (Addons, Marketplace, Inbox)
import type { AddonInfo } from "@voltgate/sdk/schema";
import { t } from "../../store.js";

/** Texte der Berechtigungen, die eine Bestätigung brauchen oder Netzwerk nutzen */
export function permissionTexts(addon: Pick<AddonInfo, "permissions">): string[] {
  const { network, history, upload } = addon.permissions;
  const texts: string[] = [];
  if (network?.length)
    texts.push(t("core.addon.permission.network", { hosts: network.join(", ") }));
  if (history === "write") texts.push(t("core.addon.permission.history"));
  if (upload) texts.push(t("core.addon.permission.upload", { maxMb: upload.maxMb }));
  return texts;
}
