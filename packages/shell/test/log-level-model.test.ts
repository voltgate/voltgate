import type { LogLevelStatus } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import {
  bodyOf,
  hintText,
  LOG_LEVEL_OPTIONS,
  optionLabel,
  selectedOption,
} from "../src/pages/settings/log-level-model.js";

const t = (key: string, params?: Record<string, string | number>) =>
  params ? `${key.split(".").pop()} ${Object.values(params).join(",")}` : key;

const UNTIL = Date.parse("2026-12-30T10:15:00+01:00");
const status = (fields: Partial<LogLevelStatus>): LogLevelStatus => ({
  ...{ level: "info", until: null, duration: null, forced: false, journal: false },
  ...fields,
});

describe("selectedOption", () => {
  it("Info ohne Debug, sonst die gewählte Dauer", () => {
    expect(selectedOption(status({}))).toBe("info");
    expect(selectedOption(status({ level: "debug", until: UNTIL, duration: "24h" }))).toBe("24h");
    expect(selectedOption(status({ level: "debug", duration: "permanent" }))).toBe("permanent");
  });

  it("Debug ohne gespeicherte Dauer (aus config.json) zeigt Info", () => {
    expect(selectedOption(status({ level: "debug", forced: true }))).toBe("info");
  });
});

describe("bodyOf", () => {
  it("Info ohne Dauer, Debug mit Dauer", () => {
    expect(bodyOf("info")).toEqual({ level: "info" });
    expect(bodyOf("7d")).toEqual({ level: "debug", duration: "7d" });
    expect(LOG_LEVEL_OPTIONS.map((option) => selectedOption(status(bodyOf(option))))).toEqual(
      LOG_LEVEL_OPTIONS,
    );
  });
});

describe("optionLabel", () => {
  it("Schlüssel je Option", () => {
    expect(optionLabel("24h", t)).toBe("shell.system.logLevel.option.24h");
  });
});

describe("hintText", () => {
  it("Ende in der Zeitzone der Anlage", () => {
    const debug = status({ level: "debug", until: UNTIL, duration: "7d" });
    expect(hintText(debug, "Europe/Berlin", t)).toBe("until 30.12.2026, 10:15");
    expect(hintText(debug, "UTC", t)).toBe("until 30.12.2026, 09:15");
  });

  it("ohne Ende, bei Info und bei festgelegtem Debug eine Erklärung", () => {
    const permanent = status({ level: "debug", duration: "permanent" });
    expect(hintText(permanent, "UTC", t)).toBe("shell.system.logLevel.hint.permanent");
    expect(hintText(status({}), "UTC", t)).toBe("shell.system.logLevel.hint.info");
    const forced = status({ level: "debug", until: UNTIL, forced: true });
    expect(hintText(forced, "UTC", t)).toBe("shell.system.logLevel.hint.forced");
  });
});
