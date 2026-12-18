// View-Harness: rendert eine View mit einem Fake-`ViewContext` (in `happy-dom` oder einem Browser)
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { flattenMessages, translate, type Messages } from "../internal/i18n.js";
import { canSetTarget, canSwitch, type SwitchAsset } from "../access.js";
import type { SessionInfo } from "../schema/api/system.js";
import type { WsFilter, WsTopic } from "../schema/api/ws.js";
import type { SettingValue } from "../schema/settings-schema.js";
import type { Theme, ViewApiError, ViewApiInit, ViewContext } from "../view.js";
import { waitFor, type WaitOptions } from "./wait.js";

/** Antwort auf `ctx.api`; ein geworfener Fehler (z. B. `viewApiError`) lehnt die Anfrage ab */
export type ApiResponder = (path: string, init?: ViewApiInit) => unknown;

export interface ViewContextOptions {
  /** id des Addons, Standard `test-addon` */
  addon?: string;
  settings?: Record<string, SettingValue>;
  /** Funktion oder Tabelle `"<pfad>"` bzw. `"<METHODE> <pfad>"` → Antwort; sonst 404 */
  api?: ApiResponder | Record<string, unknown>;
  locale?: string;
  theme?: Theme;
  /** Zeitzone der Anlage; Standard `Europe/Berlin` */
  timezone?: string;
  /** Name des Hauses; Standard `null` */
  houseName?: string | null;
  /** Flache Texte (`<addon>.key` → Text); ohne: Schlüssel mit Parametern als JSON */
  messages?: Messages;
  /** Snapshot je WS-Thema, den ein neues Abo sofort bekommt */
  live?: Partial<Record<WsTopic, unknown>>;
  /** Sitzung; Standard Admin (`scope: "admin"`, `switchable: "all"`) */
  session?: Partial<SessionInfo>;
  /** Geräte für `canSwitch`/`canSetTarget`; unbekannte sind nicht schaltbar */
  assets?: SwitchAsset[];
}

/** Admin-Sitzung, Standard des Harness */
const ADMIN_SESSION: SessionInfo = {
  authenticated: true,
  scope: "admin",
  user: { id: 1, name: "Admin", login: "admin", role: "admin", passwordChange: false },
  switchable: "all",
};

export interface FakeViewContext extends ViewContext {
  /** Aufrufe von `ctx.api` in Reihenfolge */
  readonly calls: { path: string; init?: ViewApiInit }[];
  /** Ziele von `ctx.navigate` */
  readonly navigated: string[];
  /** Ereignis an alle Abos eines Themas (wie ein WS-Ereignis) */
  publish(topic: WsTopic, payload: unknown): void;
  /** Sprache oder Darstellung ändern; ruft die Listener von `onEnvChange` */
  setEnv(env: { locale?: string; theme?: Theme }): void;
}

interface Subscription {
  topic: WsTopic;
  filter: WsFilter | undefined;
  callback: (payload: unknown) => void;
}

/** Fehler wie aus `ctx.api` (HTTP-Status und Code) */
export function viewApiError(status: number, code: string, message = code): ViewApiError {
  return Object.assign(new Error(message), { status, code, details: {} });
}

export function createViewContext(options: ViewContextOptions = {}): FakeViewContext {
  const env = { locale: options.locale ?? "de", theme: options.theme ?? "light" };
  const navigated: string[] = [];
  return {
    addon: { id: options.addon ?? "test-addon", settings: options.settings ?? {} },
    navigated,
    navigate: (path) => void navigated.push(path),
    t: (key, params) => translateKey(options.messages, env.locale, key, params),
    locale: () => env.locale,
    theme: () => env.theme,
    timezone: () => options.timezone ?? "Europe/Berlin",
    houseName: () => options.houseName ?? null,
    ...accessParts({ ...ADMIN_SESSION, ...options.session }, options.assets ?? []),
    ...apiParts(responder(options.api)),
    ...liveParts(new Set(), options.live),
    ...envParts(env, new Set()),
  };
}

function accessParts(session: SessionInfo, assets: SwitchAsset[]) {
  const find = (id: string) => assets.find((asset) => asset.id === id);
  return {
    session: () => session,
    canSwitch: (id: string) => {
      const asset = find(id);
      return asset !== undefined && canSwitch(session, asset);
    },
    canSetTarget: (id: string) => canSetTarget(session, find(id)),
  };
}

function apiParts(respond: ApiResponder) {
  const calls: FakeViewContext["calls"] = [];
  return {
    calls,
    api: async <T>(path: string, init?: ViewApiInit) => {
      calls.push({ path, init });
      return (await respond(path, init)) as T;
    },
  };
}

function liveParts(subscriptions: Set<Subscription>, live: ViewContextOptions["live"] = {}) {
  return {
    subscribe(topic: WsTopic, filter: WsFilter | undefined, callback: (payload: unknown) => void) {
      const subscription = { topic, filter, callback };
      subscriptions.add(subscription);
      if (topic in live) callback(live[topic]);
      return () => void subscriptions.delete(subscription);
    },
    publish(topic: WsTopic, payload: unknown) {
      for (const sub of [...subscriptions]) if (sub.topic === topic) sub.callback(payload);
    },
  };
}

function envParts(env: { locale: string; theme: Theme }, listeners: Set<() => void>) {
  return {
    onEnvChange: (callback: () => void) => {
      listeners.add(callback);
      return () => void listeners.delete(callback);
    },
    setEnv(change: { locale?: string; theme?: Theme }) {
      Object.assign(env, change);
      for (const listener of [...listeners]) listener();
    },
  };
}

function responder(api: ViewContextOptions["api"]): ApiResponder {
  if (typeof api === "function") return api;
  const table = api ?? {};
  return (path, init) => {
    const key = `${init?.method ?? "GET"} ${path}`;
    if (key in table) return table[key];
    if (path in table) return table[path];
    throw viewApiError(404, "not-found", `No fake response for ${key}`);
  };
}

function translateKey(
  messages: Messages | undefined,
  locale: string,
  key: string,
  params?: Record<string, string | number>,
): string {
  if (messages) return translate({ [locale]: messages, en: messages }, locale, key, params);
  return params ? `${key} ${JSON.stringify(params)}` : key;
}

/** Texte eines Addons aus `<addonDir>/i18n/<locale>.json` für `messages` (Namensraum = id) */
export function loadViewMessages(addonDir: string, addonId: string, locale = "de"): Messages {
  const path = join(addonDir, "i18n", `${locale}.json`);
  if (!existsSync(path)) throw new Error(`${path} not found`);
  return flattenMessages(JSON.parse(readFileSync(path, "utf8")), addonId);
}

export interface RenderedView<E extends HTMLElement> {
  el: E;
  ctx: FakeViewContext;
  /** Shadow Root des Elements (bzw. das Element ohne Shadow DOM) */
  root: ParentNode;
  query<T extends Element = Element>(selector: string): T | null;
  /** Text von `[data-testid=<id>]` ohne Leerraum am Rand; `undefined`, wenn es fehlt */
  text(testId: string): string | undefined;
  /** Wartet, bis `check` einen Wert liefert (z. B. ein Element nach einer Anfrage) */
  waitFor<T>(check: () => T | null | undefined | false, options?: WaitOptions): Promise<T>;
  /** Wartet auf das nächste Rendern */
  update(): Promise<void>;
  remove(): void;
}

export interface RenderOptions extends ViewContextOptions {
  /** Eigener Kontext statt eines neuen aus den Optionen */
  ctx?: FakeViewContext;
}

/** Erzeugt `<tag>`, setzt `ctx` und die Slot-Properties, hängt es ein und wartet aufs Rendern */
export async function renderView<E extends HTMLElement = HTMLElement>(
  tag: string,
  props: Record<string, unknown> = {},
  options: RenderOptions = {},
): Promise<RenderedView<E>> {
  if (!customElements.get(tag)) throw new Error(`<${tag}> is not defined (import the view module)`);
  const ctx = options.ctx ?? createViewContext(options);
  const el = Object.assign(document.createElement(tag), { ctx }, props) as unknown as E;
  document.body.append(el);
  const rendered = renderedView(el, ctx);
  await rendered.update();
  return rendered;
}

function renderedView<E extends HTMLElement>(el: E, ctx: FakeViewContext): RenderedView<E> {
  const root: ParentNode = el.shadowRoot ?? el;
  const query = <T extends Element = Element>(selector: string) => root.querySelector<T>(selector);
  return {
    ...{ el, ctx, root, query },
    text: (testId) => query(`[data-testid="${testId}"]`)?.textContent?.trim(),
    waitFor: (check, options) => waitFor(check, options),
    update: async () => {
      await (el as { updateComplete?: Promise<unknown> }).updateComplete;
    },
    remove: () => el.remove(),
  };
}
