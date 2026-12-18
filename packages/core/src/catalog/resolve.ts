// Installationsplan: Tiefensuche vom gewünschten Addon über `dependencies`; der gewählte Kanal gilt
// nur für dieses, Abhängigkeiten nehmen ihren installierten Kanal bzw. `stable`. Post-Order ergibt
// die Reihenfolge „Abhängigkeiten zuerst“. Konflikte brechen mit `plan-conflict` ab.
import { compareVersions, permissionsOf, satisfies } from "@voltgate/sdk/internal";
import type { CatalogChannel, CatalogRelease, PlanStep } from "@voltgate/sdk/schema";
import { AddonError } from "../addons/errors.js";
import type { InstalledAddon } from "../addons/store.js";
import {
  channelOf,
  findEntry,
  releaseFor,
  tierOf,
  type FoundEntry,
  type LoadedCatalog,
} from "./view.js";

/** Schritt mit dem Release für den Download (`null` bei `enable`) */
export interface ResolvedStep extends PlanStep {
  release: CatalogRelease | null;
}

export interface ResolveInput {
  loaded: LoadedCatalog[];
  installed: InstalledAddon[];
  api: string;
}

interface Visit {
  id: string;
  channel: CatalogChannel;
  requiredBy: string | null;
  range: string | null;
  path: string[];
}

export function resolvePlan(
  input: ResolveInput,
  id: string,
  channel: CatalogChannel,
): ResolvedStep[] {
  const steps = new Map<string, ResolvedStep>();
  new Resolver(input, steps).visit({ id, channel, requiredBy: null, range: null, path: [] });
  const plan = [...steps.values()];
  assertDependentsKeepWorking(plan, input.installed);
  return plan;
}

/** `reason` trägt die Erklärung in die Meldung der Oberfläche */
export function conflict(message: string, details: Record<string, unknown>): AddonError {
  return new AddonError("plan-conflict", message, { ...details, reason: message });
}

class Resolver {
  constructor(
    private readonly input: ResolveInput,
    private readonly steps: Map<string, ResolvedStep>,
  ) {}

  visit(visit: Visit): void {
    const { id, range, path } = visit;
    if (path.includes(id))
      throw conflict(`Dependency cycle: ${[...path, id].join(" → ")}`, { id, path });
    const planned = this.steps.get(id);
    if (planned) return assertInRange(planned.version, visit);
    const addon = this.installed(id);
    if (addon && range !== null && satisfies(addon.manifest.version, range)) {
      if (!addon.enabled) this.steps.set(id, enableStep(addon, visit.requiredBy));
      return;
    }
    const step = this.stepFor(visit, addon);
    this.visitDependencies(step, visit);
    this.steps.set(id, step);
  }

  /** Abhängigkeiten im installierten Kanal bzw. `stable` */
  private visitDependencies(step: ResolvedStep, visit: Visit): void {
    const dependencies = Object.entries(step.release?.manifest.dependencies ?? {});
    for (const [dependency, range] of dependencies) {
      const channel = channelOf(this.installed(dependency)?.channel ?? null);
      const path = [...visit.path, visit.id];
      this.visit({ id: dependency, channel, requiredBy: visit.id, range, path });
    }
  }

  private installed(id: string): InstalledAddon | null {
    return this.input.installed.find((a) => a.manifest.id === id) ?? null;
  }

  /** Release aus dem Katalog (Herkunft des Installierten zuerst), geprüft gegen Bereich und API */
  private stepFor(visit: Visit, addon: InstalledAddon | null): ResolvedStep {
    const found = findEntry(this.input.loaded, visit.id, addon?.catalog ?? null);
    if (!found) throw missing(visit);
    const picked = releaseFor(found.entry, visit.channel);
    if (!picked)
      throw conflict(`${visit.id} has no release in channel ${visit.channel}`, { id: visit.id });
    assertInRange(picked.release.version, visit);
    assertCompatible(picked.release, this.input.api);
    const previousVersion = addon?.manifest.version ?? null;
    if (previousVersion !== null) assertNewer(visit.id, picked.release.version, previousVersion);
    return toStep(visit, found, picked, previousVersion);
  }
}

function toStep(
  visit: Visit,
  found: FoundEntry,
  picked: { channel: CatalogChannel; release: CatalogRelease },
  previousVersion: string | null,
): ResolvedStep {
  const { release, channel } = picked;
  return {
    ...{ id: visit.id, version: release.version, previousVersion, channel },
    ...{ catalog: found.catalog.id, tier: tierOf(found), requiredBy: visit.requiredBy },
    action: previousVersion === null ? "install" : "update",
    permissions: permissionsOf(release.manifest),
    release,
  };
}

function enableStep(addon: InstalledAddon, requiredBy: string | null): ResolvedStep {
  const { id, version, permissions = {} } = addon.manifest;
  return {
    ...{ id, version, previousVersion: version, action: "enable", requiredBy, permissions },
    ...{ channel: channelOf(addon.channel), catalog: addon.catalog ?? "", tier: addon.tier },
    release: null,
  };
}

function missing(visit: Visit): AddonError {
  if (visit.requiredBy === null) {
    return new AddonError("not-in-catalog", `${visit.id} is not in any catalog`, { id: visit.id });
  }
  return conflict(`${visit.id} (needed by ${visit.requiredBy}) is not in any catalog`, {
    id: visit.id,
    requiredBy: visit.requiredBy,
  });
}

function assertInRange(version: string, visit: Visit): void {
  if (visit.range === null || satisfies(version, visit.range)) return;
  throw conflict(
    `${visit.requiredBy ?? "?"} needs ${visit.id} ${visit.range}, but the plan has ${version}`,
    { id: visit.id, range: visit.range, version, requiredBy: visit.requiredBy },
  );
}

function assertCompatible(release: CatalogRelease, api: string): void {
  const range = release.manifest.engines.voltgate;
  if (satisfies(api, range)) return;
  throw conflict(`${release.version} requires voltgate API ${range}, this is ${api}`, {
    range,
    api,
  });
}

/** Kein Downgrade über den Katalog; gleiche Version heißt „schon aktuell“ */
function assertNewer(id: string, version: string, installed: string): void {
  const order = compareVersions(version, installed);
  if (order > 0) return;
  if (order === 0) throw new AddonError("up-to-date", `${id} ${installed} is up to date`, { id });
  throw new AddonError("downgrade", `${id} ${installed} is newer than ${version}`, {
    id,
    installed,
    version,
  });
}

/** Ein Update darf installierte Addons außerhalb des Plans nicht brechen */
function assertDependentsKeepWorking(plan: ResolvedStep[], installed: InstalledAddon[]): void {
  const planned = new Set(plan.map((step) => step.id));
  for (const step of plan.filter((s) => s.action === "update")) {
    for (const addon of installed.filter((a) => !planned.has(a.manifest.id))) {
      const range = addon.manifest.dependencies?.[step.id];
      if (range === undefined || satisfies(step.version, range)) continue;
      throw conflict(
        `${addon.manifest.id} needs ${step.id} ${range}, the update brings ${step.version}`,
        {
          id: step.id,
          dependent: addon.manifest.id,
          range,
          version: step.version,
        },
      );
    }
  }
}
