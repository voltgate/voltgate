// Installation nach Plan: erst alle Pakete laden und prüfen (URL nur aus dem Index, Limit, sha256,
// id und Version), dann installieren; neue Addons danach der Reihe nach aktivieren. Scheitert die
// Installation, werden die frisch installierten wieder entfernt (alles oder nichts).
import { errorMessage, samePermissions } from "@voltgate/sdk/internal";
import { fetchBytes, verifySha256 } from "@voltgate/sdk/internal/node";
import type { AddonInfo, AddonPermissions } from "@voltgate/sdk/schema";
import { assertEngine } from "../addons/dependencies.js";
import { AddonError } from "../addons/errors.js";
import type { AddonManager } from "../addons/manager.js";
import { DEFAULT_LIMITS, readAddonZip, type AddonPackage } from "../addons/package.js";
import type { CoreLogger } from "../logger.js";
import type { ResolvedStep } from "./resolve.js";

export interface InstallerOptions {
  manager: AddonManager;
  logger: CoreLogger;
  fetch?: typeof fetch;
}

interface Download {
  step: ResolvedStep;
  pkg: AddonPackage;
}

export class PlanInstaller {
  constructor(private readonly opts: InstallerOptions) {}

  /** Führt den Plan aus; liefert die Infos aller beteiligten Addons */
  async run(plan: ResolvedStep[], confirm: boolean): Promise<AddonInfo[]> {
    assertConfirmed(plan, confirm);
    const downloads = await this.downloadAll(plan);
    await this.installAll(downloads);
    for (const step of plan.filter((s) => s.action !== "update")) {
      await this.opts.manager.setEnabled(step.id, true, true);
    }
    return plan.map((step) => this.opts.manager.info(step.id));
  }

  /** Nacheinander, damit höchstens ein Paket gleichzeitig unterwegs ist */
  private async downloadAll(plan: ResolvedStep[]): Promise<Download[]> {
    const downloads: Download[] = [];
    for (const step of plan) {
      if (step.release) downloads.push({ step, pkg: await this.download(step) });
    }
    return downloads;
  }

  private async download(step: ResolvedStep): Promise<AddonPackage> {
    const release = step.release!;
    const bytes = await fetchBytes(release.url, {
      fetch: this.opts.fetch,
      maxBytes: DEFAULT_LIMITS.maxBytes,
      timeoutMs: 60_000,
    });
    try {
      verifySha256(bytes, release.sha256, `${step.id} ${step.version}`);
    } catch (err) {
      throw new AddonError("checksum-mismatch", errorMessage(err), {
        id: step.id,
        url: release.url,
      });
    }
    const pkg = readAddonZip(bytes);
    assertMatches(step, pkg);
    assertEngine(pkg.manifest);
    return pkg;
  }

  private async installAll(downloads: Download[]): Promise<void> {
    const fresh: string[] = [];
    try {
      for (const { step, pkg } of downloads) {
        await this.opts.manager.install(pkg, installOptions(step));
        if (step.action === "install") fresh.push(step.id);
      }
    } catch (err) {
      await this.rollBack(fresh);
      throw err;
    }
  }

  /** Entfernt frisch installierte Addons; Fehler dabei nur ins Log, der Auslöser zählt */
  private async rollBack(ids: string[]): Promise<void> {
    for (const id of ids.reverse()) {
      await this.opts.manager.remove(id).catch((err: unknown) => {
        this.opts.logger.error("addon rollback failed", { addon: id, error: errorMessage(err) });
      });
    }
  }
}

function installOptions(step: ResolvedStep) {
  const { tier, channel, catalog } = step;
  return { source: "catalog" as const, tier, channel, catalog, enabled: false };
}

/** Id, Version und Berechtigungen des Pakets müssen zum Index passen */
function assertMatches(step: ResolvedStep, pkg: AddonPackage): void {
  const { id, version } = pkg.manifest;
  if (id === step.id && version === step.version) return assertSamePermissions(step, pkg);
  throw new AddonError(
    "package-mismatch",
    `Package from the catalog is ${id} ${version}, expected ${step.id} ${step.version}`,
    { id: step.id, expected: step.version, actual: `${id} ${version}` },
  );
}

/** Der Katalog darf keine Berechtigung des Pakets verschweigen (Dialog und Bestätigung hängen daran) */
function assertSamePermissions(step: ResolvedStep, pkg: AddonPackage): void {
  if (samePermissions(pkg.manifest.permissions ?? {}, step.permissions)) return;
  throw new AddonError(
    "package-mismatch",
    `Permissions of ${step.id} ${step.version} differ from the catalog`,
    { id: step.id, expected: step.permissions, actual: pkg.manifest.permissions ?? {} },
  );
}

/** Bestätigung nötig für Addons, die nicht offiziell sind, und für heikle Berechtigungen */
export function needsPlanConfirm(plan: ResolvedStep[]): boolean {
  return plan.some(
    (step) => step.tier !== "official" || (step.action !== "update" && sensitive(step.permissions)),
  );
}

function sensitive(permissions: AddonPermissions): boolean {
  return permissions.history === "write" || permissions.upload !== undefined;
}

function assertConfirmed(plan: ResolvedStep[], confirm: boolean): void {
  if (confirm || !needsPlanConfirm(plan)) return;
  throw new AddonError("confirm-required", "The installation plan needs confirmation", {
    steps: plan.map(({ id, version, tier, permissions }) => ({ id, version, tier, permissions })),
  });
}
