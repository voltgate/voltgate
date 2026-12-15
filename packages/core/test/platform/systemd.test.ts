// READY=1, Watchdog-Takt und health.json
import { createTestLogger, FakeClock } from "@voltgate/sdk/testing";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { writeHealth } from "../../src/platform/health.js";
import { SystemdNotifier, WATCHDOG_INTERVAL_MS } from "../../src/platform/systemd.js";
import type { CoreLogger } from "../../src/logger.js";

function notifier(env: NodeJS.ProcessEnv, fail = false) {
  const clock = new FakeClock();
  const calls: string[][] = [];
  const { logger, lines } = createTestLogger();
  const exec = async (command: string, args: string[]) => {
    calls.push([command, ...args]);
    if (fail) throw new Error("systemd-notify fehlt");
  };
  const n = new SystemdNotifier({ clock, logger: logger as CoreLogger, env, exec });
  return { n, clock, calls, lines };
}

describe("SystemdNotifier", () => {
  it("tut ohne NOTIFY_SOCKET nichts", async () => {
    const { n, clock, calls } = notifier({});
    await n.ready();
    clock.advance(60_000);
    expect(n.enabled).toBe(false);
    expect(calls).toEqual([]);
  });

  it("sendet READY=1 und danach alle 20 s WATCHDOG=1", async () => {
    const { n, clock, calls } = notifier({ NOTIFY_SOCKET: "/run/systemd/notify" });
    await n.ready();
    expect(calls[0]).toEqual(
      expect.arrayContaining(["systemd-notify", "--ready", `--pid=${process.pid}`]),
    );
    clock.advance(WATCHDOG_INTERVAL_MS * 3);
    expect(calls.filter((c) => c[1] === "WATCHDOG=1")).toHaveLength(3);
    n.stop();
    clock.advance(WATCHDOG_INTERVAL_MS * 3);
    expect(calls.filter((c) => c[1] === "WATCHDOG=1")).toHaveLength(3);
  });

  it("loggt einen Fehler von systemd-notify", async () => {
    const { n, lines } = notifier({ NOTIFY_SOCKET: "/run/systemd/notify" }, true);
    await n.ready();
    expect(lines.join("\n")).toContain("systemd notify failed");
    n.stop();
  });
});

describe("writeHealth", () => {
  it("schreibt health.json unter <dataDir>/update", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "voltgate-health-"));
    await writeHealth(dataDir, {
      version: "1.2.3",
      startedAt: "2026-12-14T10:00:00.000Z",
      ok: true,
    });
    expect(JSON.parse(readFileSync(join(dataDir, "update", "health.json"), "utf8"))).toEqual({
      version: "1.2.3",
      startedAt: "2026-12-14T10:00:00.000Z",
      ok: true,
    });
  });
});
