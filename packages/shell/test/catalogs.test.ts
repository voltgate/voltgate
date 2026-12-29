// Reiter „Kataloge“: übersetzte Fehler mit „Technische Details“, Ursachen fremder Server nur als Text
import type { CatalogInfo, ErrorResponse } from "@voltgate/sdk/schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import coreDe from "../../core/i18n/de.json?raw";
import { useCoreTexts } from "./core-texts.js";
import {
  fakeCore,
  fill,
  find as findIn,
  hold,
  mount as mountIn,
  submit as submitForm,
  twice,
} from "./fake-core.js";

await import("@voltgate/ui");
await import("../src/pages/addons/catalogs.js");
type Catalogs = import("../src/pages/addons/catalogs.js").AddonsCatalogs;

const de = JSON.parse(coreDe) as { error: Record<string, string> };

const catalog = (error: ErrorResponse | null): CatalogInfo => ({
  ...{ id: "voltgate", url: "https://catalog.test", keyId: null, tier: "official" },
  ...{ state: error ? "error" : "ok", entries: 0, error, fetchedAt: null },
});

const core = { error: null as ErrorResponse | null, add: (): Response => Response.json({}) };
let restore = () => {};

async function mount(): Promise<ShadowRoot> {
  const page = document.createElement("voltgate-addons-catalogs") as Catalogs;
  document.body.append(page);
  const root = page.shadowRoot!;
  await vi.waitFor(() => expect(root.querySelector("[data-catalog]")).not.toBeNull());
  return root;
}

const find = (root: ShadowRoot, id: string) =>
  root.querySelector<HTMLElement>(`[data-testid=${id}]`);

beforeEach(() => {
  restore = useCoreTexts();
  core.error = null;
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
    Promise.resolve(
      init?.method === "POST" && url.endsWith("/catalogs")
        ? core.add()
        : Response.json({ catalogs: [catalog(core.error)] }),
    ),
  );
});

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  restore();
});

describe("voltgate-addons-catalogs", () => {
  it("zeigt den Fehler eines Katalogs übersetzt, die Ursache in den Details", async () => {
    core.error = { code: "catalog-invalid", message: "signature does not match the file" };
    const root = await mount();
    expect(find(root, "catalog-error")!.textContent).toBe(de.error["catalog-invalid"]);
    expect(find(root, "error-details")!.textContent).toContain(
      "catalog-invalid · signature does not match the file",
    );
  });

  it("zeigt ohne Fehler keine Details", async () => {
    const root = await mount();
    expect(find(root, "catalog-error")).toBeNull();
    expect(find(root, "error-details")).toBeNull();
  });

  it("zeigt HTML in der Ursache als Text", async () => {
    const message = '<img src=x onerror="alert(1)"> & <b>fett</b>';
    core.error = { code: "catalog-invalid", message };
    const root = await mount();
    const details = find(root, "error-details")!;
    expect(details.textContent).toContain(message);
    expect(details.querySelector("img, b")).toBeNull();
  });

  it("zeigt einen gescheiterten Abruf nach „Hinzufügen“ mit Details", async () => {
    const body = { code: "download-failed", message: "https://x.test answered 404" };
    core.add = () => Response.json(body, { status: 502 });
    const root = await mount();
    const accept = root.querySelector<HTMLInputElement>("[name=accept]")!;
    accept.checked = true;
    accept.dispatchEvent(new Event("change"));
    const submit = new Event("submit", { bubbles: true, cancelable: true });
    root.querySelector("form")!.dispatchEvent(submit);
    await vi.waitFor(() => expect(root.querySelector("[role=alert]")).not.toBeNull());
    expect(root.querySelector("[role=alert]")!.textContent).toBe(de.error["download-failed"]);
    expect(find(root, "error-details")!.textContent).toContain(`${body.code} · ${body.message}`);
  });
});

describe("voltgate-addons-catalogs: Hinzufügen", () => {
  const CATALOGS = "/api/v1/catalogs";

  it("zweimal auslösen ergibt eine Anfrage", async () => {
    const server = fakeCore({
      [`POST ${CATALOGS}/refresh`]: { catalogs: [catalog(null)] },
      [`GET ${CATALOGS}`]: { catalogs: [catalog(null)] },
    });
    const release = hold(server, `POST ${CATALOGS}`);
    const page = await mountIn<Catalogs>("voltgate-addons-catalogs");
    await fill(findIn(page, "[name=accept]"), true);
    server.clear();
    await twice(() => submitForm(page));
    expect(server.writes().map((call) => call.path)).toEqual([CATALOGS]);
    await release();
    expect(server.calls.map((call) => `${call.method} ${call.path}`)).toEqual([
      `POST ${CATALOGS}`,
      `GET ${CATALOGS}`,
    ]);
    expect(page.busy).toBe(false);
    server.restore();
  });
});
