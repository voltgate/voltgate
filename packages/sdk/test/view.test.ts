// `apiErrorText`: eine Regel für Shell und Views (→ ADR-021)
import { describe, expect, it } from "vitest";
import { interpolate, type MessageParams } from "../src/internal/i18n.js";
import { apiErrorText } from "../src/view.js";

const TEXTS: Record<string, string> = {
  "core.error.login-locked": "Bitte in {retryAfter} s erneut versuchen.",
};
const t = (key: string, params: MessageParams = {}) => interpolate(TEXTS[key] ?? key, params);

describe("apiErrorText", () => {
  it("setzt `details` als Parameter ein", () => {
    const err = { code: "login-locked", message: "Locked", details: { retryAfter: 30 } };
    expect(apiErrorText(t, err)).toBe("Bitte in 30 s erneut versuchen.");
  });

  it("nimmt ohne Übersetzung die Meldung, ohne Meldung den Code", () => {
    expect(apiErrorText(t, { code: "my-addon-code", message: "Server says no" })).toBe(
      "Server says no",
    );
    expect(apiErrorText(t, { code: "http-error", message: "" })).toBe("http-error");
  });

  it("zeigt Fehler ohne Code mit ihrer Meldung", () => {
    expect(apiErrorText(t, new Error("Failed to fetch"))).toBe("Failed to fetch");
    expect(apiErrorText(t, "kaputt")).toBe("kaputt");
    expect(apiErrorText(t, undefined)).toBe("undefined");
  });
});
