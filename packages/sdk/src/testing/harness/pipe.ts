// Verbindung Core ↔ Addon im selben Prozess: JSON-Texte wie über den MessagePort, zugestellt als Microtask
import type { RpcTransport } from "../../internal/rpc-channel.js";
import type { CoreConnection } from "../../worker/transport.js";

export interface Pipe {
  /** Seite des Addons (für `startRuntime`) */
  addon: CoreConnection;
  /** Seite des Cores; `receive` bekommt die Texte des Addons */
  core(receive: (text: string) => void): RpcTransport;
}

/** Zustellung als Microtask: keine Rekursion zwischen Anfrage und Antwort, Reihenfolge bleibt */
export function createPipe(): Pipe {
  let toAddon: (text: string) => void = () => undefined;
  let toCore: (text: string) => void = () => undefined;
  const deliver = (target: () => (text: string) => void, text: string) =>
    queueMicrotask(() => target()(text));
  return {
    addon: {
      send: (text) => deliver(() => toCore, text),
      onMessage: (listener) => void (toAddon = listener),
      exit: () => undefined,
    },
    core: (receive) => {
      toCore = receive;
      return { send: (text) => deliver(() => toAddon, text) };
    },
  };
}
