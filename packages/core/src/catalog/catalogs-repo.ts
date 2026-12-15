// Kataloge: der offizielle fest eingetragen (URL und Key aus Projekt bzw. config.json), fremde
// (`third-party`) in der Tabelle `catalogs` mit eigenem minisign-Public-Key
import type { Clock } from "@voltgate/sdk";
import { MinisignError, parseMinisignPublicKey } from "@voltgate/sdk/internal";
import type { CatalogTier } from "@voltgate/sdk/schema";
import { AddonError } from "../addons/errors.js";
import { OFFICIAL_CATALOG_ID } from "../addons/store.js";
import type { Database } from "../db/database.js";

export { OFFICIAL_CATALOG_ID };

export interface CatalogRecord {
  id: string;
  url: string;
  /** `null`, solange für den offiziellen Katalog kein Key hinterlegt ist */
  publicKey: string | null;
  tier: CatalogTier;
}

interface Row {
  id: string;
  url: string;
  public_key: string;
  tier: CatalogTier;
}

export interface OfficialCatalog {
  url: string;
  publicKey: string | null;
}

export class CatalogsRepo {
  constructor(
    private readonly db: Database,
    private readonly official: OfficialCatalog,
    private readonly clock: Clock,
  ) {}

  /** Offizieller Katalog zuerst, dann die fremden in der Reihenfolge des Hinzufügens */
  list(): CatalogRecord[] {
    const rows = this.db
      .prepare("SELECT * FROM catalogs WHERE enabled = 1 ORDER BY added_at, id")
      .all() as unknown as Row[];
    const official = { id: OFFICIAL_CATALOG_ID, tier: "official" as const, ...this.official };
    return [official, ...rows.map(toRecord)];
  }

  get(id: string): CatalogRecord {
    const found = this.list().find((catalog) => catalog.id === id);
    if (!found) throw new AddonError("catalog-not-found", `Catalog ${id} does not exist`, { id });
    return found;
  }

  /** Prüft URL und Key; die Id entsteht aus dem Host (`example-org`, bei Gleichheit mit Zähler) */
  add(url: string, publicKey: string): CatalogRecord {
    assertKey(publicKey);
    if (this.list().some((catalog) => catalog.url === url)) {
      throw new AddonError("catalog-exists", `Catalog ${url} is already added`, { url });
    }
    const id = this.freeId(slugOf(url));
    this.db
      .prepare("INSERT INTO catalogs (id, url, public_key, added_at) VALUES (?, ?, ?, ?)")
      .run(id, url, publicKey.trim(), this.clock.now());
    return this.get(id);
  }

  remove(id: string): void {
    if (id === OFFICIAL_CATALOG_ID) {
      throw new AddonError("catalog-official", "The official catalog cannot be removed", { id });
    }
    this.get(id);
    this.db.prepare("DELETE FROM catalogs WHERE id = ?").run(id);
  }

  private freeId(base: string): string {
    const taken = new Set(this.list().map((catalog) => catalog.id));
    let id = base;
    for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
    return id;
  }
}

function toRecord(row: Row): CatalogRecord {
  return { id: row.id, url: row.url, publicKey: row.public_key, tier: row.tier };
}

function assertKey(publicKey: string): void {
  try {
    parseMinisignPublicKey(publicKey);
  } catch (err) {
    if (!(err instanceof MinisignError)) throw err;
    throw new AddonError("catalog-key-invalid", `Public key rejected: ${err.message}`);
  }
}

/** `https://addons.example.org/index.json` → `addons-example-org` (höchstens 32 Zeichen) */
function slugOf(url: string): string {
  const host = new URL(url).hostname.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const slug = host.replace(/^-+|-+$/g, "").slice(0, 32) || "catalog";
  return slug === OFFICIAL_CATALOG_ID ? `${slug}-third-party` : slug;
}
