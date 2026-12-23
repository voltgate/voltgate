import type { PlatformInfo, UpdateStatusSchema } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import { installOffered, updateNote } from "../src/pages/settings/update-model.js";

// Feste Versionen ohne Bezug zur echten, damit der Wächter von `ship` sie nicht meldet
const LATEST = { version: "1.5.0", api: "1.0.0", publishedAt: "2026-12-23", notes: "- Neu" };

const info = (fields: Partial<PlatformInfo> = {}): PlatformInfo => ({
  ...{ current: "1.4.0", latest: null, updateAvailable: false, canInstall: true },
  ...{ checkError: null, update: null },
  ...fields,
});

const status = (state: UpdateStatusSchema["state"]): UpdateStatusSchema => ({
  id: "u1",
  state,
  version: "1.5.0",
  at: "2026-12-23T10:00:00Z",
});

const fresh = { observed: false, upToDate: false };

describe("updateNote", () => {
  it("ohne Update und ohne Suche nichts", () => {
    expect(updateNote(info(), fresh)).toBeNull();
  });

  it("„Aktualisiert auf …“ nur, wenn die Karte das Update erlebt hat", () => {
    const done = info({ update: status("done") });
    expect(updateNote(done, fresh)).toBeNull();
    expect(updateNote(done, { observed: true, upToDate: false })).toEqual({
      kind: "progress",
      status: status("done"),
    });
  });

  it("laufendes Update auch beim Öffnen der Seite", () => {
    expect(updateNote(info({ update: status("installing") }), fresh)?.kind).toBe("progress");
  });

  it("Fehler und Rollback bleiben stehen, auch nach einer Suche", () => {
    const session = { observed: false, upToDate: true };
    expect(updateNote(info({ update: status("failed") }), session)?.kind).toBe("problem");
    expect(updateNote(info({ update: status("rolled-back") }), session)?.kind).toBe("problem");
  });

  it("nach einer Suche ohne Update „auf dem neuesten Stand“ statt „Aktualisiert auf …“", () => {
    const session = { observed: true, upToDate: true };
    expect(updateNote(info({ update: status("done") }), session)).toEqual({ kind: "up-to-date" });
  });
});

describe("installOffered", () => {
  it("nur mit installierbarer neuerer Version", () => {
    expect(installOffered(info({ latest: LATEST, updateAvailable: true }))).toBe(true);
    expect(installOffered(info({ latest: LATEST, updateAvailable: false }))).toBe(false);
    expect(installOffered(info({ updateAvailable: true }))).toBe(false);
  });

  it("ohne Root-Updater bleibt „Nach Updates suchen“", () => {
    const manual = info({ latest: LATEST, updateAvailable: true, canInstall: false });
    expect(installOffered(manual)).toBe(false);
  });
});
