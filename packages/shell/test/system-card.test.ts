// Karte „System“: Log-Level wählen
import type { LogLevelStatus } from "@voltgate/sdk/schema";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { SystemCard } from "../src/pages/settings/system-card.js";
import {
  alertText,
  ApiFailure,
  coreError,
  type FakeCore,
  fakeCore,
  fill,
  find,
  findAll,
  mount,
  signIn,
} from "./fake-core.js";

await import("@voltgate/ui");
await import("../src/pages/settings/system-card.js");

const LEVEL = "/api/v1/system/log-level";
const status = (more: Partial<LogLevelStatus> = {}): LogLevelStatus => ({
  ...{ level: "info", until: null, duration: null, forced: false, journal: false },
  ...more,
});

let core: FakeCore;
beforeEach(() => {
  core = fakeCore({
    "GET /api/v1/system/health": { status: "ok", version: "1.0.0", api: "1.0.0", uptime: 60 },
    [`GET ${LEVEL}`]: status(),
  });
  signIn();
});
afterEach(() => core.restore());

const open = () => mount<SystemCard>("voltgate-system-card");
const select = (card: SystemCard) => find<HTMLSelectElement>(card, "[data-testid=log-level]");

describe("voltgate-system-card: Log-Level", () => {
  it("speichert Debug mit Dauer und danach wieder Info", async () => {
    core.answer(`PUT ${LEVEL}`, status({ level: "debug", duration: "24h", until: 1 }));
    const card = await open();
    expect(select(card).value).toBe("info");
    await fill(select(card), "24h");
    expect(select(card).value).toBe("24h");
    core.answer(`PUT ${LEVEL}`, status());
    await fill(select(card), "info");
    expect(select(card).value).toBe("info");
    expect(core.writes()).toEqual([
      { method: "PUT", path: LEVEL, body: { level: "debug", duration: "24h" } },
      { method: "PUT", path: LEVEL, body: { level: "info" } },
    ]);
  });

  it("steht nach einem Fehler wieder auf dem gespeicherten Level", async () => {
    core.answer(`PUT ${LEVEL}`, new ApiFailure(500, "internal"));
    const card = await open();
    await fill(select(card), "7d");
    expect(alertText(card)).toBe(coreError("internal"));
    expect(select(card).value).toBe("info");
  });

  it("ist über config.json festgelegt nicht wählbar", async () => {
    core.answer(`GET ${LEVEL}`, status({ level: "debug", forced: true }));
    expect(findAll(await open(), "select")).toEqual([]);
  });
});
