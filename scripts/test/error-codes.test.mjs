// ADR-021: Jeder Fehlercode aus Core, Updater und SDK hat `core.error.<code>` in de und en. Gelesen wird
// der Syntaxbaum, damit auch mehrzeilige Aufrufe zählen und keiner ohne Literal unbemerkt bleibt.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../..");
const SOURCES = ["packages/core/src", "packages/sdk/src", "packages/updater/src"];
/** Fakes für Tests von Addons; ihre Codes kommen nie in die Oberfläche */
const IGNORED = "packages/sdk/src/testing/";

/** Fehlerklasse → Stelle des Codes in den Argumenten */
const CODE_ARGUMENT = { HttpError: 1, AddonError: 0, DeviceError: 0, RpcError: 0 };
const CODE_UNIONS = ["AddonErrorCode", "DeviceErrorCode", "UpdateErrorCode"];

/** Aufrufe ohne Literal: Datei und Ausdruck → mögliche Codes */
const DYNAMIC = {
  // Schlüssel von `PROBLEMS`
  "packages/core/src/assets/asset-check.ts: problem": [
    ...["function-invalid", "capability-in-use", "grid-exists"],
  ],
  // Code der Gegenseite; dort entsteht er mit einem Literal bzw. im Addon
  "packages/sdk/src/internal/rpc-channel.ts: error.code": [],
  // Union `UpdateErrorCode`
  "packages/updater/src/errors.ts: code": [],
};

/** Codes und Aufrufe ohne Literal in einem Quelltext */
function scan(file, text) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const found = { codes: [], dynamic: [] };
  const visit = (node) => {
    if (ts.isNewExpression(node)) scanError(node, found);
    if (ts.isTypeAliasDeclaration(node) && CODE_UNIONS.includes(node.name.text))
      found.codes.push(...unionCodes(node));
    if (ts.isObjectLiteralExpression(node)) found.codes.push(...bodyCodes(node));
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { codes: found.codes, dynamic: found.dynamic.map((arg) => `${file}: ${arg}`) };
}

function scanError(node, found) {
  const index = CODE_ARGUMENT[node.expression.getText()];
  if (index === undefined) return;
  const argument = node.arguments?.[index];
  if (argument && ts.isStringLiteralLike(argument)) found.codes.push(argument.text);
  else found.dynamic.push(argument?.getText() ?? "");
}

function unionCodes(alias) {
  const members = ts.isUnionTypeNode(alias.type) ? alias.type.types : [alias.type];
  return members.map((member) => member.literal.text);
}

/** Antworten ohne Fehlerklasse: `{ code: "…", message: … }` */
function bodyCodes(node) {
  const property = (name) => node.properties.find((each) => each.name?.getText() === name);
  const code = property("code");
  if (!code || !property("message") || !ts.isPropertyAssignment(code)) return [];
  return ts.isStringLiteralLike(code.initializer) ? [code.initializer.text] : [];
}

function scanSources() {
  const files = SOURCES.flatMap((dir) =>
    readdirSync(join(ROOT, dir), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith(".ts"))
      .map((entry) => relative(ROOT, join(entry.parentPath, entry.name))),
  ).filter((file) => !file.startsWith(IGNORED));
  const results = files.map((file) => scan(file, readFileSync(join(ROOT, file), "utf8")));
  return {
    codes: [...new Set(results.flatMap((each) => each.codes))],
    dynamic: results.flatMap((each) => each.dynamic),
  };
}

const messages = (lang) =>
  JSON.parse(readFileSync(join(ROOT, `packages/core/i18n/${lang}.json`), "utf8"));

/** Flache Schlüssel mit ihren Platzhaltern */
function placeholders(value, prefix = "") {
  return Object.entries(value).flatMap(([key, text]) =>
    typeof text === "string"
      ? [[`${prefix}${key}`, [...new Set(text.match(/\{\w+\}/g) ?? [])].sort().join(" ")]]
      : placeholders(text, `${prefix}${key}.`),
  );
}

const missing = (codes, texts) => codes.filter((code) => !Object.hasOwn(texts, code)).sort();

describe("Fehlercodes", () => {
  const found = scanSources();

  it("erkennt mehrzeilige Aufrufe, Unions, Antworten und Aufrufe ohne Literal", () => {
    const text = `
      type AddonErrorCode = | "zip-slip" | "downgrade";
      throw new HttpError(
        409,
        "multi-line",
        "text",
      );
      throw new RpcError("not-ready", "x");
      reply.send({ code: "in-body", message: "x" });
      const field = { code: "min", params: {} };
      throw new HttpError(422, problem, "x");
      throw new Error("kein Code");`;
    const result = scan("a.ts", text);
    expect(result.codes).toEqual(["zip-slip", "downgrade", "multi-line", "not-ready", "in-body"]);
    expect(result.dynamic).toEqual(["a.ts: problem"]);
    expect(missing(result.codes, { "zip-slip": "", downgrade: "", "not-ready": "" })).toEqual([
      ...["in-body", "multi-line"],
    ]);
  });

  it("kennt jeden Aufruf ohne Literal", () => {
    expect(found.dynamic.sort()).toEqual(Object.keys(DYNAMIC).sort());
  });

  it.each(["de", "en"])("jeder Code hat einen Text: %s", (lang) => {
    expect(found.codes.length).toBeGreaterThan(80);
    const codes = [...new Set([...found.codes, ...Object.values(DYNAMIC).flat()])];
    expect(missing(codes, messages(lang).error)).toEqual([]);
  });

  it("de und en haben dieselben Schlüssel und Platzhalter", () => {
    const [de, en] = ["de", "en"].map((lang) => Object.fromEntries(placeholders(messages(lang))));
    expect(de).toEqual(en);
  });
});
