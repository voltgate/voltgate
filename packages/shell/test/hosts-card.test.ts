// Karte „Eigene Domain“: Eingabe zu Hostname, Hinzufügen, Entfernen (mit Rückfrage bei der eigenen)
import type { SecuritySettings } from "@voltgate/sdk/schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hostFromInput } from "../src/pages/settings/hosts-model.js";

await import("@voltgate/ui");
await import("../src/pages/settings/hosts-card.js");
type HostsCard = import("../src/pages/settings/hosts-card.js").HostsCard;

describe("hostFromInput", () => {
  it("nimmt Namen und ganze Adressen", () => {
    expect(hostFromInput(" Voltgate.Example.org ")).toBe("voltgate.example.org");
    expect(hostFromInput("https://voltgate.example.org:8443/#/overview")).toBe(
      "voltgate.example.org",
    );
    expect(hostFromInput("voltgate.example.org.")).toBe("voltgate.example.org");
  });

  it("lehnt ab, was kein Hostname ist", () => {
    for (const input of ["", "  ", "*.example.org", "a b.example", "ftp://a.example", "[::1]"])
      expect(hostFromInput(input), input).toBeNull();
  });
});

describe("voltgate-hosts-card", () => {
  let stored: SecuritySettings;
  let puts: unknown[];

  beforeEach(() => {
    stored = { publicRead: true, allowedHosts: ["a.example"], configHosts: ["config.example"] };
    puts = [];
    vi.stubGlobal("fetch", (_url: string, init?: RequestInit) => {
      if (init?.method === "PUT") {
        const body = JSON.parse(init.body as string) as Partial<SecuritySettings>;
        puts.push(body);
        stored = { ...stored, ...body };
      }
      return Promise.resolve(Response.json(stored));
    });
  });
  afterEach(() => {
    document.body.replaceChildren();
    vi.unstubAllGlobals();
  });

  async function mount(): Promise<HostsCard> {
    const card = document.createElement("voltgate-hosts-card") as HostsCard;
    document.body.append(card);
    await vi.waitFor(() => expect(hosts(card)).toHaveLength(stored.allowedHosts.length + 1));
    return card;
  }
  const all = (card: HostsCard, selector: string) => [
    ...card.shadowRoot!.querySelectorAll<HTMLElement>(selector),
  ];
  const hosts = (card: HostsCard) => all(card, "[data-host]").map((row) => row.dataset.host);
  function add(card: HostsCard, value: string) {
    all(card, "input").forEach((input) => ((input as HTMLInputElement).value = value));
    all(card, "form")[0].dispatchEvent(new Event("submit", { cancelable: true }));
  }
  const remove = (card: HostsCard, host: string) =>
    card.shadowRoot!.querySelector<HTMLElement>(`[data-host="${host}"] voltgate-button`)!.click();

  it("fügt eine Domain zum gespeicherten Stand hinzu und meldet ungültige Eingaben", async () => {
    const card = await mount();
    // Inzwischen in einem anderen Browser ergänzt
    stored = { ...stored, allowedHosts: ["a.example", "b.example"] };
    add(card, "https://C.example/");
    await vi.waitFor(() => expect(puts).toHaveLength(1));
    // Nur die Domains, „Lesen ohne Anmeldung“ bleibt unberührt
    expect(puts).toEqual([{ allowedHosts: ["a.example", "b.example", "c.example"] }]);
    await vi.waitFor(() => expect(hosts(card)).toContain("c.example"));
    add(card, "*.example");
    await vi.waitFor(() => expect(all(card, "[role=alert]")).toHaveLength(1));
    expect(puts).toHaveLength(1);
  });

  it("entfernt ohne Rückfrage, Einträge aus config.json haben keinen Knopf", async () => {
    const card = await mount();
    expect(all(card, '[data-host="config.example"] voltgate-button')).toEqual([]);
    remove(card, "a.example");
    await vi.waitFor(() => expect(hosts(card)).toEqual(["config.example"]));
  });

  it("fragt vor dem Entfernen der Domain, unter der die Seite offen ist", async () => {
    stored = { ...stored, allowedHosts: [location.hostname] };
    const card = await mount();
    const confirm = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    Object.assign(card.shadowRoot!.querySelector("voltgate-confirm-dialog")!, { ask: confirm });
    remove(card, location.hostname);
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(card.busy).toBe(false));
    expect(puts).toEqual([]);
    remove(card, location.hostname);
    await vi.waitFor(() => expect(puts).toEqual([{ allowedHosts: [] }]));
  });
});
