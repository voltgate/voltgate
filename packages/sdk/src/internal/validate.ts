// Validierung gegen TypeBox-Schemas mit lesbaren Pfaden, z. B. `devices[0].config.fields[2].type`
import type { TSchema } from "typebox";
import { Settings } from "typebox/system";
import { Value } from "typebox/value";

export interface SchemaIssue {
  /** Pfad im Wert, leer für die Wurzel */
  path: string;
  message: string;
}

interface RawError {
  keyword: string;
  schemaPath: string;
  instancePath: string;
  params: object;
  message: string;
}

/**
 * Fehler, die TypeBox für eine Prüfung sammelt (Standard 8). Eine Union mit 9 Zweigen braucht
 * mehr, damit der passende Zweig dabei ist; die Grenze schützt weiter vor riesigen Fehlerlisten.
 */
const MAX_ERRORS = 256;

/** Prüft `value`; leere Liste heißt gültig */
export function schemaIssues(schema: TSchema, value: unknown): SchemaIssue[] {
  const errors = collectErrors(schema, value).filter((e) => e.keyword !== "boolean");
  const issues = narrowUnions(errors).map((error) => ({
    path: readablePath(error.instancePath),
    message: issueMessage(error),
  }));
  return dedupe(issues);
}

/** Hebt die globale Grenze nur für diesen (synchronen) Aufruf an */
function collectErrors(schema: TSchema, value: unknown): RawError[] {
  const previous = Settings.Get().maxErrors;
  Settings.Set({ maxErrors: MAX_ERRORS });
  try {
    return Value.Errors(schema, value);
  } finally {
    Settings.Set({ maxErrors: previous });
  }
}

/** Eine Zeile pro Problem: `pfad: meldung` */
export function formatIssues(issues: SchemaIssue[]): string {
  return issues.map((i) => (i.path ? `${i.path}: ${i.message}` : i.message)).join("; ");
}

/** JSON-Pointer `/devices/0/config` → `devices[0].config` */
export function readablePath(pointer: string): string {
  const parts = pointer.split("/").slice(1).map(unescapePointer);
  return parts.reduce(
    (path, part) => (/^\d+$/.test(part) ? `${path}[${part}]` : path ? `${path}.${part}` : part),
    "",
  );
}

function unescapePointer(part: string): string {
  return part.replace(/~1/g, "/").replace(/~0/g, "~");
}

/**
 * Bei einer gescheiterten Union meldet TypeBox die Fehler aller Zweige. Behalten werden nur die
 * Fehler des Zweigs, dessen Diskriminator (`const`, z. B. `type`) passt; passt keiner, bleibt
 * eine Meldung „muss einer von … sein“ am Diskriminator.
 */
function narrowUnions(errors: RawError[]): RawError[] {
  const unions = errors
    .filter((e) => e.keyword === "anyOf")
    .sort((a, b) => a.schemaPath.length - b.schemaPath.length);
  let result = errors.filter((e) => e.keyword !== "anyOf");
  for (const union of unions) {
    const prefix = `${union.schemaPath}/anyOf/`;
    const inside = result.filter((e) => e.schemaPath.startsWith(prefix));
    // Leer: Die Union lag in einem bereits verworfenen Zweig
    if (inside.length === 0) continue;
    const outside = result.filter((e) => !e.schemaPath.startsWith(prefix));
    result = [...outside, ...pickBranch(inside, union, prefix)];
  }
  return result;
}

function pickBranch(inside: RawError[], union: RawError, prefix: string): RawError[] {
  const branches = new Map<string, RawError[]>();
  for (const error of inside) {
    const branch = error.schemaPath.slice(prefix.length).split("/")[0] ?? "";
    branches.set(branch, [...(branches.get(branch) ?? []), error]);
  }
  const isDiscriminator = (e: RawError) =>
    e.keyword === "const" && isSameOrChild(e.instancePath, union.instancePath);
  const matching = [...branches.values()].find((list) => !list.some(isDiscriminator));
  if (matching) return matching;
  return [oneOfError(inside.filter(isDiscriminator), union)];
}

function isSameOrChild(path: string, parent: string): boolean {
  if (path === parent) return true;
  return path.startsWith(`${parent}/`) && !path.slice(parent.length + 1).includes("/");
}

/** Eine Meldung mit allen erlaubten Werten am (ersten) Diskriminator */
function oneOfError(consts: RawError[], union: RawError): RawError {
  const first = consts[0];
  if (!first) return union;
  const allowed = consts
    .filter((e) => e.instancePath === first.instancePath)
    .map((e) => JSON.stringify((e.params as { allowedValue?: unknown }).allowedValue));
  return { ...first, keyword: "enum", message: `must be one of ${allowed.join(", ")}` };
}

function issueMessage(error: RawError): string {
  const params = error.params as { additionalProperties?: string[] };
  if (error.keyword === "additionalProperties" && params.additionalProperties) {
    return `unknown properties ${params.additionalProperties.join(", ")}`;
  }
  return error.message;
}

function dedupe(issues: SchemaIssue[]): SchemaIssue[] {
  const seen = new Set<string>();
  return issues.filter(
    (i) => !seen.has(`${i.path}|${i.message}`) && seen.add(`${i.path}|${i.message}`),
  );
}
