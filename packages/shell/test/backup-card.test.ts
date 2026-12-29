// Karte „Backup“: Vorschau und Import; übernommen wird nur, was die Vorschau zeigt
import type { ConfigImportResult } from "@voltgate/sdk/schema";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { BackupCard } from "../src/pages/settings/backup-card.js";
import { t } from "../src/store.js";
import {
  alertText,
  ApiFailure,
  button,
  type Call,
  click,
  coreError,
  type FakeCore,
  fakeCore,
  find,
  findAll,
  hold,
  idle,
  mount,
  signIn,
  systemInfo,
  twice,
} from "./fake-core.js";

await import("@voltgate/ui");
await import("../src/pages/settings/backup-card.js");

const CONFIG = "/api/v1/backup/config";
const PREVIEW = `${CONFIG}?preview=true`;
const result = (more: Partial<ConfigImportResult> = {}): ConfigImportResult => ({
  ...{ applied: false, restartRequired: true, assets: 3, circuits: 0, dropped: [], devices: 2 },
  ...{ skippedDevices: [], addons: [], missingAddons: [], settings: [], users: null },
  ...{ tokens: null, secretsReadable: true },
  ...more,
});
const json = (data: object) => new File([JSON.stringify(data)], "backup.json");
const A = { version: 2, name: "a" };
const B = { version: 2, name: "b" };

let core: FakeCore;
beforeEach(() => {
  core = fakeCore({ [`POST ${PREVIEW}`]: result(), [`POST ${CONFIG}`]: result({ applied: true }) });
  signIn();
  location.hash = "#/settings";
});
afterEach(() => {
  core.restore();
  sessionStorage.clear();
  location.hash = "";
});

async function open(): Promise<BackupCard> {
  const card = await mount<BackupCard>("voltgate-backup-card");
  await click(button(card, t("shell.backup.import")));
  return card;
}
async function choose(card: BackupCard, file?: File): Promise<void> {
  const input = find<HTMLInputElement>(card, "[data-testid=backup-file]");
  Object.defineProperty(input, "files", { value: file ? [file] : [], configurable: true });
  input.dispatchEvent(new Event("change"));
  await idle();
}
const apply = (card: BackupCard) => find(card, "[data-testid=backup-apply]");
const locked = (card: BackupCard) => apply(card).hasAttribute("disabled");
const previews = (card: BackupCard) => findAll(card, "[data-testid=backup-preview]");

describe("voltgate-backup-card", () => {
  it("zeigt die Vorschau und importiert dieselbe Datei", async () => {
    const card = await open();
    expect(locked(card)).toBe(true);
    await choose(card, json(A));
    expect(previews(card)[0].textContent).toContain(
      t("shell.backup.preview", { assets: 3, devices: 2 }),
    );
    expect(core.writes()).toEqual([{ method: "POST", path: PREVIEW, body: A }]);
    await click(apply(card));
    expect(core.writes().at(-1)).toEqual({ method: "POST", path: CONFIG, body: A });
    expect(findAll(card, "[data-testid=backup-restart]")).toHaveLength(1);
    expect(find(card, "voltgate-dialog").hasAttribute("open")).toBe(false);
  });

  it("scheitert die Vorschau der zweiten Datei, ist „Übernehmen“ gesperrt", async () => {
    core.answer(`POST ${PREVIEW}`, ({ body }: Call) =>
      (body as typeof A).name === "a" ? result() : new ApiFailure(422, "backup-version"),
    );
    const card = await open();
    await choose(card, json(A));
    expect(locked(card)).toBe(false);
    await choose(card, json(B));
    expect(alertText(card)).toBe(coreError("backup-version"));
    expect(previews(card)).toEqual([]);
    expect(locked(card)).toBe(true);
  });

  it("eine Datei ohne JSON ergibt eine Meldung ohne Anfrage", async () => {
    const card = await open();
    await choose(card, json(A));
    core.clear();
    await choose(card, new File(["kein JSON"], "foto.json"));
    expect(alertText(card)).toBe(t("shell.backup.invalidFile"));
    expect(core.calls).toEqual([]);
    expect(locked(card)).toBe(true);
  });

  it("nur die zuletzt gewählte Datei zählt, auch wenn ihre Vorschau früher kommt", async () => {
    let answerA = () => {};
    core.answer(`POST ${PREVIEW}`, ({ body }: Call) =>
      (body as typeof A).name === "b"
        ? result({ assets: 9 })
        : new Promise((resolve) => (answerA = () => resolve(result()))),
    );
    const card = await open();
    await choose(card, json(A));
    await choose(card, json(B));
    answerA();
    await idle();
    await click(apply(card));
    expect(core.writes().at(-1)).toEqual({ method: "POST", path: CONFIG, body: B });
  });

  it("ein später Fehler der vorigen Datei ändert nichts", async () => {
    let failA = () => {};
    core.answer(`POST ${PREVIEW}`, ({ body }: Call) =>
      (body as typeof A).name === "b"
        ? result()
        : new Promise((resolve) => {
            failA = () => resolve(new ApiFailure(422, "backup-version"));
          }),
    );
    const card = await open();
    await choose(card, json(A));
    await choose(card, json(B));
    failA();
    await idle();
    expect(findAll(card, "[role=alert]")).toEqual([]);
    expect(locked(card)).toBe(false);
  });

  it("ohne Datei ist nichts zu übernehmen", async () => {
    const card = await open();
    await choose(card, json(A));
    await choose(card);
    expect(previews(card)).toEqual([]);
    expect(locked(card)).toBe(true);
  });

  it("eine Vorschau nach dem Schließen gilt nicht mehr", async () => {
    let answer = () => {};
    core.answer(
      `POST ${PREVIEW}`,
      () => new Promise((resolve) => (answer = () => resolve(result()))),
    );
    const card = await open();
    await choose(card, json(A));
    await click(button(card, t("shell.cancel")));
    answer();
    await idle();
    expect(previews(card)).toEqual([]);
    expect(locked(card)).toBe(true);
  });

  it("Übernehmen: zweimal auslösen ergibt eine Anfrage", async () => {
    const release = hold(core, `POST ${CONFIG}`, result({ applied: true }));
    const card = await open();
    await choose(card, json(A));
    core.clear();
    await twice(() => apply(card).click());
    expect(core.writes()).toEqual([{ method: "POST", path: CONFIG, body: A }]);
    expect(locked(card)).toBe(true);
    await release();
    expect(card.busy).toBe(false);
  });

  it("scheitert der Import, bleibt der Dialog mit der Vorschau offen", async () => {
    core.answer(`POST ${CONFIG}`, new ApiFailure(422, "backup-no-admin"));
    const card = await open();
    await choose(card, json(A));
    await click(apply(card));
    expect(alertText(card)).toBe(coreError("backup-no-admin"));
    expect(previews(card)).toHaveLength(1);
    expect(findAll(card, "[data-testid=backup-restart]")).toEqual([]);
  });

  it("ein Import mit Benutzern führt mit Hinweis zur Anmeldung", async () => {
    core.answer(`POST ${PREVIEW}`, result({ users: 2, tokens: 1 }));
    core.answer(`POST ${CONFIG}`, result({ applied: true, users: 2, tokens: 1 }));
    core.answer("GET /api/v1/system/info", systemInfo(null));
    const card = await open();
    await choose(card, json(A));
    expect(find(card, "[data-testid=backup-users]").textContent).toBe(
      t("shell.backup.users", { users: 2, tokens: 1 }),
    );
    await click(apply(card));
    expect(location.hash).toBe("#/login");
    expect(sessionStorage.getItem("voltgate.backupImported")).toBe("1");
  });

  it("„Abbrechen“ verwirft die gewählte Datei", async () => {
    const card = await open();
    await choose(card, json(A));
    await click(button(card, t("shell.cancel")));
    expect(locked(card)).toBe(true);
    expect(core.writes().map((call) => call.path)).toEqual([PREVIEW]);
  });
});
