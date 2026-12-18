// Befehle der CLI: build, validate, pack, release und dev
import { errorMessage, HttpError } from "@voltgate/sdk/internal";
import { resolve } from "node:path";
import { parseArgs as parseNodeArgs } from "node:util";
import { buildAddon } from "./build.js";
import { runDev } from "./dev.js";
import { packAddon, type CatalogEntry } from "./pack.js";
import { describeReleases, releaseAddons, type ReleaseOptions } from "./release.js";
import { validateAddon } from "./validate.js";

const USAGE = [
  "Usage: voltgate-addon <command> [dir] [options]",
  "  build [dir] [--out <dir>]",
  "  validate [dir]",
  "  pack [dir] [--out <dir>] [--url <download-url>] [--license <file>]",
  "  release [addons-dir] --catalog <dir> --base-url <url> --homepage <url-with-{id}>",
  "          [--out <dir>] [--license <file>] [--tier official|community] [--only a,b] [--exclude a,b]",
  "  dev [dir] [--port <n>] [--no-simulator]",
].join("\n");

const COMMANDS = {
  build: ["out"],
  validate: [],
  pack: ["out", "url", "license"],
  release: ["out", "license", "catalog", "base-url", "homepage", "tier", "only", "exclude"],
  dev: ["port", "no-simulator"],
} as const;

/** Ordner ohne Angabe: das Addon im aktuellen Ordner, bei `release` der Ordner `addons/` */
const DEFAULT_DIR: Partial<Record<Command, string>> = { release: "addons" };

type Command = keyof typeof COMMANDS;

const OPTIONS = {
  out: { type: "string" },
  url: { type: "string" },
  license: { type: "string" },
  port: { type: "string" },
  "no-simulator": { type: "boolean" },
  catalog: { type: "string" },
  "base-url": { type: "string" },
  homepage: { type: "string" },
  tier: { type: "string" },
  only: { type: "string" },
  exclude: { type: "string" },
} as const;

type Values = ReturnType<typeof parseOptions>["values"];

export interface CliArgs {
  command: Command;
  dir: string;
  out?: string;
  url?: string;
  license?: string;
  port?: number;
  simulator: boolean;
  /** Nur bei `release` */
  release?: Omit<ReleaseOptions, "addonsDir">;
}

export function parseArgs(argv: string[]): CliArgs {
  const [command, ...rest] = argv;
  if (!command || !(command in COMMANDS)) throw new Error(USAGE);
  const { values, positionals } = parseOptions(rest);
  const allowed: readonly string[] = COMMANDS[command as Command];
  const unknown = Object.keys(values).find((key) => !allowed.includes(key));
  if (unknown) throw new Error(`Unknown option --${unknown} for ${command}.\n${USAGE}`);
  if (positionals.length > 1) throw new Error(`Only one directory allowed.\n${USAGE}`);
  const dir = resolve(positionals[0] ?? DEFAULT_DIR[command as Command] ?? ".");
  return {
    ...{ command: command as Command, dir },
    ...(values.out && { out: resolve(values.out) }),
    ...(values.license && { license: resolve(values.license) }),
    ...(values.url && { url: values.url }),
    ...(values.port !== undefined && { port: portOf(values.port) }),
    simulator: values["no-simulator"] !== true,
    ...(command === "release" && { release: releaseOptions(values) }),
  };
}

function releaseOptions(values: Values): Omit<ReleaseOptions, "addonsDir"> {
  const { catalog, "base-url": baseUrl, homepage, tier } = values;
  if (!catalog || !baseUrl || !homepage) {
    throw new Error(`release needs --catalog, --base-url and --homepage.\n${USAGE}`);
  }
  if (tier && tier !== "official" && tier !== "community") throw new Error(`Invalid tier ${tier}`);
  return {
    ...{ catalog: resolve(catalog), baseUrl, homepage },
    out: resolve(values.out ?? "dist/addons"),
    ...(values.license && { license: resolve(values.license) }),
    ...(tier && { tier: tier as CatalogEntry["tier"] }),
    ...(values.only && { only: listOf(values.only) }),
    ...(values.exclude && { exclude: listOf(values.exclude) }),
  };
}

function listOf(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function parseOptions(args: string[]) {
  try {
    return parseNodeArgs({ args, options: OPTIONS, allowPositionals: true, strict: true });
  } catch (err) {
    throw new Error(`${errorMessage(err)}\n${USAGE}`, { cause: err });
  }
}

function portOf(value: string): number {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`Invalid port ${value}`);
  return port;
}

/** Führt den Befehl aus; `print` gibt Zwischenstände aus (z. B. bei `dev`) */
export async function run(argv: string[], print: (line: string) => void): Promise<string> {
  const args = parseArgs(argv);
  if (args.command === "build") return `built ${await buildAddon(args)}`;
  if (args.command === "pack") return packed(await packAddon(args));
  if (args.release) {
    const results = await releaseAddons({ ...args.release, addonsDir: args.dir });
    return describeReleases(results, args.release.catalog);
  }
  if (args.command === "dev") return runDev(args, print);
  const manifest = await validateAddon(args.dir);
  return `valid ${manifest.id} ${manifest.version}`;
}

function packed(result: Awaited<ReturnType<typeof packAddon>>): string {
  return [
    ...result.warnings.map((warning) => `warning: ${warning}`),
    `packed ${result.zip}`,
    `sha256 ${result.sha256}`,
    "",
    `Catalog entry ${result.entryFile} (submit as addons/<id>.yaml in the catalog repository):`,
    "",
    result.yaml.trimEnd(),
  ].join("\n");
}

/** Fehler mit Code (z. B. `manifest-invalid`) und Meldung mit Pfad für die Konsole */
export function describe(err: unknown): string {
  return err instanceof HttpError ? `${err.code}: ${err.message}` : errorMessage(err);
}
