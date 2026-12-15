// Argumente des Generators und Ausgabe der nächsten Schritte
import { readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { createAddon, TEMPLATES, type CreateOptions, type Template } from "./create.js";

const USAGE = [
  "Usage: npm create @voltgate/addon <name> -- [--template device|strategy|view|locale] [--dir <dir>]",
  "       [--lang <code>] [--packages <dir with voltgate-sdk-*.tgz and voltgate-cli-*.tgz>]",
].join("\n");

const OPTIONS = {
  template: { type: "string", default: "device" },
  dir: { type: "string" },
  lang: { type: "string" },
  packages: { type: "string" },
} as const;

export function parseCli(argv: string[]): CreateOptions {
  const { values, positionals } = parseArgs({
    args: argv,
    options: OPTIONS,
    allowPositionals: true,
  });
  const [name] = positionals;
  if (!name || positionals.length > 1) throw new Error(USAGE);
  const template = values.template as Template;
  if (!TEMPLATES.includes(template)) throw new Error(`Unknown template "${template}".\n${USAGE}`);
  const local = values.packages ? localSpecs(resolve(values.packages)) : {};
  return {
    name,
    template,
    ...local,
    ...(values.dir && { dir: values.dir }),
    ...(values.lang && { lang: values.lang }),
  };
}

/** Lokale Tarballs (z. B. aus `node scripts/pack-packages.mjs`) statt der Registry */
function localSpecs(dir: string): Pick<CreateOptions, "sdkSpec" | "cliSpec"> {
  const files = readdirSync(dir);
  const find = (prefix: string) => {
    const file = files.find((name) => name.startsWith(prefix) && name.endsWith(".tgz"));
    if (!file) throw new Error(`${prefix}*.tgz not found in ${dir}`);
    return `file:${join(dir, file)}`;
  };
  return { sdkSpec: find("voltgate-sdk-"), cliSpec: find("voltgate-cli-") };
}

export async function run(argv: string[]): Promise<string> {
  const options = parseCli(argv);
  const target = await createAddon(options);
  const where = relative(process.cwd(), target) || ".";
  return [
    `Created ${options.template} addon "${options.name}" in ${where}`,
    "",
    "Next steps:",
    `  cd ${where}`,
    "  npm install",
    "  npm test",
    "  npm run dev      # voltgate with simulator and your addon, reloads on changes",
    "  npm run package  # ZIP and catalog entry",
  ].join("\n");
}
