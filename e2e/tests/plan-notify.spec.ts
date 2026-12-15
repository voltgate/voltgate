import type { Page } from "@playwright/test";
import type { DecisionList, SiteNode } from "@voltgate/sdk/schema";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "../helpers/fixtures.js";
import { createDevice, login, sameOrigin } from "../helpers/session.js";
import type { StartedCore } from "../helpers/start-core.js";

/** Winternacht 03:40 Ortszeit (Berlin), kaum PV; 1 s echte Zeit = 2 min Core-Zeit */
test.use({ coreArgs: ["--time-scale", "120", "--start-time", "2026-01-10T03:40:00+01:00"] });

const CHEAP_FROM = Date.parse("2026-01-10T04:00:00+01:00");
const DEADLINE = Date.parse("2026-01-10T07:00:00+01:00");

/** Webhook-Fake: merkt sich die JSON-Bodies */
async function startWebhook(): Promise<{
  url: string;
  bodies: { event: string }[];
  server: Server;
}> {
  const bodies: { event: string }[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      bodies.push(JSON.parse(Buffer.concat(chunks).toString("utf8")) as { event: string });
      res.writeHead(204).end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}/hook`, bodies, server };
}

function apiOf(page: Page, core: StartedCore) {
  const url = (path: string) => `${core.url}${path}`;
  return {
    put: async (path: string, data: object) => {
      const response = await page.request.put(url(path), sameOrigin(core, data));
      expect(response.ok(), await response.text()).toBe(true);
    },
    post: async (path: string, data: object) => {
      const response = await page.request.post(url(path), sameOrigin(core, data));
      expect(response.ok(), await response.text()).toBe(true);
    },
    get: async <T>(path: string) => (await (await page.request.get(url(path))).json()) as T,
  };
}

const node = (id: string, type: SiteNode["type"], device: string, capability: string) => ({
  ...{ id, type, name: id, parent: type === "grid" ? null : "netz" },
  ...{ device, capability, settings: {} },
});

/** Netz, Haus, Wallbox, Tarif (04:00–05:00 günstig), kleine PV-Prognose und Webhook */
async function plant(page: Page, core: StartedCore, webhook: string) {
  const api = apiOf(page, core);
  await api.put("/api/v1/settings/system", { timezone: "Europe/Berlin" });
  for (const addon of ["strategy-plan", "notify"]) {
    await api.put(`/api/v1/addons/${addon}/enabled`, { enabled: true, confirm: true });
  }
  const prices = Array.from({ length: 24 }, (_, hour) => (hour === 4 ? 5 : 30));
  await createDevice(page, core, "sim-tariff", "Tarif", { prices });
  await createDevice(page, core, "sim-forecast", "Prognose", { kwp: 1 });
  await createDevice(page, core, "notify-webhook", "Webhook", { url: webhook }, "notify");
  const grid = await createDevice(page, core, "sim-grid", "Netzzähler");
  const house = await createDevice(page, core, "sim-house", "Hauslast");
  const wallbox = await createDevice(page, core, "sim-charger", "Wallbox");
  const nodes = [
    node("netz", "grid", grid, "meter.power@1"),
    node("haus", "consumer", house, "meter.power@1"),
    node("wallbox", "consumer", wallbox, "charger@1"),
  ];
  await api.put("/api/v1/site", { version: 0, nodes });
  await api.put("/api/v1/control/settings", { dryRun: false });
  return { api, wallbox };
}

interface PlanRoute {
  plan: { deliveredWh: number; energyWh: number; slots: { start: number }[] } | null;
}

test("Ladeplan: Wallbox lädt 10 kWh in der günstigen Nachtstunde, Webhook meldet das Ende", async ({
  page,
  core,
}) => {
  test.setTimeout(150_000);
  const webhook = await startWebhook();
  try {
    await login(page, core, "/login");
    const { api, wallbox } = await plant(page, core, webhook.url);
    await api.put("/api/v1/strategies/strategy-plan/plan/targets/wallbox", {
      enabled: true,
      config: { energyKwh: 10, deadline: "07:00" },
    });
    const plan = () => api.get<PlanRoute>("/api/v1/addons/strategy-plan/routes/plan/wallbox");

    // Der Plan legt die Netz-Slots in die günstige Stunde
    await expect
      .poll(async () => (await plan()).plan?.slots[0]?.start, { timeout: 15_000 })
      .toBe(CHEAP_FROM);

    // Ziel erreicht, die Vorgaben lagen in der günstigen Stunde
    await expect
      .poll(async () => (await plan()).plan?.deliveredWh ?? 0, {
        timeout: 90_000,
        intervals: [1000],
      })
      .toBeGreaterThanOrEqual(10_000);
    const { entries } = await api.get<DecisionList>("/api/v1/control/decisions?consumer=wallbox");
    const planned = entries.filter((e) => e.directives.some((d) => d.addon === "strategy-plan"));
    expect(planned.length).toBeGreaterThan(0);
    for (const entry of planned) {
      expect(entry.ts).toBeGreaterThanOrEqual(CHEAP_FROM);
      expect(entry.ts).toBeLessThan(DEADLINE);
    }

    // Auto abstecken: Ende der Sitzung kommt per Webhook
    await api.post(`/api/v1/addons/simulator/routes/charger/${wallbox}`, { connected: false });
    await expect
      .poll(() => webhook.bodies.map((body) => body.event), { timeout: 30_000 })
      .toContain("session.ended");

    // Kurzinfo im Detail des Verbrauchers
    await page.getByRole("navigation").getByRole("link", { name: "Verbraucher" }).click();
    await page.locator("[data-consumer=wallbox]").getByRole("button", { name: "wallbox" }).click();
    await expect(page.getByTestId("plan-summary")).toContainText(
      "10 kWh bis 07:00 · Ziel erreicht",
    );
  } finally {
    await new Promise<void>((resolve) => webhook.server.close(() => resolve()));
  }
});
