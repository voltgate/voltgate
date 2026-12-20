import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { PLATFORM_API_VERSION } from "@voltgate/sdk/internal";
import { setupAdmin, startTestCore, userSession, type TestCore } from "./helpers.js";

let core: TestCore;
let address: string | undefined;
const sockets: WebSocket[] = [];
afterEach(async () => {
  sockets.forEach((s) => s.terminate());
  await core?.stop();
  address = undefined;
});

async function connect(headers: Record<string, string> = {}) {
  address ??= await core.app.listen({ host: "127.0.0.1", port: 0 });
  const socket = new WebSocket(`${address.replace("http", "ws")}/api/v1/ws`, { headers });
  sockets.push(socket);
  const messages: unknown[] = [];
  const errors: Error[] = [];
  socket.on("message", (data) => messages.push(JSON.parse((data as Buffer).toString("utf8"))));
  // Abgelehnte Upgrades enden beim Aufräumen mit einem Fehler; er wird gesammelt, nicht geworfen
  socket.on("error", (err) => errors.push(err));
  const status = await new Promise<number>((resolve) => {
    socket.on("open", () => resolve(101));
    socket.on("unexpected-response", (_req, res) => resolve(res.statusCode ?? 0));
  });
  return { socket, messages, errors, status };
}

const until = async (check: () => boolean) => {
  for (let i = 0; i < 100 && !check(); i++) await new Promise((r) => setTimeout(r, 10));
};

describe("/api/v1/ws", () => {
  it("begrüßt mit der API-Version und liefert den Snapshot des Themas system", async () => {
    core = await startTestCore();
    await setupAdmin(core);
    const { socket, messages, status } = await connect();
    expect(status).toBe(101);
    socket.send(JSON.stringify({ type: "subscribe", topic: "system" }));
    await until(() => messages.length >= 2);
    expect(messages[0]).toMatchObject({ type: "hello", api: PLATFORM_API_VERSION });
    expect(messages[1]).toMatchObject({
      type: "event",
      topic: "system",
      payload: { status: "ok" },
    });
    core.ctx.events.publish("system", { status: "ok", version: "x", api: "y", uptime: 1 });
    await until(() => messages.length >= 3);
    socket.send(JSON.stringify({ type: "unsubscribe", topic: "system" }));
    socket.send(JSON.stringify({ type: "subscribe", topic: "nope" }));
    await until(() => messages.length >= 4);
    expect(messages[3]).toMatchObject({ type: "error", code: "invalid-message" });
  });

  it("verlangt bei publicRead=false eine Anmeldung", async () => {
    core = await startTestCore();
    await setupAdmin(core);
    core.ctx.auth.publicRead = false;
    expect((await connect()).status).toBe(401);
  });

  it("lehnt ein Cookie von fremder Origin ab", async () => {
    core = await startTestCore();
    const cookie = await setupAdmin(core);
    const { status } = await connect({
      cookie: `voltgate_session=${cookie}`,
      origin: "http://evil.example",
    });
    expect(status).toBe(403);
  });

  describe("Themen mit eigener Stufe (discovery nur für Admins)", () => {
    async function connectAs(cookie: string | null) {
      address ??= await core.app.listen({ host: "127.0.0.1", port: 0 });
      const headers: Record<string, string> = cookie
        ? { cookie: `voltgate_session=${cookie}`, origin: address }
        : {};
      const connection = await connect(headers);
      expect(connection.status).toBe(101);
      await until(() => connection.messages.length >= 1);
      return connection;
    }

    function subscribe(socket: WebSocket, topic: string) {
      socket.send(JSON.stringify({ type: "subscribe", topic }));
    }

    it("lehnt das Abo eines Users und ohne Anmeldung mit forbidden ab", async () => {
      core = await startTestCore();
      await setupAdmin(core);
      const jonas = userSession(core);
      for (const cookie of [jonas.cookie, null]) {
        const { socket, messages } = await connectAs(cookie);
        subscribe(socket, "discovery");
        await until(() => messages.length >= 2);
        expect(messages[1]).toMatchObject({ type: "error", code: "forbidden" });
        core.ctx.discovery.publish();
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(messages).toHaveLength(2);
        // Übrige Themen bleiben abonnierbar
        subscribe(socket, "system");
        await until(() => messages.length >= 3);
        expect(messages[2]).toMatchObject({ type: "event", topic: "system" });
      }
    });

    it("liefert Admins Snapshot und Ereignisse", async () => {
      core = await startTestCore();
      const admin = await setupAdmin(core);
      const { socket, messages } = await connectAs(admin);
      subscribe(socket, "discovery");
      await until(() => messages.length >= 2);
      expect(messages[1]).toMatchObject({ type: "event", topic: "discovery" });
      core.ctx.discovery.publish();
      await until(() => messages.length >= 3);
      expect(messages[2]).toMatchObject({ type: "event", topic: "discovery" });
    });
  });
});
