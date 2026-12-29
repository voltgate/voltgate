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

/** Kippt ein Bit im letzten Byte; andere Base64-Zeichen könnten dasselbe Byte ergeben */
function tamper(sealed: string): string {
  const start = sealed.lastIndexOf(":") + 1;
  const raw = Buffer.from(sealed.slice(start), "base64url");
  raw.writeUInt8(raw.readUInt8(raw.length - 1) ^ 1, raw.length - 1);
  return sealed.slice(0, start) + raw.toString("base64url");
}

describe("SecretBox", () => {
  it("erzeugt secret.key mit 0600 und entschlüsselt nur unverändert", () => {
    const { box, path } = newBox();
    const sealed = box.seal("geheim");
    expect(sealed).toMatch(/^enc:v1:/);
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(box.open(sealed)).toBe("geheim");
    expect(new SecretBox(path).open(sealed)).toBe("geheim");
    expect(() => box.open(tamper(sealed))).toThrow();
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

  describe("mit einem anderen secret.key", () => {
    const optional: SettingsSchema = {
      fields: [
        { type: "string", key: "host", label, default: "pi" },
        { type: "secret", key: "token", label },
      ],
    };
    const foreign = () => applySettingsInput(schema, { host: "x", token: "alt" }, {}, newBox().box);

    it("ersetzt ein neuer Wert das nicht lesbare Secret", () => {
      const { box } = newBox();
      const stored = applySettingsInput(schema, { token: "neu" }, foreign(), box);
      expect(revealSettings(schema, stored, box)).toEqual({ host: "x", token: "neu" });
    });

    it("meldet {set: true} bei einem Pflichtfeld required", () => {
      expect(() =>
        applySettingsInput(schema, { token: { set: true } }, foreign(), newBox().box),
      ).toThrow(
        expect.objectContaining({
          code: "settings-invalid",
          details: { fields: { token: { code: "required" } } },
        }),
      );
    });

    it("entfällt ein optionales Secret beim Speichern", () => {
      const { box } = newBox();
      const stored = applySettingsInput(optional, { token: { set: true } }, foreign(), box);
      expect(stored).toEqual({ host: "x" });
    });

    it("wirft revealSettings weiter, ohne den versiegelten Wert zu nennen", () => {
      const stored = foreign();
      const reveal = () => revealSettings(schema, stored, newBox().box);
      expect(reveal).toThrow(/^Secret token not readable/);
      expect(reveal).not.toThrow(String(stored.token));
    });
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
