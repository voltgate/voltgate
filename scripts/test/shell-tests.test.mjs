// ADR-028: Jedes Element der Shell, das über die API schreibt (direkt oder über einen Helfer), hat einen
// Test mit happy-dom. Gelesen wird der Syntaxbaum: Ein Import allein beweist weder das Schreiben noch
// einen Test. Ob der Test Anfrage, Fehler und Abbruch prüft, bleibt Sache des Reviews.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../..");
const SOURCES = join(ROOT, "packages/shell/src");
const TESTS = join(ROOT, "packages/shell/test");

/** Gibt nur den API-Client an die Views weiter; was sie schreiben, prüfen deren eigene Tests */
const IGNORED = ["view-context.ts"];

const parse = (file, text) => ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);

function walk(node, visit) {
  visit(node);
  ts.forEachChild(node, (child) => walk(child, visit));
}

const isGet = (node) => ts.isStringLiteralLike(node) && node.text === "GET";

/** `api(…)` mit einer anderen Methode als GET; was sich nicht ablesen lässt, zählt als Schreiben */
function isWrite(node) {
  if (!ts.isCallExpression(node) || node.expression.getText() !== "api") return false;
  const init = node.arguments[1];
  if (!init) return false;
  if (!ts.isObjectLiteralExpression(init)) return true;
  return init.properties.some((property) => {
    if (ts.isSpreadAssignment(property)) return true;
    if (property.name.getText() !== "method") return false;
    return !ts.isPropertyAssignment(property) || !isGet(property.initializer);
  });
}

/** Funktionen, Klassen und Konstanten der obersten Ebene: Name → Knoten */
function declarations(source) {
  const found = new Map();
  for (const node of source.statements) {
    if (ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node))
      found.set(node.name.text, node);
    if (!ts.isVariableStatement(node)) continue;
    for (const each of node.declarationList.declarations) found.set(each.name.getText(), each);
  }
  return found;
}

/** Importierte Namen eigener Module: lokaler Name → `Datei#Name`; reine Typen zählen nicht */
function imports(file, source) {
  const found = new Map();
  for (const node of source.statements) {
    if (!ts.isImportDeclaration(node) || !node.moduleSpecifier.text.startsWith(".")) continue;
    const clause = node.importClause;
    if (!clause || clause.isTypeOnly || !clause.namedBindings) continue;
    if (!ts.isNamedImports(clause.namedBindings))
      throw new Error(`${file}: "import * as" is not supported by this check`);
    const target = join(dirname(file), node.moduleSpecifier.text.replace(/\.js$/, ".ts"));
    for (const each of clause.namedBindings.elements)
      if (!each.isTypeOnly)
        found.set(each.name.text, `${target}#${(each.propertyName ?? each.name).text}`);
  }
  return found;
}

/** Benutzte Namen, ohne Typen, Eigenschaften (`a.name`) und Schlüssel (`{ name: … }`) */
function usedNames(node) {
  const names = new Set();
  const visit = (each) => {
    if (ts.isTypeNode(each) && !ts.isExpressionWithTypeArguments(each)) return;
    if (ts.isIdentifier(each) && !isMemberName(each)) names.add(each.text);
    ts.forEachChild(each, visit);
  };
  visit(node);
  return names;
}

function isMemberName(node) {
  const { parent } = node;
  return (
    (ts.isPropertyAccessExpression(parent) || ts.isPropertyAssignment(parent)) &&
    parent.name === node
  );
}

/** Tag → Klasse aus `customElements.define("…", Klasse)` */
function defined(source) {
  const found = [];
  walk(source, (node) => {
    if (!ts.isCallExpression(node) || node.expression.getText() !== "customElements.define") return;
    found.push({ tag: node.arguments[0].text, name: node.arguments[1].getText() });
  });
  return found;
}

function analyze(file, text) {
  const source = parse(file, text);
  const imported = imports(file, source);
  const local = declarations(source);
  const symbols = [...local].map(([name, node]) => {
    let writes = false;
    walk(node, (each) => (writes ||= isWrite(each)));
    const uses = [...usedNames(node)]
      .filter((used) => used !== name)
      .map((used) => (local.has(used) ? `${file}#${used}` : imported.get(used)))
      .filter((used) => used !== undefined);
    return { id: `${file}#${name}`, writes, uses };
  });
  const elements = defined(source).map(({ tag, name }) => ({ tag, id: `${file}#${name}` }));
  return { symbols, elements };
}

/** Tags aller schreibenden Elemente; Dateien als `{ Pfad: Quelltext }` */
function writingElements(files) {
  const results = Object.entries(files).map(([file, text]) => analyze(file, text));
  const symbols = results.flatMap((each) => each.symbols);
  const writing = new Set(symbols.filter((each) => each.writes).map((each) => each.id));
  for (let size = -1; size !== writing.size;) {
    size = writing.size;
    for (const each of symbols) if (each.uses.some((id) => writing.has(id))) writing.add(each.id);
  }
  const elements = results.flatMap((each) => each.elements);
  return elements.filter((each) => writing.has(each.id)).map((each) => each.tag);
}

/** Tags, die ein Test als Literal in `createElement(…)` oder `mount(…)` erzeugt */
function createdTags(file, text) {
  const tags = [];
  walk(parse(file, text), (node) => {
    if (!ts.isCallExpression(node)) return;
    const callee = node.expression;
    const name = ts.isPropertyAccessExpression(callee) ? callee.name.text : callee.getText();
    const [tag] = node.arguments;
    if ((name === "createElement" || name === "mount") && tag && ts.isStringLiteralLike(tag))
      tags.push(tag.text);
  });
  return tags;
}

/** Alle `.ts`-Dateien unter `dir`: Pfad relativ zu `dir` → Quelltext */
function read(dir) {
  const files = readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".ts"))
    .map((entry) => join(entry.parentPath, entry.name));
  return Object.fromEntries(files.map((file) => [relative(dir, file), readFileSync(file, "utf8")]));
}

const element = (body, tag = "x-a") =>
  `class A extends LitElement { ${body} }\ncustomElements.define("${tag}", A);`;

describe("Tests der schreibenden Shell-Elemente", () => {
  it("erkennt direktes Schreiben, auch mit Kurzform und berechneter Methode", () => {
    const writes = (call) => writingElements({ "a.ts": element(`run() { return ${call}; }`) });
    expect(writes('api("/x", { method: "PUT", body })')).toEqual(["x-a"]);
    expect(writes('api<Foo>("/x", { method })')).toEqual(["x-a"]);
    expect(writes('api("/x", { method: id ? "PUT" : "POST" })')).toEqual(["x-a"]);
    expect(writes('api("/x", { ...init })')).toEqual(["x-a"]);
    expect(writes('api("/x", init)')).toEqual(["x-a"]);
    expect(writes('api("/x")')).toEqual([]);
    expect(writes('api("/x", { method: "GET" })')).toEqual([]);
    expect(writes('api("/x", { headers })')).toEqual([]);
  });

  it("folgt Helfern über Dateien hinweg, auch umbenannt und als Controller", () => {
    const helpers = `
      const send = () => api("/x", { method: "POST" });
      export function save() { return send(); }
      export class Controller { save() { return save(); } }
      export const read = () => api("/x");`;
    const from = (line, body) =>
      writingElements({ "lib/h.ts": helpers, "p/a.ts": `${line}\n${element(body)}` });
    expect(from('import { save } from "../lib/h.js";', "x() { save(); }")).toEqual(["x-a"]);
    expect(from('import { save as s } from "../lib/h.js";', "x() { s(); }")).toEqual(["x-a"]);
    expect(from('import { Controller } from "../lib/h.js";', "c = new Controller(this);")).toEqual([
      "x-a",
    ]);
    expect(from('import { read } from "../lib/h.js";', "x() { read(); }")).toEqual([]);
  });

  it("zählt Import ohne Benutzung, Typen und gleichnamige Eigenschaften nicht", () => {
    const helpers = `export class Saver { save() { return api("/x", { method: "POST" }); } }
      export const save = () => api("/x", { method: "POST" });`;
    const from = (line, body) =>
      writingElements({ "h.ts": helpers, "a.ts": `${line}\n${element(body)}` });
    expect(from('import { save } from "./h.js";', "")).toEqual([]);
    expect(from('import type { Saver } from "./h.js";', "declare saver: Saver;")).toEqual([]);
    expect(from('import { Saver } from "./h.js";', "declare saver: Saver;")).toEqual([]);
    expect(from('import { save } from "./h.js";', "x() { this.save(); }")).toEqual([]);
  });

  it("erkennt nur Elemente, die ein Test erzeugt", () => {
    const text = `
      import "../src/a.js";
      const a = document.createElement("x-a") as A;
      const b = await mount<B>("x-b", { open: true });
      expect(root.querySelector("x-c")).toBeNull();`;
    expect(createdTags("a.test.ts", text)).toEqual(["x-a", "x-b"]);
  });

  it("jedes schreibende Element hat einen Test", () => {
    const sources = read(SOURCES);
    for (const file of IGNORED) {
      expect(existsSync(join(SOURCES, file))).toBe(true);
      delete sources[file];
    }
    const writing = writingElements(sources);
    expect(writing.length).toBeGreaterThan(40);
    const tested = new Set(
      Object.entries(read(TESTS)).flatMap(([file, text]) => createdTags(file, text)),
    );
    expect(writing.filter((tag) => !tested.has(tag))).toEqual([]);
  });
});
