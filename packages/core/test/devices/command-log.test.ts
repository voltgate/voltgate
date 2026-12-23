import { formatLine } from "@voltgate/sdk/internal";
import { describe, expect, it } from "vitest";
import { commandFields, MAX_ARG_LENGTH, originFields } from "../../src/devices/command-log.js";

const body = (args: Record<string, unknown>) => ({ capability: "charger@1", name: "set", args });

describe("commandFields", () => {
  it("Capability, Name und Argumente als einzelne Felder", () => {
    expect(commandFields(body({ current: 16, enabled: true, mode: "hold", x: null }))).toEqual({
      ...{ capability: "charger@1", name: "set" },
      ...{ current: 16, enabled: true, mode: "hold", x: null },
    });
  });

  it("Objekte und Listen als JSON", () => {
    expect(commandFields(body({ plan: { a: [1, 2] }, list: ["x"] }))).toMatchObject({
      plan: '{"a":[1,2]}',
      list: '["x"]',
    });
  });

  it("Namen fester Felder bekommen das Präfix arg.", () => {
    const fields = commandFields(body({ device: "fremd", source: "api", by: "x", level: "error" }));
    expect(fields).toMatchObject({
      ...{ "arg.device": "fremd", "arg.source": "api", "arg.by": "x" },
      "arg.level": "error",
    });
    expect(fields).not.toHaveProperty("device");
    expect(fields).not.toHaveProperty("level");
  });

  it("ungeprüfte Namen landen maskiert in args und erzeugen keine zweite Zeile", () => {
    const fields = commandFields(
      body({ "a\nts=1 level=error msg=gefälscht": 1, "b c": 2, "d=e": 3, ok: 4, _x: 5 }),
    );
    expect(Object.keys(fields)).toEqual(["capability", "name", "ok", "args"]);
    const line = formatLine("info", "command confirmed", fields);
    expect(line.split("\n")).toHaveLength(1);
    expect(line).toContain(
      'args="{\\"a\\\\nts=1 level=error msg=gefälscht\\":1,\\"b c\\":2,\\"d=e\\":3,\\"_x\\":5}"',
    );
  });

  it("kürzt Werte auf 200 Zeichen", () => {
    const long = "x".repeat(500);
    const fields = commandFields(body({ text: long, obj: { long }, "?": long }));
    expect(fields.text).toHaveLength(MAX_ARG_LENGTH);
    expect(fields.obj).toHaveLength(MAX_ARG_LENGTH);
    expect(fields.args).toHaveLength(MAX_ARG_LENGTH);
  });

  it("Name höchstens 40 Zeichen", () => {
    const fields = commandFields(body({ ["a".repeat(40)]: 1, ["b".repeat(41)]: 2 }));
    expect(fields).toHaveProperty("a".repeat(40), 1);
    expect(fields.args).toBe(`{"${"b".repeat(41)}":2}`);
  });
});

describe("originFields", () => {
  it("source und by; ohne Urheber fehlt by in der Zeile", () => {
    expect(originFields({ source: "api", by: "anna" })).toEqual({ source: "api", by: "anna" });
    expect(formatLine("info", "x", originFields({ source: "control" }))).toBe(
      "level=info msg=x source=control",
    );
  });
});
