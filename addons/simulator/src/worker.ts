// Simulator: virtuelle Anlage aus Netz, PV, Batterie, Wallbox, Steckdosen und Haus, dazu Tarif,
// PV-Prognose und Wetter. Die Zeit (auch der Zeitraffer) kommt ausschließlich von der Core-Uhr
// `ctx.clock`.
import {
  defineAddon,
  HttpError,
  type AddonContext,
  type RouteRequest,
  type SettingValues,
} from "@voltgate/sdk/worker";
import { deviceTypes } from "./devices.js";
import type { Member } from "./model.js";
import type { Weather } from "./profiles.js";
import { FAULTS, Simulation, type Fault } from "./simulation.js";
import { simForecast } from "./forecast.js";
import { simTariff } from "./tariff.js";
import { simWeather } from "./weather.js";

let simulation: Simulation | null = null;

function current(): Simulation {
  if (!simulation) throw new Error("simulator not started");
  return simulation;
}

function applySettings(values: SettingValues): void {
  const weather = (values.scenario ?? "sunny") as Weather;
  const interval = typeof values.interval === "number" ? values.interval : 5;
  current().configure(weather, interval);
}

/** Mitglied der Art `kind` mit der Kennung aus dem Pfad, sonst 404 */
function memberOf<K extends Member["kind"]>(request: RouteRequest, kind: K) {
  const member = current().plant.get(request.params.id ?? "");
  if (member?.kind !== kind)
    throw new HttpError(404, "not-found", `No ${kind} ${request.params.id}`);
  return member as Extract<Member, { kind: K }>;
}

function body(request: RouteRequest): Record<string, unknown> {
  return typeof request.body === "object" && request.body !== null
    ? (request.body as Record<string, unknown>)
    : {};
}

export default defineAddon({
  start(ctx: AddonContext) {
    simulation = new Simulation(ctx.clock);
    applySettings(ctx.settings.all());
    ctx.settings.onChange(applySettings);
  },
  stop() {
    simulation?.stop();
  },
  devices: {
    ...deviceTypes(current),
    "sim-tariff": simTariff,
    "sim-forecast": simForecast(current),
    "sim-weather": simWeather(current),
  },
  routes: {
    // Schaltung am Gerät (Handschaltung), nur mit `manual` in der Config
    "POST /switch/:id": {
      scope: "control",
      handler: (request) => {
        const member = memberOf(request, "switch");
        if (!member.manual) throw new HttpError(409, "manual-off", "simulator.error.manualOff");
        member.on = body(request).on === true;
        current().refresh();
        return { on: member.on };
      },
    },
    // Auto an- oder abstecken, Freigabe und Strom wie in der App der Wallbox (Handschaltung)
    "POST /charger/:id": {
      scope: "control",
      handler: (request) => {
        const member = memberOf(request, "charger");
        const change = body(request);
        if (typeof change.connected === "boolean") member.connected = change.connected;
        if (typeof change.enabled === "boolean") member.enabled = change.enabled;
        if (typeof change.current === "number") member.current = change.current;
        current().refresh();
        return { connected: member.connected, enabled: member.enabled, current: member.current };
      },
    },
    // Szenario-Schritt: Fehlermodus eines Geräts zur Laufzeit (z. B. Ausfall des Netzzählers)
    "POST /fault/:id": {
      scope: "control",
      handler: (request) => {
        const id = request.params.id ?? "";
        const fault = body(request).fault as Fault;
        if (!current().plant.get(id)) throw new HttpError(404, "not-found", `No device ${id}`);
        if (!FAULTS.includes(fault))
          throw new HttpError(422, "fault-invalid", "simulator.error.fault");
        current().faults.set(id, fault);
        current().refresh();
        return { id, fault };
      },
    },
    // Szenario-Schritt: Unter der „Adresse“ (im Simulator der Gerätetyp) antwortet ein anderes Gerät
    "POST /identity/:id": {
      scope: "control",
      handler: (request) => {
        const id = request.params.id ?? "";
        const type = current().types.get(id);
        const identity = body(request).identity;
        if (!type) throw new HttpError(404, "not-found", `No device ${id}`);
        if (typeof identity !== "string" || identity.length === 0 || identity.length > 80)
          throw new HttpError(422, "identity-invalid", "simulator.error.identity");
        current().identities.set(type, identity);
        current().refresh();
        return { id, type, identity };
      },
    },
    "GET /balance": { scope: "read", handler: () => current().plant.balance },
  },
});
