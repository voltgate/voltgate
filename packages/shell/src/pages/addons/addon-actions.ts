// Aktionen an einem installierten Addon für Liste, Strategien und Addon-Seite: aktivieren (mit
// Bestätigung der Berechtigungen), deaktivieren, aktualisieren, Kanal wechseln, entfernen.
// Fehler gehen an den Aufrufer (dessen Fehlergrenze).
import type { AddonInfo, CatalogChannel, MarketplaceInstallResult } from "@voltgate/sdk/schema";
import { html } from "lit";
import { api, ApiError } from "../../api.js";
import type { ConfirmDialog } from "../../confirm-dialog.js";
import { store, t } from "../../store.js";
import { enableAddon } from "./marketplace-install.js";

/** Neuer Zustand des Addons bzw. `null`, wenn der Nutzer das Aktivieren abbricht */
export async function setAddonEnabled(
  dialog: ConfirmDialog,
  addon: AddonInfo,
  enabled: boolean,
): Promise<AddonInfo | null> {
  if (enabled) return enableAddon(dialog, addon.id);
  const path = `/api/v1/addons/${addon.id}/enabled`;
  const updated = await api<AddonInfo>(path, { method: "PUT", body: { enabled: false } });
  // Sprachpakete gelten nur für aktive Addons
  await store.reloadTexts();
  return updated;
}

/**
 * Update im Kanal; verlangt der Core eine Bestätigung, wird nachgefragt. Liefert die installierte Version
 * bzw. `null` bei Abbruch. `onRunning` meldet, ob gerade installiert wird: nicht, solange der Dialog fragt.
 */
export async function updateAddon(
  dialog: ConfirmDialog,
  addon: AddonInfo,
  onRunning: (running: boolean) => void = () => undefined,
): Promise<string | null> {
  let result: MarketplaceInstallResult;
  onRunning(true);
  try {
    result = await postUpdate(addon.id, {});
  } catch (err) {
    onRunning(false);
    if (!(err instanceof ApiError && err.code === "confirm-required")) throw err;
    if (!(await confirmUpdate(dialog, addon))) return null;
    onRunning(true);
    result = await postUpdate(addon.id, { confirm: true });
  }
  await store.reloadTexts();
  return result.installed.find((each) => each.id === addon.id)?.version ?? addon.version;
}

function postUpdate(id: string, body: { confirm?: true }): Promise<MarketplaceInstallResult> {
  return api<MarketplaceInstallResult>(`/api/v1/addons/${id}/update`, { method: "POST", body });
}

function confirmUpdate(dialog: ConfirmDialog, addon: AddonInfo): Promise<boolean> {
  return dialog.ask({
    heading: t("shell.addons.updateTitle", { name: t(addon.name) }),
    body: html`<p class="warning">${t("shell.marketplace.thirdParty")}</p>`,
    confirm: t("shell.marketplace.update"),
  });
}

export function setAddonChannel(addon: AddonInfo, channel: CatalogChannel): Promise<AddonInfo> {
  const path = `/api/v1/addons/${addon.id}/channel`;
  return api<AddonInfo>(path, { method: "PUT", body: { channel } });
}

/** Entfernen nach Bestätigung; `false` bei Abbruch */
export async function removeAddon(dialog: ConfirmDialog, addon: AddonInfo): Promise<boolean> {
  const confirmed = await dialog.ask({
    heading: t("shell.addons.removeTitle", { name: t(addon.name) }),
    body: html`<p>${t("shell.addons.removeIntro")}</p>`,
    confirm: t("shell.addons.remove"),
    danger: true,
  });
  if (!confirmed) return false;
  await api(`/api/v1/addons/${addon.id}`, { method: "DELETE" });
  await store.reloadTexts();
  return true;
}

/** Ereignisse an die Seite „Addons“: ein Addon ersetzen bzw. alles neu laden */
export function replaceEvent(addon: AddonInfo): CustomEvent<AddonInfo> {
  return new CustomEvent("voltgate-addon-replace", {
    detail: addon,
    bubbles: true,
    composed: true,
  });
}

export function reloadEvent(): CustomEvent<void> {
  return new CustomEvent("voltgate-addons-reload", { bubbles: true, composed: true });
}
