// Argumente der Kommandozeile: `voltgate [serve|reset-password [anmeldename]] [--config pfad] …`
import { type CliOptions, ConfigError, type ConfigFile, DEFAULT_CONFIG_PATH } from "../config.js";

type Setter = (overrides: ConfigFile, value: string) => void;

const FLAGS: Record<string, Setter> = {
  "--port": (o, v) => (o.port = numberValue("--port", v)),
  "--host": (o, v) => (o.host = v),
  "--data-dir": (o, v) => (o.dataDir = v),
  "--shell-dir": (o, v) => (o.shellDir = v),
  "--bundled-addons-dir": (o, v) => (o.bundledAddonsDir = v),
  "--time-scale": (o, v) => (o.timeScale = numberValue("--time-scale", v)),
  "--start-time": (o, v) => (o.startTime = v),
  "--log-level": (o, v) => (o.logLevel = v as ConfigFile["logLevel"]),
  "--mdns-file": (o, v) => (o.mdnsFile = v),
};

export function parseArgs(argv: string[], env: NodeJS.ProcessEnv = process.env): CliOptions {
  const rest = [...argv];
  const command = rest[0] === "reset-password" || rest[0] === "serve" ? rest.shift() : "serve";
  const options: CliOptions = {
    command: command as CliOptions["command"],
    configPath: env.VOLTGATE_CONFIG ?? DEFAULT_CONFIG_PATH,
    explicitConfig: env.VOLTGATE_CONFIG !== undefined,
    overrides: {},
  };
  if (command === "reset-password" && rest[0] !== undefined && !rest[0].startsWith("--")) {
    options.login = rest.shift();
  }
  while (rest.length > 0) applyFlag(options, rest.shift() as string, rest.shift());
  return options;
}

function applyFlag(options: CliOptions, flag: string, value: string | undefined): void {
  if (value === undefined || value.startsWith("--")) {
    throw new ConfigError(`${flag} erwartet einen Wert`);
  }
  if (flag === "--config") {
    options.configPath = value;
    options.explicitConfig = true;
    return;
  }
  const setter = FLAGS[flag];
  if (!setter) throw new ConfigError(`Unbekanntes Argument: ${flag}`);
  setter(options.overrides, value);
}

function numberValue(flag: string, value: string): number {
  const number = Number(value);
  if (!Number.isFinite(number)) throw new ConfigError(`${flag} erwartet eine Zahl: ${value}`);
  return number;
}
