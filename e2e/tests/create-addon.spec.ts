// Öffentliches SDK von außen: Tarballs wie auf npm, pro Vorlage ein Projekt in einem temporären Ordner
// mit npm install, test, lint, package und dev (CLI mit Hot-Reload bzw. startVoltgateWithAddon).
import { expect, test, type Page } from "@playwright/test";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { packPackages, type PackedPackage } from "../../scripts/pack-packages.mjs";

const TEMPLATES = ["device", "strategy", "view", "locale"] as const;
type Template = (typeof TEMPLATES)[number];

const DEV_PASSWORD = "voltgate-dev";
let packed: { dir: string; packages: PackedPackage[] } | undefined;

// npm install braucht Zeit; die Browser-Prüfung genügt auf dem Desktop
test.describe.configure({ timeout: 360_000 });
test.skip(({ isMobile }) => isMobile, "nur desktop");

/** Einmal pro Worker: Tarballs in einen eigenen Ordner (Stage-Ordner liegen darunter) */
async function tarballs() {
  if (!packed) {
    const dir = mkdtempSync(join(tmpdir(), "voltgate-npm-"));
    packed = { dir, packages: await packPackages({ out: dir }) };
  }
  return packed;
}

function packageFiles(name: string, packages: PackedPackage[]): string[] {
  const found = packages.find((pkg) => pkg.name === name);
  if (!found) throw new Error(`${name} fehlt unter ${packages.map((pkg) => pkg.name).join(", ")}`);
  return found.files;
}

/** Ein Befehl, der erfolgreich enden muss; die Ausgabe hängt an der Fehlermeldung */
function run(cwd: string, command: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env: { ...process.env, CI: "1" } });
    let output = "";
    child.stdout.on("data", (chunk: Buffer) => (output += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (output += chunk.toString()));
    child.on("error", reject);
    child.on("exit", (code) =>
      code === 0
        ? resolve(output)
        : reject(new Error(`${command} ${args.join(" ")} → ${code}\n${output}`)),
    );
  });
}

async function createProject(template: Template): Promise<{ dir: string; id: string }> {
  const { dir: packages, packages: list } = await tarballs();
  const createTgz = list.find((pkg) => pkg.name === "@voltgate/create-addon")!.file;
  const parent = mkdtempSync(join(tmpdir(), "voltgate-addon-"));
  const id = `e2e-${template}`;
  const args = ["--yes", "--package", createTgz, "create-addon", id, "--template", template];
  if (template === "locale") args.push("--lang", "fr");
  await run(parent, "npx", [...args, "--packages", packages]);
  return { dir: join(parent, id), id };
}

/**
 * npm install zuerst aus dem Cache; findet npm dort eine Version nicht (ETARGET, veraltete Metadaten
 * im Cache), einmal mit frischen Metadaten aus der Registry
 */
async function install(dir: string) {
  const args = ["install", "--no-audit", "--no-fund"];
  try {
    await run(dir, "npm", [...args, "--prefer-offline"]);
  } catch (error) {
    if (!(error instanceof Error) || !error.message.includes("ETARGET")) throw error;
    await run(dir, "npm", [...args, "--prefer-online"]);
  }
}

/** Erzeugt, installiert, testet, prüft und packt ein Projekt */
async function preparedProject(template: Template) {
  const project = await createProject(template);
  await install(project.dir);
  await run(project.dir, "npm", ["test"]);
  await run(project.dir, "npm", ["run", "lint"]);
  await run(project.dir, "npm", ["run", "package"]);
  expect(existsSync(join(project.dir, "release", `${project.id}-0.1.0.zip`))).toBe(true);
  const entry = readFileSync(join(project.dir, "release", `${project.id}.yaml`), "utf8");
  expect(entry).toContain(`id: ${project.id}`);
  expect(entry).toMatch(/sha256: [0-9a-f]{64}/);
  return project;
}

/** `voltgate-addon dev` als Prozess; liefert die URL aus der ersten Zeile */
function startDevCli(dir: string): Promise<{ child: ChildProcess; url: string; lines: string[] }> {
  const bin = join(dir, "node_modules/.bin/voltgate-addon");
  const child = spawn(bin, ["dev", "--port", "0"], { cwd: dir });
  const lines: string[] = [];
  return new Promise((resolve, reject) => {
    child.stdout.on("data", (chunk: Buffer) => {
      lines.push(...chunk.toString().split("\n").filter(Boolean));
      const match = lines.join("\n").match(/voltgate dev: (http:\/\/\S+)/);
      if (match && lines.some((line) => line.includes("installed, watching"))) {
        resolve({ child, url: match[1], lines });
      }
    });
    child.stderr.on("data", (chunk: Buffer) => lines.push(chunk.toString()));
    child.on("exit", (code) =>
      reject(new Error(`voltgate-addon dev → ${code}\n${lines.join("\n")}`)),
    );
  });
}

async function stopDevCli(child: ChildProcess) {
  const exited = new Promise((resolve) => child.once("exit", resolve));
  child.kill("SIGINT");
  await exited;
}

async function login(page: Page, url: string, hash = "#/") {
  const response = await page.request.post(`${url}/api/v1/auth/login`, {
    data: { login: "admin", password: DEV_PASSWORD },
    headers: { origin: url },
  });
  expect(response.ok()).toBe(true);
  await page.goto(`${url}/${hash}`);
}

async function addonInfo(page: Page, url: string, id: string) {
  const response = await page.request.get(`${url}/api/v1/addons/${id}`);
  return (await response.json()) as {
    version: string;
    enabled: boolean;
    status: { state: string };
  };
}

test("npm-Pakete enthalten nur dist, README, LICENSE und bei der CLI die Laufzeit", async () => {
  const { packages } = await tarballs();
  for (const pkg of packages) {
    for (const file of pkg.files) {
      expect(file, `${pkg.name}: ${file}`).toMatch(
        /^(dist|runtime|templates)\/|^[A-Z_]+\.md$|^LICENSE$|^package\.json$/,
      );
      // Tests und Quellen nur in den Vorlagen von create-addon
      if (!file.startsWith("templates/")) expect(file).not.toMatch(/(^|\/)(test|src)\//);
    }
  }
  const sdk = packageFiles("@voltgate/sdk", packages);
  expect(sdk).toContain("dist/testing/index.js");
  expect(sdk.some((file) => file.startsWith("src/"))).toBe(false);
  const cli = packageFiles("@voltgate/cli", packages);
  expect(cli).toEqual(expect.arrayContaining(["dist/voltgate-addon.mjs", "runtime/main.mjs"]));
  expect(cli).toContain("runtime/addons/simulator/voltgate-addon.json");
  const ui = packageFiles("@voltgate/ui", packages);
  expect(ui).toEqual(
    expect.arrayContaining(["dist/index.js", "dist/index.d.ts", "dist/tokens.css"]),
  );
  const create = packageFiles("@voltgate/create-addon", packages);
  for (const template of TEMPLATES)
    expect(create).toContain(`templates/${template}/voltgate-addon.json`);
});

for (const template of ["device", "strategy", "locale"] as const) {
  test(`Vorlage ${template}: test, lint, package und voltgate-addon dev mit Hot-Reload`, async ({
    page,
  }) => {
    const project = await preparedProject(template);
    const dev = await startDevCli(project.dir);
    try {
      await login(page, dev.url, "#/addons");
      await expect(page.locator(`tr[data-addon=${project.id}]`)).toBeVisible();
      await expect
        .poll(async () => (await addonInfo(page, dev.url, project.id)).enabled)
        .toBe(true);
      if (template !== "locale") {
        await expect
          .poll(async () => (await addonInfo(page, dev.url, project.id)).status.state)
          .toBe("running");
      }
      // Hot-Reload: eine Änderung an den Texten installiert die nächste Dev-Version
      const file = join(project.dir, "i18n/en.json");
      const texts = JSON.parse(readFileSync(file, "utf8")) as Record<string, string>;
      writeFileSync(file, JSON.stringify({ ...texts, [`${project.id}.e2e`]: "Hot reload" }));
      await expect
        .poll(() => dev.lines.join("\n"), { timeout: 30_000 })
        .toContain(`reloaded ${project.id} 0.1.0-dev.2`);
      expect((await addonInfo(page, dev.url, project.id)).version).toBe("0.1.0-dev.2");
    } finally {
      await stopDevCli(dev.child);
    }
  });
}

test("Vorlage view: test, lint, package und startVoltgateWithAddon zeigt die Karte", async ({
  page,
}) => {
  const project = await preparedProject("view");
  const helper = join(project.dir, "node_modules/@voltgate/sdk/dist/testing/playwright.js");
  const { startVoltgateWithAddon } = (await import(
    pathToFileURL(helper).href
  )) as typeof import("@voltgate/sdk/testing/playwright");
  const voltgate = await startVoltgateWithAddon({ addonDir: project.dir });
  try {
    expect(voltgate.version).toBe("0.1.0-dev.1");
    await voltgate.login(page, "#/");
    await expect(page.locator(`${project.id}-card`)).toBeVisible();
    await expect(page.getByTestId(`${project.id}-pv`)).toHaveText(/W$/);
  } finally {
    await voltgate.stop();
  }
});
