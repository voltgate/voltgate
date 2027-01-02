// REST-Helfer für E2E-Tests mit Playwright: Anfragen mit dem Cookie der angemeldeten Seite und der eigenen
// Herkunft (Origin-Prüfung des Cores), Verbindungen und Geräte anlegen, Haus setzen, Benutzer anlegen und
// freigeben. Fehler werfen mit Status und Text.
import type { APIResponse, Page } from "@playwright/test";
import type { Asset, AssetFunction, AssetList } from "../schema/asset.js";
import type { UserRole } from "../schema/api/auth.js";
import type { UserCreated } from "../schema/api/users.js";
import type {
  CircuitBody,
  FeedInRate,
  FloorsBody,
  GridLimits,
  HouseInfo,
  RoomBody,
} from "../schema/house.js";

export interface NewDevice {
  /** Standard `simulator` */
  addon?: string;
  type: string;
  name: string;
  config?: Record<string, unknown>;
}

/** Gerät an einer vorhandenen Verbindung (Kennung) oder an einer neuen */
export interface NewAsset {
  device: string | NewDevice;
  function: AssetFunction;
  /** Kennung des Geräts aus dem Namen (`Wallbox` → `wallbox`) */
  name: string;
  room?: string | null;
  circuit?: string | null;
  /** „Schalten erlauben“, Standard aus */
  switchable?: boolean;
  settings?: Record<string, unknown>;
}

/** Teile des Hauses; Räume und Stromkreise werden in dieser Reihenfolge angelegt */
export interface NewHouse {
  grid?: GridLimits;
  /** Vergütung für Einspeisung; der erste Satz mit `from: null` */
  feedIn?: FeedInRate[];
  floors?: FloorsBody;
  rooms?: RoomBody[];
  /** `parent` und `meter` verweisen auf vorher angelegte Kreise bzw. Geräte */
  circuits?: CircuitBody[];
}

/** Benutzer für `createUser`; Standard Rolle `user` */
export interface NewUser {
  name: string;
  login: string;
  role?: UserRole;
}

export interface VoltgateApi {
  get<T>(path: string): Promise<T>;
  post<T = unknown>(path: string, data: object): Promise<T>;
  put<T = unknown>(path: string, data: object): Promise<T>;
  /** Legt eine Verbindung an und liefert ihre Id */
  createDevice(device: NewDevice): Promise<string>;
  /** Legt ein Gerät an (mit neuer Verbindung, wenn `device` ein Objekt ist) */
  createAsset(asset: NewAsset): Promise<Asset>;
  /** Setzt Netzgrenzen, Vergütung und Etagen, legt Räume und Stromkreise an */
  setHouse(house: NewHouse): Promise<HouseInfo>;
  /**
   * Legt einen Benutzer an (nur Admin); liefert ID und Startpasswort. Nach der Anmeldung damit ist die
   * Sitzung nur lesend, bis `PUT /api/v1/auth/password` ein eigenes Passwort setzt.
   */
  createUser(user: NewUser): Promise<{ id: number; password: string }>;
  /** Ersetzt die Freigaben eines Users durch die Geräte `assets` (nur Admin) */
  setGrants(id: number, assets: string[]): Promise<void>;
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
    createDevice: async (device) =>
      (await api.post<{ id: string }>("/api/v1/devices", deviceBody(device))).id,
    createAsset: async (asset) => {
      const { assets } = await api.post<AssetList>("/api/v1/assets", assetBody(asset));
      return assets[0];
    },
    setHouse: (house) => setHouse(api, house),
    createUser: (user) => createUser(api, user),
    setGrants: async (id, assets) => void (await api.put(`/api/v1/users/${id}/grants`, { assets })),
  };
  return api;
}

async function createUser(api: VoltgateApi, { role = "user", ...user }: NewUser) {
  const created = await api.post<UserCreated>("/api/v1/users", { ...user, role });
  return { id: created.user.id, password: created.password };
}

function deviceBody({ addon = "simulator", type, name, config = {} }: NewDevice) {
  return { addon, type, name, config };
}

function assetBody(asset: NewAsset) {
  const { device, ...fields } = asset;
  const connection = typeof device === "string" ? { id: device } : deviceBody(device);
  return { device: connection, assets: [fields] };
}

async function setHouse(api: VoltgateApi, house: NewHouse): Promise<HouseInfo> {
  if (house.grid) await api.put("/api/v1/house/grid", house.grid);
  if (house.feedIn) await api.put("/api/v1/house/feed-in", { rates: house.feedIn });
  if (house.floors) await api.put("/api/v1/house/floors", house.floors);
  for (const room of house.rooms ?? []) await api.post("/api/v1/house/rooms", room);
  for (const circuit of house.circuits ?? []) await api.post("/api/v1/house/circuits", circuit);
  return api.get<HouseInfo>("/api/v1/house");
}

async function bodyOf<T>(response: APIResponse, method: string, path: string): Promise<T> {
  const text = await response.text();
  if (!response.ok()) throw new Error(`${method} ${path}: ${response.status()} ${text}`);
  return (text ? JSON.parse(text) : undefined) as T;
}
