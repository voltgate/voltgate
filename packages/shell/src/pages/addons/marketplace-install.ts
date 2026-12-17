// Installation aus dem Katalog für Marketplace, Dialog „Gerät hinzufügen“ und Inbox: Plan holen,
// im Bestätigungsdialog nach `m_install` zeigen (Herkunft, Version, „Was passiert“, „Das Addon darf“),
// dann installieren und die Texte neu laden. Dazu das Aktivieren installierter Addons (Addon-Seite und Inbox).
// Fehler gehen an den Aufrufer (dessen Fehlergrenze).
import type { AddonInfo, CatalogChannel, InstallPlan, PlanStep } from "@voltgate/sdk/schema";
import { html, nothing } from "lit";
import { api } from "../../api.js";
import type { ConfirmDialog } from "../../confirm-dialog.js";
import { store, t } from "../../store.js";
import { originOf } from "./addon-model.js";
import { isThirdParty } from "./marketplace-entry.js";
import { permissionItems, type PermissionItem } from "./permissions.js";

export interface CatalogInstall {
  id: string;
  channel: CatalogChannel;
  /** Anzeigename im Dialog */
  name: string;
  /** Beschriftung „Aktualisieren“ statt „Installieren und aktivieren“ */
  update?: boolean;
  /** Lizenz aus dem Katalog, falls bekannt */
  license?: string;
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
    body: planBody(plan.steps, request),
    confirm: t(`shell.marketplace.${request.update ? "update" : "installAndEnable"}`),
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
      <ul class="perms" data-testid="permissions">
        ${permissionItems(addon).map((item) => perm(item.icon, item.text, ""))}
      </ul>`,
    confirm: t("shell.addons.enable"),
  });
}

/** Kopf (Herkunft, Version, Lizenz), Hinweis „von Dritten“, Schritte und Berechtigungen */
function planBody(steps: PlanStep[], request: CatalogInstall) {
  const main = steps.find((step) => step.requiredBy === null) ?? steps[0];
  const thirdParty = steps.some((step) => isThirdParty(step.tier));
  return html`${main ? planHead(main, request.license) : nothing}
    ${
      thirdParty
        ? html`<p class="warning" role="note">${t("shell.marketplace.thirdParty")}</p>`
        : nothing
    }
    <h3 class="sub">${t("shell.marketplace.whatHappens")}</h3>
    <ol class="perms" data-testid="plan">
      ${steps.map((step) => perm("download", stepText(step), stepNote(step, steps.length)))}
    </ol>
    ${permissionList(steps)}`;
}

function planHead(step: PlanStep, license: string | undefined) {
  const { origin, variant } = originOf({ source: "catalog", tier: step.tier });
  const version = t("shell.marketplace.versionOf", { version: step.version });
  return html`<p class="row">
    <voltgate-badge variant=${variant}>${t(`shell.addons.origin.${origin}`)}</voltgate-badge>
    <span class="muted">${license ? `${version} · ${license}` : version}</span>
  </p>`;
}

/** Zusatz zu einem Schritt: für wen er mitinstalliert wird bzw. „keine weiteren Addons nötig“ */
function stepNote(step: PlanStep, count: number): string {
  if (step.requiredBy)
    return t("shell.marketplace.step.requiredBy", { requiredBy: step.requiredBy });
  return count === 1 ? t("shell.marketplace.noDependencies") : "";
}

/** „Das Addon darf“: Berechtigungen aller Schritte, jede einmal */
function permissionList(steps: PlanStep[]) {
  const items = steps.flatMap((step) => permissionItems(step));
  const unique = items.filter((item, i) => items.findIndex((x) => x.text === item.text) === i);
  return html`<h3 class="sub">${t("shell.marketplace.mayDo")}</h3>
    ${
      unique.length === 0
        ? html`<p class="muted">${t("shell.marketplace.noPermissions")}</p>`
        : html`<ul class="perms" data-testid="permissions">
            ${unique.map((item: PermissionItem) => perm(item.icon, item.text, ""))}
          </ul>`
    }`;
}

function perm(icon: string, text: string, note: string) {
  return html`<li class="perm">
    <voltgate-icon name=${icon} size="17"></voltgate-icon>
    <span>${text}${note ? html`<small>${note}</small>` : nothing}</span>
  </li>`;
}

function stepText(step: PlanStep): string {
  const params = {
    ...{ id: step.id, version: step.version, previous: step.previousVersion ?? "" },
    ...{ tier: t(`core.addon.tier.${step.tier}`), requiredBy: step.requiredBy ?? "" },
  };
  return t(`shell.marketplace.step.${step.action}`, params);
}
