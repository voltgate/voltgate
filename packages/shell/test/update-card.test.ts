import type { PlatformInfo, UpdateStatusSchema } from "@voltgate/sdk/schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import coreDe from "../../core/i18n/de.json?raw";
import { useCoreTexts } from "./core-texts.js";

const de = JSON.parse(coreDe) as { error: Record<string, string> };

// Karte „Update“: Rückmeldung nach dem Klick, wenn noch der Stand des letzten Updates vorliegt
await import("@voltgate/ui");
await import("../src/pages/settings/update-card.js");
type UpdateCard = import("../src/pages/settings/update-card.js").UpdateCard;

const status = (
  id: string,
  state: UpdateStatusSchema["state"],
  version: string,
): UpdateStatusSchema => ({ id, state, version, at: "2026-12-23T10:00:00Z", error: null });

const LATEST = { version: "1.5.0", api: "1.0.0", publishedAt: "2026-12-23", notes: "" };
const platform = (update: UpdateStatusSchema): PlatformInfo => ({
  ...{ current: "1.4.0", latest: LATEST, updateAvailable: true, canInstall: true },
  ...{ checkError: null, update },
});

/** Stand des Core; `answer` beantwortet die wartende Anforderung */
const core = { info: platform(status("old", "done", "1.4.0")), answer: (_: Response) => {} };

async function mount(): Promise<UpdateCard> {
  const card = document.createElement("voltgate-update-card") as UpdateCard;
  document.body.append(card);
  await vi.waitFor(() => expect(find(card, "update-install")).not.toBeNull());
  return card;
}

const find = (card: UpdateCard, id: string) =>
  card.shadowRoot!.querySelector<HTMLElement>(`[data-testid=${id}]`);
const text = (card: UpdateCard) => find(card, "update-state")?.textContent?.trim();

beforeEach(() => {
  vi.useFakeTimers();
  core.info = platform(status("old", "done", "1.4.0"));
  vi.stubGlobal("fetch", (_url: string, init?: RequestInit) =>
    init?.method === "POST"
      ? new Promise<Response>((resolve) => (core.answer = resolve))
      : Promise.resolve(Response.json(core.info)),
  );
});

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Fehler mit „Technische Details“", () => {
  const checkError = {
    code: "release-invalid",
    message: "release.json rejected: signature does not match",
  };
  let restore = () => {};
  beforeEach(() => (restore = useCoreTexts()));
  afterEach(() => restore());

  it("zeigt die gescheiterte Prüfung übersetzt, die Ursache nur in den Details", async () => {
    core.info = { ...core.info, checkError };
    const card = await mount();
    const hint = find(card, "update-check-error")!.textContent;
    expect(hint).toContain(de.error["release-invalid"]);
    expect(hint).not.toContain("rejected");
    const cause = "release-invalid · release.json rejected: signature does not match";
    expect(find(card, "error-details")!.textContent).toContain(cause);
  });

  it("hält aufgeklappte Details offen, während ein laufendes Update abgefragt wird", async () => {
    core.info = { ...platform(status("run", "downloading", "1.5.0")), checkError };
    const card = document.createElement("voltgate-update-card") as UpdateCard;
    document.body.append(card);
    await vi.waitFor(() => expect(find(card, "error-details")).not.toBeNull());
    const details = find(card, "error-details") as HTMLDetailsElement;
    details.open = true;
    core.info = {
      ...platform(status("run", "installing", "1.5.0")),
      checkError: { ...checkError },
    };
    await vi.advanceTimersByTimeAsync(3100);
    expect(text(card)).toContain("Update auf 1.5.0 wird installiert");
    expect(find(card, "error-details")).toBe(details);
    expect(details.open).toBe(true);
  });

  it.each([
    ["failed", "update-failed"],
    ["rolled-back", "update-rolled-back"],
  ] as const)(
    "zeigt bei %s den Grund übersetzt und die Ursache in den Details",
    async (state, id) => {
      const message = "1.4.0 did not report healthy (health.json)";
      const error = { code: "update-unhealthy", message };
      core.info = platform({ ...status("old", state, "1.4.0"), error });
      const card = await mount();
      expect(find(card, id)!.textContent).toContain(de.error["update-unhealthy"]);
      expect(find(card, id)!.textContent).not.toContain("healthy (");
      expect(find(card, "error-details")!.textContent).toContain(`update-unhealthy · ${message}`);
    },
  );

  it("zeigt nach einem gelungenen Update keine Details", async () => {
    core.info = platform(status("old", "done", "1.4.0"));
    expect(find(await mount(), "error-details")).toBeNull();
  });

  it("zeigt sie auch nach einer abgelehnten Anforderung und räumt sie beim nächsten Klick", async () => {
    const card = await mount();
    expect(find(card, "error-details")).toBeNull();
    find(card, "update-install")!.click();
    await card.updateComplete;
    const body = { code: "update-running", message: "an update is already running" };
    core.answer(Response.json(body, { status: 409 }));
    await vi.waitFor(() => expect(find(card, "error-details")).not.toBeNull());
    const alert = card.shadowRoot!.querySelector("[role=alert]")!.textContent;
    expect(alert).toBe(de.error["update-running"]);
    expect(find(card, "error-details")!.textContent).toContain(`${body.code} · ${body.message}`);
    find(card, "update-install")!.click();
    await card.updateComplete;
    expect(find(card, "error-details")).toBeNull();
  });
});

describe("Angebotene Version ist überholt", () => {
  let restore = () => {};
  beforeEach(() => (restore = useCoreTexts()));
  afterEach(() => restore());

  async function reject(card: UpdateCard, body: object): Promise<void> {
    find(card, "update-install")!.click();
    await card.updateComplete;
    core.answer(Response.json(body, { status: 409 }));
    await vi.waitFor(() => expect(card.shadowRoot!.querySelector("[role=alert]")).not.toBeNull());
  }
  const alert = (card: UpdateCard) => card.shadowRoot!.querySelector("[role=alert]")!.textContent;

  it("bietet nach der Ablehnung die neuere Version an, mit Grund", async () => {
    const card = await mount();
    core.info = { ...core.info, latest: { ...LATEST, version: "1.6.0" } };
    await reject(card, { code: "update-outdated", message: "x", details: { latest: "1.6.0" } });
    expect(find(card, "update-latest")!.textContent).toBe("1.6.0");
    expect(find(card, "update-install")!.textContent).toContain("1.6.0");
    expect(find(card, "update-install")!.hasAttribute("disabled")).toBe(false);
    expect(alert(card)).toBe(de.error["update-outdated"].replace("{latest}", "1.6.0"));
    // Der zweite Klick fordert die neue Version an und räumt den Grund weg
    find(card, "update-install")!.click();
    await card.updateComplete;
    expect(card.requested?.version).toBe("1.6.0");
    expect(card.shadowRoot!.querySelector("[role=alert]")).toBeNull();
  });

  it("ohne neueres Release verschwindet der Knopf", async () => {
    const card = await mount();
    core.info = { ...core.info, updateAvailable: false };
    await reject(card, { code: "update-unavailable", message: "x" });
    expect(find(card, "update-install")).toBeNull();
    expect(alert(card)).toBe(de.error["update-unavailable"]);
  });
});

describe("voltgate-update-card", () => {
  it("zeigt nach dem Klick sofort das neue Update, nie den Text des letzten", async () => {
    const card = await mount();
    expect(text(card)).toBeUndefined();
    find(card, "update-install")!.click();
    await card.updateComplete;
    expect(text(card)).toBe("Downloading and verifying 1.5.0 …");
    // Angenommen, aber der Updater hat die Anforderung noch nicht übernommen
    core.answer(Response.json({ id: "new" }));
    await vi.advanceTimersByTimeAsync(3100);
    expect(text(card)).toBe("Downloading and verifying 1.5.0 …");
    core.info = platform(status("new", "installing", "1.5.0"));
    await vi.advanceTimersByTimeAsync(3100);
    expect(text(card)).toBe("Installing 1.5.0 …");
    core.info = { ...platform(status("new", "done", "1.5.0")), updateAvailable: false };
    await vi.advanceTimersByTimeAsync(3100);
    expect(text(card)).toBe("Updated to 1.5.0.");
  });

  it("zeigt den Fehler des letzten Updates nach dem Klick nicht mehr", async () => {
    core.info = platform(status("old", "failed", "1.4.0"));
    const card = await mount();
    expect(find(card, "update-failed")).not.toBeNull();
    find(card, "update-install")!.click();
    await card.updateComplete;
    expect(find(card, "update-failed")).toBeNull();
    expect(text(card)).toBe("Downloading and verifying 1.5.0 …");
  });

  it("blendet die Zeile aus, wenn die Anforderung scheitert", async () => {
    const card = await mount();
    find(card, "update-install")!.click();
    await card.updateComplete;
    core.answer(Response.json({ code: "update-running", message: "x" }, { status: 409 }));
    await vi.waitFor(() => expect(card.shadowRoot!.querySelector("[role=alert]")).not.toBeNull());
    expect(text(card)).toBeUndefined();
  });
});
