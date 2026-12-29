import { describe, expect, it } from "vitest";
import { ApiError } from "../src/api.js";
import { errorText, fieldErrorsOf, guarded, guardedOnce } from "../src/errors.js";
import { formText, ignoreHeldEnter } from "../src/form.js";
import { permissionItems, permissionTexts } from "../src/pages/addons/permissions.js";
import { latestDecisions } from "../src/pages/settings/decisions-card.js";
import { formatUptimeShort } from "../src/pages/settings/system-card.js";
import { relativeTime } from "../src/relative-time.js";
import { useCoreTexts } from "./core-texts.js";

describe("Shell-Hilfen", () => {
  it("formatiert die Laufzeit kurz", () => {
    const fake = (key: string, params?: Record<string, string | number>) =>
      `${key.split(".").pop()}:${Object.values(params ?? {}).join(",")}`;
    expect(formatUptimeShort(59, fake)).toBe("minutes:0");
    expect(formatUptimeShort(3 * 3600 + 12 * 60, fake)).toBe("hours:3,12");
    expect(formatUptimeShort(86400 + 3600, fake)).toBe("day:1,1");
    expect(formatUptimeShort(12 * 86400 + 4 * 3600 + 59, fake)).toBe("days:12,4");
  });

  it("schreibt relative Zeiten in der größten passenden Einheit", () => {
    const now = Date.parse("2026-12-17T12:00:00Z");
    expect(relativeTime(now - 20_000, now, "de")).toBe("jetzt");
    expect(relativeTime(now - 5 * 60_000, now, "de")).toBe("vor 5 Minuten");
    expect(relativeTime(now - 3 * 3_600_000, now, "en")).toBe("3 hours ago");
    expect(relativeTime(now - 86_400_000, now, "de")).toBe("gestern");
    expect(relativeTime(now - 40 * 86_400_000, now, "en")).toBe("last month");
  });

  it("nimmt für die Karte „Entscheidungen“ die neuesten geänderten Entscheidungen", () => {
    const reason = { key: "r" };
    const decision = (consumer: string, changed: boolean) => ({
      ...{ consumer, action: "on" as const, changed, reason },
    });
    const entry = (ts: number, decisions: ReturnType<typeof decision>[]) =>
      ({ ts, decisions }) as never;
    const items = latestDecisions(
      [entry(3, [decision("a", true), decision("b", false)]), entry(2, [decision("c", true)])],
      2,
    );
    expect(items.map((item) => [item.ts, item.consumer])).toEqual([
      [3, "a"],
      [2, "c"],
    ]);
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

  it("setzt `details` in den Text des Cores ein", () => {
    const restore = useCoreTexts();
    const err = new ApiError(429, "login-locked", "Locked", { retryAfter: 30 });
    expect(errorText(err)).toBe("Zu viele Fehlversuche. Bitte in 30 s erneut versuchen.");
    restore();
    expect(errorText(err)).toBe("Locked");
  });

  it("führt eine Aktion nicht doppelt aus, nach einem Fehler aber erneut", async () => {
    const target = { error: "", busy: false };
    let runs = 0;
    const fail = () => {
      runs++;
      return Promise.reject(new Error("kaputt"));
    };
    await Promise.all([guardedOnce(target, fail), guardedOnce(target, fail)]);
    expect(runs).toBe(1);
    expect(target).toEqual({ error: "kaputt", busy: false });
    await guardedOnce(target, () => Promise.resolve());
    expect(target).toEqual({ error: "", busy: false });
  });

  it("ruft `onError` nur bei einem Fehler auf, nach dem Setzen der Meldung", async () => {
    const target = { error: "alt" };
    const seen: [string, unknown][] = [];
    const onError = (err: unknown) => void seen.push([target.error, err]);
    await guarded(target, () => Promise.resolve(), { onError });
    expect(target.error).toBe("");
    expect(seen).toEqual([]);
    const broken = new Error("kaputt");
    await guarded(target, () => Promise.reject(broken), { onError });
    expect(seen).toEqual([["kaputt", broken]]);
  });

  it("gibt die Sperre auch frei, wenn `onError` wirft", async () => {
    const target = { error: "", busy: false };
    const onError = () => {
      throw new Error("zweiter Fehler");
    };
    const run = guardedOnce(target, () => Promise.reject(new Error("kaputt")), { onError });
    expect(target.busy).toBe(true);
    await expect(run).rejects.toThrow("zweiter Fehler");
    expect(target).toEqual({ error: "kaputt", busy: false });
  });

  it("liest Fehler je Feld nur aus `settings-invalid`", () => {
    const fields = { host: { code: "required" } };
    expect(fieldErrorsOf(new ApiError(422, "settings-invalid", "x", { fields }))).toEqual(fields);
    expect(fieldErrorsOf(new ApiError(422, "settings-invalid", "x", {}))).toEqual({});
    expect(fieldErrorsOf(new ApiError(409, "device-exists", "x", { fields }))).toBeUndefined();
    expect(fieldErrorsOf(new Error("settings-invalid"))).toBeUndefined();
  });

  it("hält nur wiederholtes Enter auf", () => {
    const prevented = (key: string, repeat: boolean) => {
      let stopped = false;
      ignoreHeldEnter({ key, repeat, preventDefault: () => (stopped = true) } as never);
      return stopped;
    };
    expect(prevented("Enter", true)).toBe(true);
    expect(prevented("Enter", false)).toBe(false);
    expect(prevented("a", true)).toBe(false);
  });

  it("listet die Berechtigungen eines Addons für den Bestätigungsdialog", () => {
    expect(permissionTexts({ permissions: {} })).toEqual([]);
    const permissions = {
      ...{ network: ["*.local"], history: "write" as const, upload: { maxMb: 5 } },
      location: "read" as const,
    };
    expect(permissionTexts({ permissions })).toEqual([
      "core.addon.permission.network",
      "core.addon.permission.location",
      "core.addon.permission.history",
      "core.addon.permission.upload",
    ]);
    expect(permissionItems({ permissions: { location: "read" } })).toEqual([
      { icon: "pin", text: "core.addon.permission.location" },
    ]);
  });
});
