import { describe, expect, it } from "vitest";
import { ApiError } from "../src/api.js";
import { errorText } from "../src/errors.js";
import { formText } from "../src/form.js";
import { permissionTexts } from "../src/pages/settings/permissions.js";
import { formatUptime } from "../src/pages/settings/system.js";

describe("Shell-Hilfen", () => {
  it("formatiert die Laufzeit", () => {
    expect(formatUptime(59)).toBe("00:00:59");
    expect(formatUptime(3 * 86400 + 4 * 3600 + 5 * 60 + 6)).toBe("3 d 04:05:06");
  });

  it("liest Textfelder aus FormData", () => {
    const data = new FormData();
    data.set("name", "x");
    expect(formText(data, "name")).toBe("x");
    expect(formText(data, "missing")).toBe("");
  });

  it("nimmt ohne Übersetzung die Meldung des Servers", () => {
    expect(errorText(new ApiError(400, "unknown-code", "Server sagt nein"))).toBe(
      "Server sagt nein",
    );
    expect(errorText(new Error("kaputt"))).toBe("kaputt");
  });

  it("listet die Berechtigungen eines Addons für den Bestätigungsdialog", () => {
    expect(permissionTexts({ permissions: {} })).toEqual([]);
    const permissions = { network: ["*.local"], history: "write" as const, upload: { maxMb: 5 } };
    expect(permissionTexts({ permissions })).toEqual([
      "core.addon.permission.network",
      "core.addon.permission.history",
      "core.addon.permission.upload",
    ]);
  });
});
