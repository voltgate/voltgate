import { afterEach, describe, expect, it, vi } from "vitest";

const { showToast, TOAST_MS } = await import("../src/toast.js");
type ToastHost = import("../src/toast.js").ToastHost;

async function mount(): Promise<ToastHost> {
  const host = document.createElement("voltgate-toast-host") as ToastHost;
  document.body.append(host);
  await host.updateComplete;
  return host;
}

const toast = (host: ToastHost) => host.shadowRoot!.querySelector("[data-testid=toast]");

afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
});

describe("voltgate-toast-host", () => {
  it("zeigt die Meldung in der Live-Region und blendet sie nach der Anzeigedauer aus", async () => {
    vi.useFakeTimers();
    const host = await mount();
    showToast("Alle Addons sind auf dem neuesten Stand.");
    await host.updateComplete;
    expect(host.shadowRoot!.querySelector("[aria-live=polite]")!.textContent).toContain(
      "Alle Addons sind auf dem neuesten Stand.",
    );
    expect(toast(host)!.classList.contains("success")).toBe(true);
    vi.advanceTimersByTime(TOAST_MS);
    await host.updateComplete;
    expect(toast(host)).toBeNull();
  });

  it("eine neue Meldung ersetzt die vorige und startet die Anzeigedauer neu", async () => {
    vi.useFakeTimers();
    const host = await mount();
    showToast("erste");
    vi.advanceTimersByTime(TOAST_MS - 1000);
    showToast("zweite", "warning");
    vi.advanceTimersByTime(TOAST_MS - 1000);
    await host.updateComplete;
    expect(toast(host)!.textContent).toContain("zweite");
    expect(toast(host)!.classList.contains("warning")).toBe(true);
  });

  it("„Schließen“ blendet sofort aus", async () => {
    const host = await mount();
    showToast("Hinweis");
    await host.updateComplete;
    host.shadowRoot!.querySelector("button")!.click();
    await host.updateComplete;
    expect(toast(host)).toBeNull();
  });

  it("ohne Host geht die Meldung verloren, ohne Fehler", () => {
    expect(() => showToast("niemand hört zu")).not.toThrow();
  });
});
