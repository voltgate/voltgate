// HTTP-Fake des Geräts für Tests und `voltgate-addon dev`: gleiche API wie das echte Gerät
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export interface FakePlug {
  host: string;
  port: number;
  state: { on: boolean; load: number; energy: number; requests: string[] };
  close(): Promise<void>;
}

/** Startet den Fake (Port 0: frei); `load` ist die Leistung in W, solange eingeschaltet */
export async function startFakePlug(load = 1200, port = 0): Promise<FakePlug> {
  const state = { on: false, load, energy: 5000, requests: [] as string[] };
  const server = createServer((req, res) => void answer(state, req, res));
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  const close = () =>
    new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  return { host: "127.0.0.1", port: address.port, state, close };
}

async function answer(state: FakePlug["state"], req: IncomingMessage, res: ServerResponse) {
  state.requests.push(`${req.method} ${req.url}`);
  let body = "";
  for await (const chunk of req) body += String(chunk);
  if (req.method === "POST" && req.url === "/switch") {
    state.on = (JSON.parse(body) as { on: boolean }).on;
  } else if (req.method !== "GET" || req.url !== "/status") {
    res.writeHead(404).end();
    return;
  }
  const power = state.on ? state.load : 0;
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({ on: state.on, power, energy: state.energy }));
}

// Direkt gestartet (`npm run fake`): Gerät für `npm run dev` unter 127.0.0.1:8099
if (import.meta.main) {
  const plug = await startFakePlug(1200, Number(process.argv[2] ?? 8099));
  process.stdout.write(`fake device on ${plug.host}:${plug.port}\n`);
}
