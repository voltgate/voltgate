// Prüfung von voltgate-addon.json (Core, CLI, Katalog): Schema, Pfade, Verweise; Fehler mit Pfad
import type { CapabilityDef } from "../schema/capabilities.js";
import { CORE_CAPABILITIES } from "../schema/core-capabilities.js";
import {
  ADDON_ID_PATTERN,
  AddonManifest,
  MANIFEST_FILE,
  type DeviceTypeDef,
  type ReplacedDeviceType,
  type StrategyDef,
  type StrategyTargetType,
  type ViewDef,
} from "../schema/manifest.js";
import type { SettingsSchema, SettingValue, SettingValues } from "../schema/settings-schema.js";
import { functionProblem, usedCapabilities, type AssetFn } from "./asset-capability.js";
import { HttpError } from "./errors.js";
import { isValidRange } from "./semver.js";
import { fieldOf, valueError } from "./settings.js";
import { schemaIssues, type SchemaIssue } from "./validate.js";

const ADDON_ID = new RegExp(ADDON_ID_PATTERN);

export function isValidAddonId(id: string): boolean {
  return ADDON_ID.test(id);
}

/** Prüft das Manifest; der erste Fehler steht in der Meldung, alle in `details.issues` */
export function parseManifest(raw: unknown): AddonManifest {
  const issues = schemaIssues(AddonManifest, raw);
  if (issues.length === 0) issues.push(...manifestProblems(raw as AddonManifest));
  const first = issues[0];
  if (first) throw manifestInvalid(first.path, first.message, issues);
  return raw as AddonManifest;
}

/** `manifest-invalid` mit dem Feld, z. B. `settings.fields[2].type` */
export function manifestInvalid(
  field: string,
  problem: string,
  issues: SchemaIssue[] = [],
): HttpError {
  const where = field || MANIFEST_FILE;
  return new HttpError(422, "manifest-invalid", `Invalid manifest: ${where}: ${problem}`, {
    field,
    issues,
  });
}

/** Relativer Pfad ohne `..`, Backslash, Laufwerksbuchstaben oder `__proto__` */
export function isSafeRelativePath(path: string): boolean {
  if (path === "" || path.startsWith("/") || path.includes("\\") || /^[a-zA-Z]:/.test(path)) {
    return false;
  }
  return path.split("/").every((segment) => segment !== ".." && segment !== "__proto__");
}

/** Prüfungen über das Schema hinaus: Namensraum, Bereiche, Laufzeit, Pfade, Verweise */
export function manifestProblems(manifest: AddonManifest): SchemaIssue[] {
  return [
    ...namespaceProblems(manifest),
    ...rangeProblems(manifest),
    ...runtimeProblems(manifest),
    ...pathProblems(manifest),
    ...settingsProblems(manifest.settings, "settings"),
    ...deviceProblems(manifest),
    ...capabilityProblems(manifest),
    ...viewProblems(manifest),
    ...strategyProblems(manifest),
    ...localeProblems(manifest),
  ];
}

function namespaceProblems({ id, name, description }: AddonManifest): SchemaIssue[] {
  const prefix = `${id}.`;
  return [
    ...(name.startsWith(prefix) ? [] : [issue("name", `must start with "${prefix}"`)]),
    ...(description.startsWith(prefix)
      ? []
      : [issue("description", `must start with "${prefix}"`)]),
  ];
}

function rangeProblems(manifest: AddonManifest): SchemaIssue[] {
  const problems: SchemaIssue[] = [];
  if (!isValidRange(manifest.engines.voltgate))
    problems.push(issue("engines.voltgate", "invalid range"));
  for (const [dep, range] of Object.entries(manifest.dependencies ?? {})) {
    if (dep === manifest.id)
      problems.push(issue(`dependencies.${dep}`, "must not be the addon itself"));
    else if (!isValidRange(range)) problems.push(issue(`dependencies.${dep}`, "invalid range"));
  }
  return problems;
}

function runtimeProblems(manifest: AddonManifest): SchemaIssue[] {
  const runtime = manifest.runtime ?? (manifest.process ? "process" : "worker");
  if (runtime === "process") {
    if (!manifest.process) return [issue("process", 'required for runtime "process"')];
    return manifest.worker ? [issue("worker", 'not allowed with runtime "process"')] : [];
  }
  if (manifest.process) return [issue("process", 'requires runtime "process"')];
  if (manifest.runtime === "worker" && !manifest.worker) return [issue("worker", "required")];
  if (manifest.worker && !/\.m?js$/.test(manifest.worker)) {
    return [issue("worker", "must be a .mjs or .js file")];
  }
  return [];
}

function pathProblems(manifest: AddonManifest): SchemaIssue[] {
  return packagePaths(manifest)
    .filter(({ path }) => !isSafeRelativePath(path))
    .map(({ field }) => issue(field, "must be a relative path inside the package"));
}

/** Alle Dateien, auf die das Manifest verweist, mit ihrem Feld */
export function packagePaths(manifest: AddonManifest): { field: string; path: string }[] {
  const paths = manifest.worker ? [{ field: "worker", path: manifest.worker }] : [];
  for (const [platform, path] of Object.entries(manifest.process?.bin ?? {})) {
    paths.push({ field: `process.bin.${platform}`, path });
  }
  (manifest.views ?? []).forEach((view, index) =>
    paths.push({ field: `views[${index}].module`, path: view.module }),
  );
  return paths;
}

function deviceProblems(manifest: AddonManifest): SchemaIssue[] {
  const devices = manifest.devices ?? [];
  const problems = duplicates(
    devices.map((d) => d.type),
    (i) => `devices[${i}].type`,
  );
  devices.forEach((device, index) => {
    problems.push(...settingsProblems(device.config, `devices[${index}].config`));
    device.provides.forEach((id, at) => {
      if (!isKnownCapability(manifest, id))
        problems.push(issue(`devices[${index}].provides[${at}]`, `unknown capability "${id}"`));
    });
  });
  return [...problems, ...replacesProblems(devices), ...assetsProblems(devices)];
}

/** Vorgeschlagene Geräte: jede Funktion passt zu `provides` und belegt eigene Capabilities */
function assetsProblems(devices: readonly DeviceTypeDef[]): SchemaIssue[] {
  return devices.flatMap((device, index) => {
    const earlier: { function: AssetFn }[] = [];
    return (device.assets ?? []).flatMap((fn, at) => {
      const problem = functionProblem(
        fn,
        device.provides,
        usedCapabilities(earlier, device.provides),
        false,
      );
      earlier.push({ function: fn });
      const path = `devices[${index}].assets[${at}]`;
      if (problem === "function-invalid")
        return [issue(path, `does not fit provides of ${device.type}`)];
      return problem ? [issue(path, "shares a capability with an earlier entry")] : [];
    });
  });
}

/** Ersetzte Typen: kein eigener Typ, nicht doppelt, `provides` ⊆ Typ, `config` mit Feldern des Typs */
function replacesProblems(devices: readonly DeviceTypeDef[]): SchemaIssue[] {
  const own = new Set(devices.map((device) => device.type));
  const seen = new Set<string>();
  return devices.flatMap((device, index) =>
    (device.replaces ?? []).flatMap((entry, at) => {
      const path = `devices[${index}].replaces[${at}]`;
      const clash = own.has(entry.type) ? "is a device type of this addon" : null;
      const twice = seen.has(entry.type) ? "is replaced twice" : null;
      seen.add(entry.type);
      const typeIssues = [clash, twice].flatMap((p) => (p ? [issue(`${path}.type`, p)] : []));
      return [...typeIssues, ...replacedEntryProblems(device, entry, path)];
    }),
  );
}

function replacedEntryProblems(
  device: DeviceTypeDef,
  entry: ReplacedDeviceType,
  path: string,
): SchemaIssue[] {
  const problems = entry.provides
    .filter((id) => !device.provides.includes(id))
    .map((id) => issue(`${path}.provides`, `"${id}" is not in provides of ${device.type}`));
  if (entry.provides.length === 0 && device.provides.length > 0)
    problems.push(issue(`${path}.provides`, "must not be empty"));
  for (const [key, value] of Object.entries(entry.config ?? {})) {
    const problem = configValueProblem(device, key, value);
    if (problem) problems.push(issue(`${path}.config.${key}`, problem));
  }
  return problems;
}

/** Wert aus `replaces[].config`: Feld des Typs, kein Secret, gültig (Pflicht gilt nicht) */
function configValueProblem(
  device: DeviceTypeDef,
  key: string,
  value: SettingValue,
): string | null {
  const field = fieldOf(device.config ?? { fields: [] }, key);
  if (!field) return `no field "${key}" in ${device.type}`;
  if (field.type === "secret") return "secret fields cannot be set";
  const error = valueError(field, value);
  return error ? `invalid value (${error.code})` : null;
}

/** Ersetzte Typen eines Addons: alter Typ → neuer Typ mit `provides` und `config` */
export function replacedTypes(
  manifest: AddonManifest,
): Map<string, { type: string; provides: string[]; config: SettingValues }> {
  const map = new Map<string, { type: string; provides: string[]; config: SettingValues }>();
  for (const device of manifest.devices ?? []) {
    for (const entry of device.replaces ?? [])
      map.set(entry.type, {
        type: device.type,
        provides: entry.provides,
        config: entry.config ?? {},
      });
  }
  return map;
}

/** Core-Capability, eigene oder eine aus dem Namensraum einer Abhängigkeit */
function isKnownCapability(manifest: AddonManifest, id: string): boolean {
  if (CORE_CAPABILITIES.some((capability) => capability.id === id)) return true;
  if ((manifest.capabilities ?? []).some((capability) => capability.id === id)) return true;
  return Object.keys(manifest.dependencies ?? {}).some((dep) => id.startsWith(`${dep}.`));
}

/** Eigene Capabilities: Namensraum `<id>.`, eindeutige Schlüssel, gültige Bestätigungen */
function capabilityProblems(manifest: AddonManifest): SchemaIssue[] {
  const capabilities = manifest.capabilities ?? [];
  const problems = duplicates(
    capabilities.map((c) => c.id),
    (i) => `capabilities[${i}].id`,
  );
  capabilities.forEach((capability, index) => {
    const path = `capabilities[${index}]`;
    if (!capability.id.startsWith(`${manifest.id}.`))
      problems.push(issue(`${path}.id`, `must start with "${manifest.id}."`));
    problems.push(...capabilityShapeProblems(capability, path));
  });
  return problems;
}

function capabilityShapeProblems(capability: CapabilityDef, path: string): SchemaIssue[] {
  const keys = capability.datapoints.map((d) => d.key);
  const commands = capability.commands ?? [];
  const problems = [
    ...duplicates(keys, (i) => `${path}.datapoints[${i}].key`),
    ...duplicates(
      commands.map((c) => c.name),
      (i) => `${path}.commands[${i}].name`,
    ),
  ];
  commands.forEach((command, index) => {
    for (const [datapoint, arg] of Object.entries(command.confirms ?? {})) {
      const where = `${path}.commands[${index}].confirms.${datapoint}`;
      if (!keys.includes(datapoint)) problems.push(issue(where, "unknown datapoint"));
      if (!command.args.some((a) => a.key === arg)) problems.push(issue(where, "unknown argument"));
    }
  });
  return problems;
}

/** Elemente eindeutig und im Namensraum `<id>-`, Seiten mit Label und eindeutigem Pfad */
function viewProblems(manifest: AddonManifest): SchemaIssue[] {
  const views = manifest.views ?? [];
  const pages = views.flatMap((view, index) => (view.slot === "page" ? [index] : []));
  return [
    ...duplicates(
      views.map((v) => v.element),
      (i) => `views[${i}].element`,
    ),
    ...duplicates(
      pages.map((i) => views[i]?.path ?? ""),
      (k) => `views[${pages[k]}].path`,
    ),
    ...views.flatMap((view, index) => viewDefProblems(manifest, view, `views[${index}]`)),
  ];
}

function viewDefProblems(manifest: AddonManifest, view: ViewDef, path: string): SchemaIssue[] {
  const problems: SchemaIssue[] = [];
  if (!view.element.startsWith(`${manifest.id}-`))
    problems.push(issue(`${path}.element`, `must start with "${manifest.id}-"`));
  if (view.slot === "page" && !view.label)
    problems.push(issue(`${path}.label`, "required for pages"));
  view.requires?.forEach((id, at) => {
    if (!isKnownCapability(manifest, id))
      problems.push(issue(`${path}.requires[${at}]`, `unknown capability "${id}"`));
  });
  return problems;
}

/** Eindeutige IDs, bekannte Capabilities, Config nur für genannte Ziele und ohne Secrets */
function strategyProblems(manifest: AddonManifest): SchemaIssue[] {
  const strategies = manifest.strategies ?? [];
  const problems = duplicates(
    strategies.map((s) => s.id),
    (i) => `strategies[${i}].id`,
  );
  strategies.forEach((strategy, index) => {
    const path = `strategies[${index}]`;
    strategy.uses.forEach((id, at) => {
      if (!isKnownCapability(manifest, id))
        problems.push(issue(`${path}.uses[${at}]`, `unknown capability "${id}"`));
    });
    problems.push(...strategyConfigProblems(strategy, path));
  });
  return problems;
}

function strategyConfigProblems(strategy: StrategyDef, path: string): SchemaIssue[] {
  const problems: SchemaIssue[] = [];
  for (const [target, schema] of Object.entries(strategy.config ?? {})) {
    const where = `${path}.config.${target}`;
    if (!strategy.targets.includes(target as StrategyTargetType))
      problems.push(issue(where, "target not listed in targets"));
    problems.push(...settingsProblems(schema, where));
    schema?.fields.forEach((field, at) => {
      if (field.type === "secret")
        problems.push(issue(`${where}.fields[${at}].type`, "secrets belong to the addon settings"));
    });
  }
  return problems;
}

function localeProblems(manifest: AddonManifest): SchemaIssue[] {
  const isLocale = manifest.categories.includes("locale");
  if (isLocale && !manifest.locales?.length)
    return [issue("locales", 'required for category "locale"')];
  if (!isLocale && manifest.locales)
    return [issue("locales", 'only allowed for category "locale"')];
  return [];
}

/** Eindeutige Schlüssel, bekannte Gruppen, `visibleIf` auf ein früheres Feld, gültige Defaults */
export function settingsProblems(schema: SettingsSchema | undefined, base: string): SchemaIssue[] {
  if (!schema) return [];
  const groups = new Set((schema.groups ?? []).map((group) => group.id));
  const problems = duplicates(
    schema.fields.map((f) => f.key),
    (i) => `${base}.fields[${i}].key`,
  );
  schema.fields.forEach((field, index) => {
    const path = `${base}.fields[${index}]`;
    if (field.group && !groups.has(field.group))
      problems.push(issue(`${path}.group`, "unknown group"));
    const earlier = schema.fields.slice(0, index).map((f) => f.key);
    if (field.visibleIf && !earlier.includes(field.visibleIf.field)) {
      problems.push(issue(`${path}.visibleIf.field`, "must name an earlier field"));
    }
    problems.push(...fieldProblems(field, path));
  });
  return problems;
}

function fieldProblems(field: SettingsSchema["fields"][number], path: string): SchemaIssue[] {
  if (field.type === "select" && field.default !== undefined) {
    const known = field.options.some((option) => option.value === field.default);
    if (!known) return [issue(`${path}.default`, "must be one of the options")];
  }
  if ((field.type === "number" || field.type === "duration") && rangeInverted(field)) {
    return [issue(`${path}.max`, "must not be below min")];
  }
  if (field.type === "string" && field.pattern !== undefined && !compiles(field.pattern)) {
    return [issue(`${path}.pattern`, "invalid regular expression")];
  }
  return [];
}

function rangeInverted(field: { min?: number; max?: number }): boolean {
  return field.min !== undefined && field.max !== undefined && field.max < field.min;
}

function compiles(pattern: string): boolean {
  try {
    new RegExp(pattern, "u");
    return true;
  } catch {
    return false;
  }
}

function duplicates(values: string[], pathOf: (index: number) => string): SchemaIssue[] {
  return values.flatMap((value, index) =>
    values.indexOf(value) === index ? [] : [issue(pathOf(index), `"${value}" is duplicated`)],
  );
}

function issue(path: string, message: string): SchemaIssue {
  return { path, message };
}
