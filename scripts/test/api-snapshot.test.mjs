import { cpSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { bumpBeta, checkSnapshots, ROOT, updateSnapshots } from "../api-snapshot.mjs";

const extraRoutes = [{ method: "GET", url: "/api/v1/test-route" }];

function tempCopy() {
  const dir = mkdtempSync(join(tmpdir(), "voltgate-api-test-"));
  cpSync(join(ROOT, "api"), join(dir, "api"), { recursive: true });
  cpSync(join(ROOT, "packages/sdk/src/internal/project.ts"), join(dir, "project.ts"));
  return { apiDir: join(dir, "api"), projectFile: join(dir, "project.ts") };
}

describe("api:check / api:update", () => {
  it("schlägt bei einer veränderten Route fehl und besteht nach api:update", async () => {
    const { apiDir, projectFile } = tempCopy();
    expect((await checkSnapshots({ apiDir })).ok).toBe(true);
    const failed = await checkSnapshots({ apiDir, extraRoutes });
    expect(failed.ok).toBe(false);
    expect(failed.changed).toEqual(["openapi.json"]);
    expect(failed.diff).toContain("/api/v1/test-route");
    const updated = await updateSnapshots({ apiDir, projectFile, extraRoutes });
    expect(updated.version).toMatch(/^1\.0\.0-beta\.\d+$/);
    expect(readFileSync(projectFile, "utf8")).toContain(
      `PLATFORM_API_VERSION = "${updated.version}"`,
    );
    expect((await checkSnapshots({ apiDir, extraRoutes })).ok).toBe(true);
  }, 60_000);

  it("erhöht beta.N und lässt finale Versionen unverändert", async () => {
    const { projectFile } = tempCopy();
    const before = /beta\.(\d+)/.exec(readFileSync(projectFile, "utf8"))[1];
    expect(await bumpBeta(projectFile)).toBe(`1.0.0-beta.${Number(before) + 1}`);
  });
});
