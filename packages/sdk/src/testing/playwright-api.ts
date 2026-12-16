// REST-Helfer für E2E-Tests mit Playwright: Anfragen mit dem Cookie der angemeldeten Seite und der eigenen
// Herkunft (Origin-Prüfung des Cores), Geräte anlegen, Anlage setzen. Fehler werfen mit Status und Text.
import type { APIResponse, Page } from "@playwright/test";
import type { Site, SiteNode } from "../schema/site.js";

export interface NewDevice {
  /** Standard `simulator` */
  addon?: string;
  type: string;
  name: string;
  config?: Record<string, unknown>;
}

export interface VoltgateApi {
  get<T>(path: string): Promise<T>;
  post<T = unknown>(path: string, data: object): Promise<T>;
  put<T = unknown>(path: string, data: object): Promise<T>;
  /** Legt ein Gerät an und liefert seine Id */
  createDevice(device: NewDevice): Promise<string>;
  /** Ersetzt den Anlagenbaum (auf der aktuellen Version) */
  setSite(nodes: SiteNode[]): Promise<Site>;
}

/** API des Cores unter `url` im Namen der angemeldeten Seite */
export function voltgateApi(page: Page, url: string): VoltgateApi {
  const options = (data: object) => ({ data, headers: { origin: url } });
  const api: VoltgateApi = {
    get: async (path) => bodyOf(await page.request.get(`${url}${path}`), "GET", path),
    post: async (path, data) =>
      bodyOf(await page.request.post(`${url}${path}`, options(data)), "POST", path),
    put: async (path, data) =>
      bodyOf(await page.request.put(`${url}${path}`, options(data)), "PUT", path),
    createDevice: async ({ addon = "simulator", type, name, config = {} }) => {
      const device = { addon, type, name, config };
      return (await api.post<{ id: string }>("/api/v1/devices", device)).id;
    },
    setSite: async (nodes) => {
      const { version } = await api.get<Site>("/api/v1/site");
      return api.put<Site>("/api/v1/site", { version, nodes });
    },
  };
  return api;
}

/** Knoten des Anlagenbaums; ohne `parent` hängt er am Netzknoten `netz` (das Netz selbst an nichts) */
export function siteNode(
  id: string,
  type: SiteNode["type"],
  device: string,
  capability: string,
  parent: string | null = type === "grid" ? null : "netz",
): SiteNode {
  return { id, type, name: id, parent, device, capability, settings: {} };
}

async function bodyOf<T>(response: APIResponse, method: string, path: string): Promise<T> {
  const text = await response.text();
  if (!response.ok()) throw new Error(`${method} ${path}: ${response.status()} ${text}`);
  return (text ? JSON.parse(text) : undefined) as T;
}
