// Texte der Addons ins i18n-Register: eigene Texte aller installierten Addons, Sprachpakete nur aktiv
import { errorMessage, OWN_MESSAGES, PACK_MESSAGES } from "@voltgate/sdk/internal";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { I18nRegistry, LocalePack } from "../i18n/registry.js";
import type { CoreLogger } from "../logger.js";
import type { InstalledAddon } from "./store.js";

interface AddonMessages {
  own: Record<string, unknown>;
  packs: LocalePack[];
}

/**
 * Eigene Texte braucht die Addon-Liste auch für inaktive Addons (Name, Beschreibung, Settings);
 * Sprachpakete wirken erst, wenn das Addon aktiv ist.
 */
export class AddonI18n {
  constructor(
    private readonly registry: I18nRegistry,
    private readonly logger: CoreLogger,
  ) {}

  async load(addon: InstalledAddon): Promise<void> {
    const { id } = addon.manifest;
    try {
      const messages = await readMessages(addon);
      this.registry.add(id, messages.own);
      if (addon.enabled) this.registry.setPacks(id, messages.packs);
      else this.registry.removePacks(id);
    } catch (err) {
      this.logger.warn("addon texts not loaded", { addon: id, error: errorMessage(err) });
    }
  }

  unload(id: string): void {
    this.registry.remove(id);
    this.registry.removePacks(id);
  }
}

async function readMessages(addon: InstalledAddon): Promise<AddonMessages> {
  const result: AddonMessages = { own: {}, packs: [] };
  const locales = new Set(addon.manifest.locales ?? []);
  for (const file of await i18nFiles(addon.dir)) {
    const own = OWN_MESSAGES.exec(file);
    const pack = PACK_MESSAGES.exec(file);
    if (own?.[1]) result.own[own[1]] = await readJson(addon.dir, file);
    else if (pack?.[1] && pack[2] && locales.has(pack[1])) {
      result.packs.push({
        lang: pack[1],
        namespace: pack[2],
        messages: await readJson(addon.dir, file),
      });
    }
  }
  return result;
}

async function i18nFiles(dir: string): Promise<string[]> {
  try {
    const entries = await readdir(join(dir, "i18n"), { recursive: true });
    return entries.map((entry) => `i18n/${entry.split("\\").join("/")}`);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
}

async function readJson(dir: string, file: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(join(dir, file), "utf8")) as unknown;
  } catch (err) {
    throw new Error(`${file}: ${errorMessage(err)}`, { cause: err });
  }
}
