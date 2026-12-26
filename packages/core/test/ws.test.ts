import { connect as connectTcp } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { PLATFORM_API_VERSION } from "@voltgate/sdk/internal";
import { setupAdmin, startTestCore, userSession, type TestCore } from "./helpers.js";

let core: TestCore;
/** Der Test hat den Core schon gestoppt; ein zweites `stop` scheitert an `closeDatabases` */
let stopped = false;
let address: string | undefined;
const sockets: WebSocket[] = [];
afterEach(async () => {
  sockets.forEach((s) => s.terminate());
  if (!stopped) await core?.stop();
  stopped = false;
  address = undefined;
});

async function stopCore(): Promise<number> {
  const started = performance.now();
  stopped = true;
  await core.stop();
  return performance.now() - started;
}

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

  describe("Ende der Anmeldung", () => {
    /** Offener Socket mit seinem Close-Code */
    async function open(headers: Record<string, string> = {}) {
      const { socket, status } = await connect(headers);
      expect(status).toBe(101);
      const closed: { code?: number; reason?: string } = {};
      socket.on("close", (code, reason) =>
        Object.assign(closed, { code, reason: reason.toString() }),
      );
      return closed;
    }

    const token = (name: string) => core.ctx.auth.tokens.create(null, name, "read");
    const bearer = (value: string) => ({ authorization: `Bearer ${value}` });

    /** Je ein Socket mit Sitzung, zwei Tokens und ohne Anmeldung */
    async function openAll() {
      core = await startTestCore();
      const cookie = await setupAdmin(core);
      address ??= await core.app.listen({ host: "127.0.0.1", port: 0 });
      const [first, second] = [token("a"), token("b")];
      return {
        first,
        session: await open({ cookie: `voltgate_session=${cookie}`, origin: address }),
        tokenA: await open(bearer(first.token)),
        tokenB: await open(bearer(second.token)),
        anonymous: await open(),
      };
    }

    const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

    it("Token widerrufen: nur dessen Sockets schließen mit 4401", async () => {
      const { first, ...all } = await openAll();
      core.ctx.auth.revokeToken(first.info.id, "admin");
      await until(() => all.tokenA.code !== undefined);
      expect(all.tokenA).toEqual({ code: 4401, reason: "token revoked" });
      await settle();
      expect([all.session.code, all.tokenB.code, all.anonymous.code]).toEqual([
        ...[undefined, undefined, undefined],
      ]);
      expect(core.logs.join("\n")).toMatch(/"sockets closed" cause="token revoked" count=1/);
    });

    it("publicRead aus: nur Sockets ohne Anmeldung schließen; einschalten schließt nichts", async () => {
      const all = await openAll();
      core.ctx.auth.publicRead = true;
      await settle();
      expect(all.anonymous.code).toBeUndefined();
      core.ctx.auth.publicRead = false;
      await until(() => all.anonymous.code !== undefined);
      expect(all.anonymous).toEqual({ code: 4401, reason: "public read off" });
      await settle();
      expect([all.session.code, all.tokenA.code, all.tokenB.code]).toEqual([
        ...[undefined, undefined, undefined],
      ]);
    });

    it("Backup-Import schließt Sitzungen und Tokens, ohne Anmeldung nur bei publicRead aus", async () => {
      const all = await openAll();
      const open = core.ctx.backup.exportConfig();
      core.ctx.backup.importConfig(open, false);
      await until(() => all.tokenB.code !== undefined && all.session.code !== undefined);
      expect([all.session.code, all.tokenA.code, all.tokenB.code]).toEqual([4401, 4401, 4401]);
      await settle();
      expect(all.anonymous.code).toBeUndefined();
      const settings = { ...open.settings, "security.publicRead": false };
      core.ctx.backup.importConfig({ ...open, settings }, false);
      await until(() => all.anonymous.code !== undefined);
      expect(all.anonymous.code).toBe(4401);
    });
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

  describe("Herunterfahren", () => {
    it("schließt mit 1001 und dem Grund shutdown", async () => {
      core = await startTestCore();
      await setupAdmin(core);
      const { socket, status } = await connect();
      expect(status).toBe(101);
      const closed = new Promise<[number, string]>((resolve) =>
        socket.on("close", (code, reason) => resolve([code, reason.toString("utf8")])),
      );
      await stopCore();
      expect(await closed).toEqual([1001, "shutdown"]);
    });

    it("ein stummer Client hält das Herunterfahren höchstens 1 s auf", async () => {
      core = await startTestCore();
      await setupAdmin(core);
      const raw = await silentClient();
      try {
        await until(() => raw.text().includes('"type":"hello"'));
        expect(raw.text()).toMatch(/^HTTP\/1\.1 101 /);
        expect(await stopCore()).toBeLessThan(2000);
        expect(raw.bytes().includes(CLOSE_FRAME)).toBe(true);
      } finally {
        raw.destroy();
      }
    });
  });
});

/** Close-Frame des Servers: FIN + close, Länge 10, Code 1001, Grund `shutdown` */
const CLOSE_FRAME = Buffer.concat([Buffer.from([0x88, 0x0a, 0x03, 0xe9]), Buffer.from("shutdown")]);

/** Roher TCP-Client: Upgrade ohne Cookie, beantwortet danach nichts, auch keinen Close-Frame */
async function silentClient() {
  address ??= await core.app.listen({ host: "127.0.0.1", port: 0 });
  const { hostname, port } = new URL(address);
  const socket = connectTcp({ host: hostname, port: Number(port) });
  const chunks: Buffer[] = [];
  const errors: Error[] = [];
  socket.on("data", (chunk: Buffer) => chunks.push(chunk));
  // Das Trennen durch den Server kann mit ECONNRESET enden; gesammelt, nicht geworfen
  socket.on("error", (err) => errors.push(err));
  const request = [
    "GET /api/v1/ws HTTP/1.1",
    `Host: ${hostname}:${port}`,
    "Upgrade: websocket",
    "Connection: Upgrade",
    "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==",
    "Sec-WebSocket-Version: 13",
  ];
  socket.write(`${request.join("\r\n")}\r\n\r\n`);
  const bytes = () => Buffer.concat(chunks);
  return { bytes, errors, text: () => bytes().toString("latin1"), destroy: () => socket.destroy() };
}
