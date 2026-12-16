// Installation aus dem Katalog für Marketplace, Dialog „Gerät hinzufügen“ und Inbox: Plan holen,
// im Bestätigungsdialog mit Abhängigkeiten, Stufen und Berechtigungen zeigen, dann installieren
// und die Texte neu laden. Dazu das Aktivieren installierter Addons (Addon-Seite und Inbox).
// Fehler gehen an den Aufrufer (dessen Fehlergrenze).
import type { AddonInfo, CatalogChannel, InstallPlan, PlanStep } from "@voltgate/sdk/schema";
import { html, nothing } from "lit";
import { api } from "../../api.js";
import type { ConfirmDialog } from "../../confirm-dialog.js";
import { store, t } from "../../store.js";
import { isThirdParty } from "./marketplace-entry.js";
import { permissionTexts } from "./permissions.js";

export interface CatalogInstall {
  id: string;
  channel: CatalogChannel;
  /** Anzeigename im Dialog */
  name: string;
  /** Beschriftung „Aktualisieren“ statt „Installieren“ */
  update?: boolean;
}

/** `true` nach der Installation, `false`, wenn der Nutzer abbricht */
export async function installFromCatalog(
  dialog: ConfirmDialog,
  request: CatalogInstall,
): Promise<boolean> {
  const body = { id: request.id, channel: request.channel };
  const plan = await api<InstallPlan>("/api/v1/marketplace/plan", { method: "POST", body });
  const confirmed = await dialog.ask({
    heading: t("shell.marketplace.planTitle", { name: request.name }),
    body: planBody(plan.steps),
    confirm: t(`shell.marketplace.${request.update ? "update" : "install"}`),
  });
  if (!confirmed) return false;
  await api("/api/v1/marketplace/install", { method: "POST", body: { ...body, confirm: true } });
  await store.reloadTexts();
  return true;
}

/**
 * Aktiviert ein installiertes Addon; braucht es eine Bestätigung der Berechtigungen, fragt erst
 * der Dialog. Liefert das aktive Addon bzw. `null`, wenn der Nutzer abbricht.
 */
export async function enableAddon(dialog: ConfirmDialog, id: string): Promise<AddonInfo | null> {
  const addon = await api<AddonInfo>(`/api/v1/addons/${id}`);
  if (addon.confirmRequired && !(await confirmPermissions(dialog, addon))) return null;
  const body = { enabled: true, ...(addon.confirmRequired ? { confirm: true } : {}) };
  const enabled = await api<AddonInfo>(`/api/v1/addons/${id}/enabled`, { method: "PUT", body });
  // Sprachpakete gelten nur für aktive Addons
  await store.reloadTexts();
  return enabled;
}

function confirmPermissions(dialog: ConfirmDialog, addon: AddonInfo): Promise<boolean> {
  return dialog.ask({
    heading: t("shell.addons.confirmTitle", { name: t(addon.name) }),
    body: html`<p>${t("shell.addons.confirmIntro")}</p>
      <ul data-testid="permissions">
        ${permissionTexts(addon).map((text) => html`<li>${text}</li>`)}
      </ul>`,
    confirm: t("shell.addons.enable"),
  });
}

/** Schritte des Plans: Aktion, Version, Stufe, Herkunft, Berechtigungen */
function planBody(steps: PlanStep[]) {
  const thirdParty = steps.some((step) => isThirdParty(step.tier));
  return html`${
      thirdParty
        ? html`<p class="warning" role="note">${t("shell.marketplace.thirdParty")}</p>`
        : nothing
    }
    <ol data-testid="plan">
      ${steps.map((step) => html`<li>${stepText(step)}${stepPermissions(step)}</li>`)}
    </ol>`;
}

function stepText(step: PlanStep): string {
  const params = {
    ...{ id: step.id, version: step.version, previous: step.previousVersion ?? "" },
    ...{ tier: t(`core.addon.tier.${step.tier}`), requiredBy: step.requiredBy ?? "" },
  };
  const text = t(`shell.marketplace.step.${step.action}`, params);
  return step.requiredBy ? `${text} ${t("shell.marketplace.step.requiredBy", params)}` : text;
}

function stepPermissions(step: PlanStep) {
  const texts = permissionTexts(step);
  if (texts.length === 0) return nothing;
  return html`<ul>
    ${texts.map((text) => html`<li>${text}</li>`)}
  </ul>`;
}
