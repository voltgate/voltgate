import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { resetPassword } from "../../src/cli/reset-password.js";
import { withDefaults } from "../../src/config.js";
import { createContext, closeDatabases } from "../../src/core.js";

function config() {
  const dataDir = mkdtempSync(join(tmpdir(), "voltgate-reset-"));
  return withDefaults({ dataDir, shellDir: "/nonexistent", bundledAddonsDir: "/nonexistent" }, "/");
}

function seed(cfg: ReturnType<typeof config>, users: [string, "admin" | "user"][]) {
  const ctx = createContext(cfg, { logSink: { out: () => undefined, err: () => undefined } });
  try {
    for (const [login, role] of users) {
      const user = ctx.auth.users.create({
        ...{ login, name: login, role, passwordHash: "-", passwordChange: false },
      });
      ctx.auth.sessions.create(user?.id ?? 0);
    }
  } finally {
    closeDatabases(ctx);
  }
}

function capture() {
  const lines = { out: "", err: "" };
  return {
    lines,
    io: { out: (t: string) => (lines.out += t), err: (t: string) => (lines.err += t) },
  };
}

function state(cfg: ReturnType<typeof config>, login: string) {
  const ctx = createContext(cfg, { logSink: { out: () => undefined, err: () => undefined } });
  try {
    const user = ctx.auth.users.byLogin(login);
    const sessions = ctx.db.prepare("SELECT COUNT(*) AS n FROM auth_sessions WHERE user_id = ?");
    return { passwordChange: user?.passwordChange, sessions: sessions.get(user?.id ?? 0)?.n };
  } finally {
    closeDatabases(ctx);
  }
}

describe("voltgate reset-password", () => {
  it("leere Datenbank: meldet das offene Setup", async () => {
    const { lines, io } = capture();
    expect(await resetPassword(config(), undefined, io)).toBe(0);
    expect(lines.out).toBe("Noch kein Benutzer: Setup ist offen\n");
  });

  it("ohne Angabe für den ältesten Admin, mit Angabe für den Benutzer", async () => {
    const cfg = config();
    seed(cfg, [
      ["jonas", "user"],
      ["mara", "admin"],
      ["lea", "admin"],
    ]);
    const first = capture();
    expect(await resetPassword(cfg, undefined, first.io)).toBe(0);
    expect(first.lines.out).toMatch(/^Neues Startpasswort für mara: [a-z]+-[a-z]+-[a-z]+-\d{4}\n$/);
    expect(state(cfg, "mara")).toEqual({ passwordChange: true, sessions: 0 });
    expect(state(cfg, "lea")).toEqual({ passwordChange: false, sessions: 1 });
    const second = capture();
    expect(await resetPassword(cfg, "Jonas", second.io)).toBe(0);
    expect(second.lines.out).toContain("für jonas:");
    expect(state(cfg, "jonas")).toEqual({ passwordChange: true, sessions: 0 });
  });

  it("unbekannter Name: Exit-Code 1 mit Meldung", async () => {
    const cfg = config();
    seed(cfg, [["mara", "admin"]]);
    const { lines, io } = capture();
    expect(await resetPassword(cfg, "niemand", io)).toBe(1);
    expect(lines.err).toBe("Unbekannter Anmeldename: niemand\n");
    expect(lines.out).toBe("");
  });
});
