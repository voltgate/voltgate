import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { HttpError } from "../../src/internal/errors.js";
import { fetchBytes } from "../../src/internal/node/release.js";

let close: (() => void) | undefined;

afterEach(() => close?.());

/** Server, der die Header der Anfrage merkt und mit `status` und `body` antwortet */
async function serve(status: number, body = "ok", delayMs = 0) {
  const seen: IncomingHttpHeaders[] = [];
  const server = createServer((req, res) => {
    seen.push(req.headers);
    setTimeout(() => res.writeHead(status).end(body), delayMs);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  close = () => {
    server.closeAllConnections();
    server.close();
  };
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/x?q=geheim`, seen };
}

async function failure(promise: Promise<unknown>): Promise<HttpError> {
  const err = await promise.catch((e: unknown) => e);
  if (!(err instanceof HttpError)) throw new Error("kein HttpError");
  return err;
}

describe("fetchBytes", () => {
  it("sendet zusätzliche Header", async () => {
    const { url, seen } = await serve(200, "hallo");
    const headers = { "user-agent": "voltgate/test", "accept-language": "de" };
    expect(new TextDecoder().decode(await fetchBytes(url, { headers }))).toBe("hallo");
    expect(seen[0]).toMatchObject(headers);
  });

  it("nennt Status bzw. Grund in details", async () => {
    const down = await serve(503);
    expect((await failure(fetchBytes(down.url))).details).toEqual({ status: 503 });
    const slow = await serve(200, "ok", 300);
    expect((await failure(fetchBytes(slow.url, { timeoutMs: 20 }))).details).toEqual({
      reason: "timeout",
    });
    const big = await serve(200, "x".repeat(100));
    expect((await failure(fetchBytes(big.url, { maxBytes: 10 }))).details).toEqual({
      reason: "too-large",
    });
    const gone = await failure(fetchBytes("http://127.0.0.1:1/"));
    expect(gone.details).toEqual({ reason: "network" });
  });
});
