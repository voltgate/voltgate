// GET /api/v1/platform und POST /api/v1/platform/update mit signiertem release.json (Test-Schlüssel)
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { signMinisign } from "../../../../scripts/lib/minisign-sign.mjs";
import type { PlatformPaths } from "../../src/platform/update-request.js";
import { setupAdmin, startTestCore, type TestCore } from "../helpers.js";

const FIXTURES = resolve(import.meta.dirname, "../../../../packaging/test/fixtures");
const SECRET = readFileSync(join(FIXTURES, "test-release.key"), "utf8");
const PUBLIC = readFileSync(join(FIXTURES, "test-release.pub"), "utf8").split("\n")[1];
const RELEASE_URL = "http://releases.test/latest";

let core: TestCore;
afterEach(async () => core?.stop());

function release(version: string) {
  return {
    version,
    api: "1.0.0-beta.9",
    publishedAt: "2026-12-14T10:00:00Z",
    notes: "- Neu: Update aus der UI",
    assets: [
      { name: `voltgate_${version}_arm64.deb`, arch: "arm64", sha256: "a".repeat(64), size: 1 },
    ],
  };
}

/** fetch, das release.json und .minisig ausliefert; `tamper` ändert die Datei nach dem Signieren */
function fakeFetch(manifest: object, tamper = false): { fetch: typeof fetch; calls: string[] } {
  const calls: string[] = [];
  const body = JSON.stringify(manifest);
  const signature = signMinisign(Buffer.from(body), SECRET, "voltgate test");
  const served = tamper ? body.replace("Update", "Updatx") : body;
  const fetchFn = async (input: string | URL | Request) => {
    const url = urlOf(input);
    calls.push(url);
    if (url === `${RELEASE_URL}/release.json`) return new Response(served);
    if (url === `${RELEASE_URL}/release.json.minisig`) return new Response(signature);
    return new Response("nicht da", { status: 404 });
  };
  return { fetch: fetchFn, calls };
}

/** Updater, Path-Unit und Anforderungsverzeichnis wie nach der Paketinstallation */
function installedPaths(): PlatformPaths {
  const dir = mkdtempSync(join(tmpdir(), "voltgate-platform-"));
  mkdirSync(join(dir, "request"));
  writeFileSync(join(dir, "updater.mjs"), "");
  writeFileSync(join(dir, "voltgate-update.path"), "");
  return {
    updaterScript: join(dir, "updater.mjs"),
    unitFile: join(dir, "voltgate-update.path"),
    statusFile: join(dir, "status.json"),
    requestFile: join(dir, "request", "request.json"),
  };
}

async function start(fetchFn: typeof fetch, paths = installedPaths(), releaseKey = PUBLIC) {
  core = await startTestCore(
    { releaseUrl: RELEASE_URL, releaseKey },
    {},
    { platform: { fetch: fetchFn, platformPaths: paths } },
  );
  return { cookie: await setupAdmin(core), paths };
}

describe("GET /api/v1/platform", () => {
  it("meldet ein neueres, signiertes Release und dass das Paket installieren kann", async () => {
    const { cookie } = await start(fakeFetch(release("9.9.0")).fetch);
    const response = await core.app.inject({
      url: "/api/v1/platform",
      cookies: { voltgate_session: cookie },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      current: "0.0.0-test",
      latest: { version: "9.9.0", notes: "- Neu: Update aus der UI" },
      updateAvailable: true,
      canInstall: true,
      checkError: null,
      update: null,
    });
  });

  it("ist nur für Admins", async () => {
    await start(fakeFetch(release("9.9.0")).fetch);
    expect((await core.app.inject({ url: "/api/v1/platform" })).statusCode).toBe(401);
  });

  it("verwirft ein manipuliertes release.json", async () => {
    const { cookie } = await start(fakeFetch(release("9.9.0"), true).fetch);
    const body = (
      await core.app.inject({ url: "/api/v1/platform", cookies: { voltgate_session: cookie } })
    ).json();
    expect(body).toMatchObject({ latest: null, updateAvailable: false });
    expect(body.checkError).toMatchObject({ code: "release-invalid" });
    expect(body.checkError.message).toContain("signature does not match the file");
  });

  it("nennt am Prüffehler Code, Ursache und Details", async () => {
    const missing = () => Promise.resolve(new Response("", { status: 404 }));
    const { cookie } = await start(missing);
    const response = await core.app.inject({
      url: "/api/v1/platform",
      cookies: { voltgate_session: cookie },
    });
    expect(response.json().checkError).toEqual({
      code: "download-failed",
      message: expect.stringContaining("answered 404"),
      details: { status: 404 },
    });
  });

  it("nutzt den Cache und umgeht ihn mit refresh=1", async () => {
    const fake = fakeFetch(release("9.9.0"));
    const { cookie } = await start(fake.fetch);
    const get = (url: string) => core.app.inject({ url, cookies: { voltgate_session: cookie } });
    await get("/api/v1/platform");
    await get("/api/v1/platform");
    expect(fake.calls).toHaveLength(2);
    await get("/api/v1/platform?refresh=1");
    expect(fake.calls).toHaveLength(4);
  });

  it("zeigt den Status des Updaters inklusive Rollback", async () => {
    const { cookie, paths } = await start(fakeFetch(release("9.9.0")).fetch);
    const run = { id: "0123abcd", version: "9.9.0", at: "2026-12-14T10:05:00.000Z" };
    const updateOf = async (status: object) => {
      writeFileSync(paths.statusFile, JSON.stringify({ ...run, ...status }));
      const cookies = { voltgate_session: cookie };
      return (await core.app.inject({ url: "/api/v1/platform", cookies })).json().update;
    };
    const error = {
      code: "update-unhealthy",
      message: "9.9.0 did not report healthy",
      details: { installed: "9.8.0" },
    };
    const state = "rolled-back";
    expect(await updateOf({ state, ...error })).toEqual({ ...run, state, error });
    // Updater bis 0.26: nur eine deutsche Meldung ohne Code
    const message = "9.9.0 meldete sich nicht gesund";
    const legacy = { code: "update-failed", message };
    expect(await updateOf({ state, message })).toEqual({ ...run, state, error: legacy });
    expect(await updateOf({ state: "done" })).toEqual({ ...run, state: "done", error: null });
  });
});

describe("POST /api/v1/platform/update", () => {
  const post = (cookie: string, version: string) =>
    core.app.inject({
      method: "POST",
      url: "/api/v1/platform/update",
      headers: {
        cookie: `voltgate_session=${cookie}`,
        origin: "http://localhost:80",
        host: "localhost:80",
      },
      payload: { version },
    });

  it("legt request.json ab und blockiert eine zweite Anforderung", async () => {
    const { cookie, paths } = await start(fakeFetch(release("9.9.0")).fetch);
    const response = await post(cookie, "9.9.0");
    expect(response.statusCode).toBe(202);
    const { id } = response.json();
    expect(JSON.parse(readFileSync(paths.requestFile, "utf8"))).toEqual({ id, version: "9.9.0" });
    const again = await post(cookie, "9.9.0");
    expect(again.statusCode).toBe(409);
    expect(again.json().code).toBe("update-running");
  });

  it("lehnt eine andere Version als das Release ab und nennt die neueste", async () => {
    const { cookie } = await start(fakeFetch(release("9.9.0")).fetch);
    const response = await post(cookie, "9.9.1");
    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({
      code: "update-outdated",
      message: "Latest release is 9.9.0, requested 9.9.1",
      details: { latest: "9.9.0" },
    });
  });

  it("bemerkt ein seither erschienenes Release trotz Cache und bietet es danach an", async () => {
    let fake = fakeFetch(release("9.9.0"));
    const { cookie, paths } = await start((...args) => fake.fetch(...args));
    const latest = async () => {
      const cookies = { voltgate_session: cookie };
      return (await core.app.inject({ url: "/api/v1/platform", cookies })).json().latest.version;
    };
    expect(await latest()).toBe("9.9.0");
    fake = fakeFetch(release("9.10.0"));
    expect(await latest()).toBe("9.9.0");
    const response = await post(cookie, "9.9.0");
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      ...{ code: "update-outdated", details: { latest: "9.10.0" } },
    });
    expect(existsSync(paths.requestFile)).toBe(false);
    expect(await latest()).toBe("9.10.0");
    expect((await post(cookie, "9.10.0")).statusCode).toBe(202);
  });

  it("lehnt ab, wenn es kein neueres Release gibt", async () => {
    const { cookie, paths } = await start(fakeFetch(release("0.0.0-alpha")).fetch);
    const response = await post(cookie, "0.0.0-alpha");
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code: "update-unavailable" });
    expect(existsSync(paths.requestFile)).toBe(false);
  });

  it("meldet den Fehler einer gescheiterten Release-Prüfung statt „kein neueres Release“", async () => {
    const { cookie, paths } = await start(async () => new Response("weg", { status: 404 }));
    const response = await post(cookie, "9.9.0");
    expect(response.statusCode).toBe(502);
    expect(response.json()).toMatchObject({ code: "download-failed", details: { status: 404 } });
    expect(existsSync(paths.requestFile)).toBe(false);
  });

  it("lehnt ab, wenn kein Updater installiert ist", async () => {
    const paths = { ...installedPaths(), updaterScript: null };
    const { cookie } = await start(fakeFetch(release("9.9.0")).fetch, paths);
    const response = await post(cookie, "9.9.0");
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({ code: "update-not-supported" });
  });

  it("lehnt ein Release ab, das von einem anderen Schlüssel signiert ist", async () => {
    const other = readFileSync(join(FIXTURES, "other.pub"), "utf8");
    const { cookie } = await start(fakeFetch(release("9.9.0")).fetch, installedPaths(), other);
    const body = (
      await core.app.inject({ url: "/api/v1/platform", cookies: { voltgate_session: cookie } })
    ).json();
    expect(body.checkError.message).toContain("signature is from key");
    const response = await post(cookie, "9.9.0");
    expect(response.statusCode).toBe(502);
    expect(response.json()).toMatchObject({ code: "release-invalid" });
  });
});

function urlOf(input: string | URL | Request): string {
  if (typeof input === "string") return input;
  return input instanceof URL ? input.href : input.url;
}
