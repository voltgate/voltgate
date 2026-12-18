// Katalog im Speicher für Tests: Dateien aus e2e/helpers/fake-catalog.mjs, ausgeliefert über fetch
import type { CatalogIndex } from "@voltgate/sdk/schema";
import {
  catalogFiles,
  tamperIndex,
  TEST_CATALOG_KEY,
  type CatalogRelease,
  type FixtureRelease,
} from "../../../../e2e/helpers/fake-catalog.mjs";

export {
  addonZip,
  builtAddonZip,
  manifestOf,
  TEST_CATALOG_KEY as CATALOG_KEY,
  TEST_CATALOG_PUB as CATALOG_PUB,
  THIRD_PARTY_KEY as OTHER_KEY,
  THIRD_PARTY_PUB as OTHER_PUB,
  type CatalogRelease,
  type FixtureRelease,
} from "../../../../e2e/helpers/fake-catalog.mjs";

/** Katalog unter `base` (z. B. `http://catalog.test`); Dateien lassen sich nachträglich ändern */
export class FakeCatalog {
  files = new Map<string, Uint8Array>();

  constructor(
    readonly base: string,
    private readonly key = TEST_CATALOG_KEY,
  ) {}

  get url(): string {
    return `${this.base}/index.json`;
  }

  /** Legt ZIPs ab, baut den Index und signiert ihn; liefert den Index */
  publish(releases: CatalogRelease[]): CatalogIndex {
    this.files = catalogFiles(this.base, releases, this.key);
    return JSON.parse(new TextDecoder().decode(this.files.get(this.url))) as CatalogIndex;
  }

  tamper(): void {
    tamperIndex(this.files, this.base);
  }

  zipUrl(r: FixtureRelease): string {
    return `${this.base}/${r.id}-${r.version}.zip`;
  }
}

/** fetch über mehrere Kataloge; unbekannte URLs → 404 */
export function catalogFetch(...catalogs: FakeCatalog[]): typeof fetch {
  return async (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : String(input);
    for (const catalog of catalogs) {
      const data = catalog.files.get(url);
      if (data) return new Response(new Uint8Array(data));
    }
    return new Response("not found", { status: 404 });
  };
}
