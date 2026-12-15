import type { SettingsSchema } from "@voltgate/sdk/schema";
import { mkdtempSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { applySettingsInput, maskSettings, revealSettings } from "../../src/addons/settings.js";
import { SecretBox } from "../../src/secrets/secret-box.js";

const label = "t.label";
const schema: SettingsSchema = {
  fields: [
    { type: "string", key: "host", label, default: "pi" },
    { type: "secret", key: "token", label, required: true },
  ],
};

function newBox(): { box: SecretBox; path: string } {
  const path = join(mkdtempSync(join(tmpdir(), "voltgate-secret-")), "secret.key");
  return { box: new SecretBox(path), path };
}

describe("SecretBox", () => {
  it("erzeugt secret.key mit 0600 und entschlüsselt nur unverändert", () => {
    const { box, path } = newBox();
    const sealed = box.seal("geheim");
    expect(sealed).toMatch(/^enc:v1:/);
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(box.open(sealed)).toBe("geheim");
    expect(new SecretBox(path).open(sealed)).toBe("geheim");
    const tampered = sealed.slice(0, -2) + (sealed.endsWith("A") ? "BB" : "AA");
    expect(() => box.open(tampered)).toThrow();
  });
});

describe("Addon-Settings mit Secrets", () => {
  it("versiegelt, maskiert und öffnet Secrets", () => {
    const { box } = newBox();
    const stored = applySettingsInput(schema, { token: "abc" }, {}, box);
    expect(stored.token).toMatch(/^enc:v1:/);
    expect(maskSettings(schema, stored)).toEqual({ host: "pi", token: { set: true } });
    expect(revealSettings(schema, stored, box)).toEqual({ host: "pi", token: "abc" });
  });

  it("behält ein Secret bei {set: true} und löscht es mit null", () => {
    const { box } = newBox();
    const stored = applySettingsInput(schema, { token: "abc" }, {}, box);
    const kept = applySettingsInput(schema, { host: "x", token: { set: true } }, stored, box);
    expect(revealSettings(schema, kept, box)).toEqual({ host: "x", token: "abc" });
    expect(() => applySettingsInput(schema, { token: null }, kept, box)).toThrow(/token/);
    expect(maskSettings(schema, {})).toEqual({ host: "pi", token: { set: false } });
  });

  it("meldet Fehler pro Feld als settings-invalid", () => {
    const { box } = newBox();
    try {
      applySettingsInput(schema, { host: 5 }, {}, box);
      expect.unreachable();
    } catch (err) {
      expect(err).toMatchObject({
        code: "settings-invalid",
        details: { fields: { host: { code: "type" }, token: { code: "required" } } },
      });
    }
  });
});
