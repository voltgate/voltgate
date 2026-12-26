import type { PlatformInfo, UpdateStatusSchema } from "@voltgate/sdk/schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Karte „Update“: Rückmeldung nach dem Klick, wenn noch der Stand des letzten Updates vorliegt
await import("@voltgate/ui");
await import("../src/pages/settings/update-card.js");
type UpdateCard = import("../src/pages/settings/update-card.js").UpdateCard;

const status = (
  id: string,
  state: UpdateStatusSchema["state"],
  version: string,
): UpdateStatusSchema => ({ id, state, version, at: "2026-12-23T10:00:00Z" });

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
