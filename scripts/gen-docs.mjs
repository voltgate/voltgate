// Referenzabschnitte in docs/addon-development.md aus den TypeBox-Schemas (Manifest, Settings-Schema, RPC).
// Ohne Argument schreibt es die Abschnitte zwischen den Markern, mit `--check` vergleicht es nur (Teil von `npm run lint`).
import { build } from "esbuild";
import { mkdtempSync, rmSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import * as prettier from "prettier";
import { DESCRIPTIONS } from "./lib/doc-descriptions.mjs";

export const ROOT = resolve(import.meta.dirname, "..");
export const DOC = join(ROOT, "docs/addon-development.md");

const ENTRY = `
export { AddonManifest, AddonId } from "./packages/sdk/src/schema/manifest.ts";
export { CapabilityId } from "./packages/sdk/src/schema/capabilities.ts";
export { I18nKey, SettingField } from "./packages/sdk/src/schema/settings-schema.ts";
export { RPC_METHODS } from "./packages/sdk/src/schema/rpc.ts";
`;

/** Schemas aus den Quellen des SDK, als reines JSON Schema */
export async function loadSchemas(root = ROOT) {
  const dir = mkdtempSync(join(tmpdir(), "voltgate-docs-"));
  try {
    const outfile = join(dir, "schemas.mjs");
    await build({
      stdin: { contents: ENTRY, resolveDir: root, loader: "ts" },
      outfile,
      bundle: true,
      platform: "node",
      format: "esm",
      conditions: ["source"],
      logLevel: "error",
    });
    return JSON.parse(JSON.stringify(await import(pathToFileURL(outfile).href)));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// ---- Typbeschreibung ----

function namedPatterns(schemas) {
  return new Map([
    [schemas.I18nKey.pattern, "i18n-Schlüssel"],
    [schemas.CapabilityId.pattern, "Capability-ID"],
    [schemas.AddonId.pattern, "Addon-ID"],
  ]);
}

const code = (value) => `\`${String(value).replaceAll("|", "\\|")}\``;

function range(min, max, unit = "") {
  if (min !== undefined && max !== undefined) return `${min}–${max}${unit}`;
  if (min !== undefined) return `≥ ${min}${unit}`;
  return max !== undefined ? `≤ ${max}${unit}` : "";
}

function withRange(name, text) {
  return text ? `${name} (${text})` : name;
}

function stringText(schema, names) {
  if (names.has(schema.pattern)) return names.get(schema.pattern);
  if (schema.pattern) return `Text, Muster ${code(schema.pattern)}`;
  return withRange("Text", range(schema.minLength, schema.maxLength, " Zeichen"));
}

function numberText(schema) {
  const name = schema.type === "integer" ? "Ganzzahl" : "Zahl";
  if (schema.exclusiveMinimum !== undefined) return `${name} (> ${schema.exclusiveMinimum})`;
  return withRange(name, range(schema.minimum, schema.maximum));
}

function arrayText(schema, ctx) {
  const items = typeText(schema.items, ctx);
  const count = range(schema.minItems, schema.maxItems);
  return `Liste${count ? ` (${count})` : ""} von ${items}`;
}

function objectText(schema, ctx) {
  if (isSettingsSchema(schema)) return "[Settings-Schema](#referenz-settings-schema)";
  const [pattern, values] = Object.entries(schema.patternProperties ?? {})[0] ?? [];
  if (values)
    return `Zuordnung ${ctx.names.get(pattern) ?? "Schlüssel"} → ${typeText(values, ctx)}`;
  return ctx.seen?.get(JSON.stringify(schema)) ?? "Objekt";
}

/** Ab so vielen festen Werten nennt die Tabelle nur die Anzahl; die Beschreibung verweist auf die Liste */
const MAX_LISTED_VALUES = 12;

function unionText(schema, ctx) {
  if (schema.anyOf.every((option) => option.const !== undefined)) {
    if (schema.anyOf.length > MAX_LISTED_VALUES)
      return `einer von ${schema.anyOf.length} festen Werten`;
    return schema.anyOf.map((option) => code(option.const)).join(", ");
  }
  return schema.anyOf.map((option) => typeText(option, ctx)).join(" oder ");
}

/** Kurze deutsche Typangabe eines Schemas für die Tabellen */
export function typeText(schema, ctx) {
  if (schema.const !== undefined) return code(schema.const);
  if (schema.anyOf) return unionText(schema, ctx);
  const byType = {
    string: () => stringText(schema, ctx.names),
    number: () => numberText(schema),
    integer: () => numberText(schema),
    boolean: () => "ja/nein",
    array: () => arrayText(schema, ctx),
    object: () => objectText(schema, ctx),
  };
  return byType[schema.type]?.() ?? "beliebig";
}

function isSettingsSchema(schema) {
  const keys = Object.keys(schema.properties ?? {});
  return keys.length === 2 && keys.includes("groups") && keys.includes("fields");
}

// ---- Tabellen ----

function describe(section, key, ctx) {
  const text = ctx.descriptions[section]?.[key];
  ctx.used.add(`${section}:${key}`);
  if (text === undefined) throw new Error(`gen-docs: Beschreibung fehlt für ${section}:${key}`);
  return text;
}

function table(header, rows) {
  const line = (cells) => `| ${cells.join(" | ")} |`;
  return [line(header), line(header.map(() => "---")), ...rows.map(line)].join("\n");
}

/** Objekt oder Liste von Objekten, deren Felder eigene Zeilen bekommen */
function nestedObject(schema) {
  const target = schema.type === "array" ? schema.items : schema;
  if (target?.type !== "object" || !target.properties || isSettingsSchema(target)) return undefined;
  return { schema: target, prefix: schema.type === "array" ? "[]." : "." };
}

function manifestRows(schema, prefix, ctx, out) {
  const required = new Set(schema.required ?? []);
  for (const [key, prop] of Object.entries(schema.properties)) {
    const path = `${prefix}${key}`;
    const type = typeText(prop, ctx);
    const description = describe("manifest", path, ctx);
    out.push([code(path), type, required.has(key) ? "ja" : "", description]);
    const nested = nestedObject(prop);
    if (!nested || ctx.seen.has(JSON.stringify(nested.schema))) continue;
    ctx.seen.set(
      JSON.stringify(nested.schema),
      `wie ${code(`${path}${nested.prefix.slice(0, -1)}`)}`,
    );
    manifestRows(nested.schema, `${path}${nested.prefix}`, ctx, out);
  }
  return out;
}

function manifestSection(schemas, ctx) {
  const rows = manifestRows(schemas.AddonManifest, "", { ...ctx, seen: new Map() }, []);
  return table(["Feld", "Typ", "Pflicht", "Bedeutung"], rows);
}

function fieldsOf(variant) {
  const required = new Set(variant.required ?? []);
  return Object.entries(variant.properties).map(([key, prop]) => ({
    key,
    prop,
    required: required.has(key),
  }));
}

/** Eigenschaften, die alle Feldtypen gemeinsam haben (außer `type`) */
function commonKeys(variants) {
  const [first, ...rest] = variants.map((variant) => Object.keys(variant.properties));
  return first.filter((key) => key !== "type" && rest.every((keys) => keys.includes(key)));
}

function commonRows(variant, common, ctx) {
  return fieldsOf(variant)
    .filter(({ key }) => common.includes(key))
    .map(({ key, prop, required }) => [
      code(key),
      typeText(prop, ctx),
      required ? "ja" : "",
      describe("settings", key, ctx),
    ]);
}

function variantRow(variant, common, ctx) {
  const type = variant.properties.type.const;
  const extra = fieldsOf(variant)
    .filter(({ key }) => key !== "type" && !common.includes(key))
    .map(({ key, prop, required }) => `${code(key)}${required ? "" : "?"}: ${typeText(prop, ctx)}`);
  return [code(type), extra.join("<br>") || "–", describe("fieldTypes", type, ctx)];
}

function settingsSection(schemas, ctx) {
  const variants = schemas.SettingField.anyOf;
  const common = commonKeys(variants);
  const commonTable = table(
    ["Eigenschaft", "Typ", "Pflicht", "Bedeutung"],
    commonRows(variants[0], common, ctx),
  );
  const typeRows = variants.map((variant) => variantRow(variant, common, ctx));
  const typeTable = table(
    ["`type`", "Weitere Eigenschaften (`?` = optional)", "Wert und Darstellung"],
    typeRows,
  );
  return `Gemeinsame Eigenschaften aller Felder:\n\n${commonTable}\n\nFeldtypen:\n\n${typeTable}`;
}

function paramText(schema) {
  const props = Object.keys(schema?.properties ?? {});
  if (props.length === 0) return schema?.anyOf ? "siehe Schema" : "–";
  const required = new Set(schema.required ?? []);
  return props.map((key) => code(`${key}${required.has(key) ? "" : "?"}`)).join(", ");
}

const RPC_DIRECTIONS = [
  ["core", "Anfragen des Addons an den Core (`ctx.*`)"],
  ["addon", "Anfragen des Core an das Addon (von `defineAddon` beantwortet)"],
  ["coreEvents", "Ereignisse vom Addon an den Core"],
  ["addonEvents", "Ereignisse vom Core an das Addon"],
];

/** Methoden mit Ergebnis, Ereignisse ohne */
function rpcTable(direction, entries, ctx) {
  const methods = !direction.endsWith("Events");
  const rows = Object.entries(entries).map(([name, entry]) => [
    code(name),
    paramText(entry.params),
    ...(methods ? [paramText(entry.result)] : []),
    describe("rpc", `${direction}.${name}`, ctx),
  ]);
  const header = ["Name", "Parameter", ...(methods ? ["Ergebnis"] : []), "Bedeutung"];
  return table(header, rows);
}

function rpcSection(schemas, ctx) {
  return RPC_DIRECTIONS.map(
    ([direction, title]) =>
      `${title}:\n\n${rpcTable(direction, schemas.RPC_METHODS[direction], ctx)}`,
  ).join("\n\n");
}

// ---- Dokument ----

const SECTIONS = { manifest: manifestSection, settings: settingsSection, rpc: rpcSection };

function assertAllUsed({ descriptions, used }) {
  const stale = Object.entries(descriptions).flatMap(([section, texts]) =>
    Object.keys(texts)
      .map((key) => `${section}:${key}`)
      .filter((id) => !used.has(id)),
  );
  if (stale.length > 0)
    throw new Error(`gen-docs: Beschreibung ohne Schemafeld: ${stale.join(", ")}`);
}

function replaceSection(doc, name, body) {
  const start = `<!-- gen-docs:${name} -->`;
  const end = `<!-- /gen-docs:${name} -->`;
  const from = doc.indexOf(start);
  const to = doc.indexOf(end);
  if (from < 0 || to < from) throw new Error(`gen-docs: Marker ${start} … ${end} fehlen in ${DOC}`);
  return `${doc.slice(0, from + start.length)}\n\n${body}\n\n${doc.slice(to)}`;
}

/** Dokument mit aktuellen Referenzabschnitten, formatiert mit Prettier */
export async function generate(doc, schemas, descriptions = DESCRIPTIONS) {
  const ctx = { names: namedPatterns(schemas), used: new Set(), descriptions };
  let next = doc;
  for (const [name, render] of Object.entries(SECTIONS))
    next = replaceSection(next, name, render(schemas, ctx));
  assertAllUsed(ctx);
  const options = await prettier.resolveConfig(DOC);
  return prettier.format(next, { ...options, filepath: DOC });
}

async function main(args) {
  const doc = await readFile(DOC, "utf8");
  const next = await generate(doc, await loadSchemas());
  if (!args.includes("--check")) return writeFile(DOC, next);
  if (next === doc) return;
  process.stderr.write("docs/addon-development.md: Referenz veraltet, `npm run docs` ausführen\n");
  process.exitCode = 1;
}

if (import.meta.main) await main(process.argv.slice(2));
