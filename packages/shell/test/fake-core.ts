// Nachgebauter Core für Tests von Shell-Elementen: ersetzt `fetch` und `WebSocket`, protokolliert
// Anfragen und stellt die Shell auf Deutsch. Mit `fetch` als Grenze laufen `api.ts` und die
// Fehlertexte echt mit.
import { flattenMessages } from "@voltgate/sdk/internal";
import type { SessionInfo, SystemInfo, WsServerMessage, WsTopic } from "@voltgate/sdk/schema";
import type { LitElement } from "lit";
import { expect, vi } from "vitest";
import coreDe from "../../core/i18n/de.json?raw";
import type { ConfirmDialog } from "../src/confirm-dialog.js";
import { store, t } from "../src/store.js";
import { useCoreTexts } from "./core-texts.js";

export interface Call {
  method: string;
  /** Mit Query, z. B. `/api/v1/marketplace?channel=stable` */
  path: string;
  /** JSON-Body als Objekt, sonst wie gesendet (z. B. eine Datei); fehlt ohne Body */
  body?: unknown;
}

/** Fehlerantwort des Cores: `{code, message, details}` mit Status */
export class ApiFailure {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly details: Record<string, unknown> = {},
  ) {}
}

type Reply = object | ApiFailure;
/** Antwort je „METHODE Pfad“ (mit oder ohne Query); eine Funktion darf auch später antworten */
export type Answer = Reply | ((call: Call) => Reply | Promise<Reply>);

export interface FakeCore {
  calls: Call[];
  /** Nur Anfragen, die nicht GET sind */
  writes(): Call[];
  /** Vergisst das Protokoll, z. B. nach dem Laden der Seite */
  clear(): void;
  answer(key: string, answer: Answer): void;
  /** Ereignis eines WebSocket-Themas an alle Abos */
  emit(topic: WsTopic, payload: unknown): void;
  /** Räumt das DOM, stellt die Globals wieder her; wirft bei Anfragen ohne hinterlegte Antwort */
  restore(): void;
}

/** Socket, der sofort öffnet und seine Themen kennt */
class FakeSocket extends EventTarget {
  readonly OPEN = 1;
  readyState = 0;
  readonly topics = new Set<string>();

  constructor(private readonly sockets: Set<FakeSocket>) {
    super();
    sockets.add(this);
    queueMicrotask(() => {
      if (this.readyState !== 0) return;
      this.readyState = 1;
      this.dispatchEvent(new Event("open"));
    });
  }

  send(data: string): void {
    const { type, topic } = JSON.parse(data) as { type: string; topic: string };
    if (type === "subscribe") this.topics.add(topic);
    else this.topics.delete(topic);
  }

  close(): void {
    this.readyState = 3;
    this.sockets.delete(this);
    this.dispatchEvent(Object.assign(new Event("close"), { code: 1000 }));
  }

  event(message: WsServerMessage): void {
    this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(message) }));
  }
}

/** Texte für `store.reloadTexts()`; ohne sie ersetzten Addon-Aktionen die deutschen Texte des Cores */
const TEXTS: Record<string, Answer> = {
  "GET /api/v1/i18n/de": flattenMessages(JSON.parse(coreDe), "core"),
  "GET /api/v1/i18n/en": {},
};

function toCall(path: string, init: RequestInit = {}): Call {
  const call = { method: init.method ?? "GET", path };
  if (init.body === undefined || init.body === null) return call;
  return { ...call, body: typeof init.body === "string" ? JSON.parse(init.body) : init.body };
}

function toResponse(reply: Reply): Response {
  if (!(reply instanceof ApiFailure)) return Response.json(reply);
  const { status, code, details } = reply;
  return Response.json({ code, message: `message of ${code}`, details }, { status });
}

export function fakeCore(initial: Record<string, Answer> = {}): FakeCore {
  const answers = new Map(Object.entries({ ...TEXTS, ...initial }));
  const sockets = new Set<FakeSocket>();
  const unanswered: string[] = [];
  const calls: Call[] = [];
  const info = store.info;
  const restoreTexts = useCoreTexts();

  const respond = async (call: Call): Promise<Response> => {
    const key = `${call.method} ${call.path}`;
    const answer = answers.get(key) ?? answers.get(key.split("?")[0]);
    if (!answer) unanswered.push(key);
    const reply = typeof answer === "function" ? await answer(call) : answer;
    return toResponse(reply ?? new ApiFailure(404, "not-found"));
  };
  vi.stubGlobal("fetch", (path: string | URL, init?: RequestInit) => {
    const call = toCall(String(path), init);
    calls.push(call);
    return respond(call);
  });
  vi.stubGlobal(
    "WebSocket",
    class extends FakeSocket {
      constructor() {
        super(sockets);
      }
    },
  );

  return {
    calls,
    writes: () => calls.filter((call) => call.method !== "GET"),
    clear: () => void calls.splice(0),
    answer: (key, answer) => void answers.set(key, answer),
    emit(topic, payload) {
      const targets = [...sockets].filter((socket) => socket.topics.has(topic));
      if (targets.length === 0) throw new Error(`no subscription for ${topic}`);
      const message = { type: "event", topic, payload } as WsServerMessage;
      targets.forEach((socket) => socket.event(message));
    },
    restore() {
      // Zuerst die Elemente: Beim Entfernen schließen sie ihre Abos, sonst bliebe die Verbindung in ws.ts
      document.body.replaceChildren();
      vi.unstubAllGlobals();
      restoreTexts();
      store.info = info;
      if (unanswered.length > 0) throw new Error(`no answer for ${unanswered.join(", ")}`);
    },
  };
}

/** Antwort von `GET /api/v1/system/info`, Standard Admin; `null` = nicht angemeldet */
export function systemInfo(session: Partial<SessionInfo> | null = {}): SystemInfo {
  const user = { id: 1, name: "Ada Admin", login: "ada", role: "admin" as const };
  const admin: SessionInfo = {
    ...{ authenticated: true, scope: "admin", switchable: "all" },
    user: { ...user, passwordChange: false },
  };
  const anonymous: SessionInfo = {
    ...{ authenticated: false, scope: "read", user: null, switchable: [] },
  };
  return {
    ...{ version: "1.0.0", api: "1.0.0", setupRequired: false, publicRead: true },
    ...{ timezone: "Europe/Berlin", houseName: null },
    session: session ? { ...admin, ...session } : anonymous,
  };
}

/** Sitzung der Shell, Standard Admin; `null` = nicht angemeldet */
export function signIn(session: Partial<SessionInfo> | null = {}): void {
  store.info = systemInfo(session);
  store.changed();
}

/** Erzeugt ein Element im Dokument und wartet, bis es geladen und gerendert ist */
export async function mount<T extends LitElement>(tag: string, props: object = {}): Promise<T> {
  const element = document.createElement(tag) as T;
  Object.assign(element, props);
  document.body.append(element);
  await idle();
  await element.updateComplete;
  return element;
}

/** Wartet, bis beantwortete Anfragen verarbeitet und die Elemente gerendert sind */
export async function idle(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
}

/** Element im Shadow DOM; `path` führt durch verschachtelte Elemente und wirft ohne Treffer */
export function find<T extends HTMLElement = HTMLElement>(root: Element, ...path: string[]): T {
  let current: Element = root;
  for (const selector of path) {
    const next: Element | null | undefined = current.shadowRoot?.querySelector(selector);
    if (!next) throw new Error(`${selector} not found in <${current.localName}>`);
    current = next;
  }
  return current as T;
}

export const findAll = <T extends HTMLElement = HTMLElement>(root: Element, selector: string) => [
  ...root.shadowRoot!.querySelectorAll<T>(selector),
];

/** Knopf mit genau dieser Beschriftung */
export function button(root: Element, label: string): HTMLElement {
  const all = findAll(root, "voltgate-button, button");
  const found = all.find((each) => each.textContent.trim() === label);
  if (!found) throw new Error(`button "${label}" not found in <${root.localName}>`);
  return found;
}

/** Klickt und wartet auf die Folgen */
export async function click(target: HTMLElement): Promise<void> {
  target.click();
  await idle();
}

/**
 * Hält die Antworten auf „METHODE Pfad“ zurück, damit eine Aktion noch läuft; die gelieferte Funktion
 * gibt sie frei und wartet auf die Folgen
 */
export function hold(core: FakeCore, key: string, reply: Reply = {}): () => Promise<void> {
  const waiting: (() => void)[] = [];
  core.answer(key, () => new Promise((resolve) => waiting.push(() => resolve(reply))));
  return async () => {
    waiting.splice(0).forEach((release) => release());
    await idle();
  };
}

/** Löst dieselbe Aktion zweimal aus, bevor das Element neu rendert, wie ein Doppelklick */
export async function twice(act: () => unknown): Promise<void> {
  void act();
  void act();
  await idle();
}

/** Schreibt in ein Feld wie der Nutzer: Wert (bzw. Haken), dann `input` und `change` */
export async function fill(
  field: HTMLInputElement | HTMLSelectElement,
  value: string | boolean,
): Promise<void> {
  if (typeof value === "string") field.value = value;
  else (field as HTMLInputElement).checked = value;
  for (const type of ["input", "change"])
    field.dispatchEvent(new Event(type, { bubbles: true, composed: true }));
  await idle();
}

/** Sendet das Formular des Elements ab */
export async function submit(root: Element, selector = "form"): Promise<void> {
  const event = new Event("submit", { bubbles: true, cancelable: true });
  find(root, selector).dispatchEvent(event);
  await idle();
}

/** Text der Fehlermeldung, "" ohne */
export const alertText = (root: Element): string =>
  findAll(root, "[role=alert]")
    .map((each) => each.textContent.trim())
    .join(" ");

/** Text zu einem Fehlercode des Cores */
export function coreError(code: string, params?: Record<string, string | number>): string {
  const key = `core.error.${code}`;
  const text = t(key, params);
  if (text === key) throw new Error(`no text for ${key}`);
  return text;
}

/** Offener Bestätigungsdialog im Shadow DOM von `root` */
export async function openDialog(root: Element): Promise<ConfirmDialog> {
  const dialog = find<ConfirmDialog>(root, "voltgate-confirm-dialog");
  await vi.waitFor(() => expect(dialog.open).toBe(true));
  await idle();
  return dialog;
}

/** Bestätigt den Dialog bzw. schließt ihn über das Kreuz */
export async function answerDialog(root: Element, confirmed: boolean): Promise<void> {
  const dialog = await openDialog(root);
  if (confirmed) find(dialog, "[data-testid=confirm]").click();
  else find(dialog, "voltgate-dialog", "button.close").click();
  await idle();
  expect(dialog.open).toBe(false);
}
