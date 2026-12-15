-- Fremde Kataloge (`third-party`); der offizielle Katalog ist fest eingetragen (CATALOG_URL bzw.
-- `catalogUrl` in config.json) und steht nicht in dieser Tabelle.
CREATE TABLE catalogs (
  id TEXT PRIMARY KEY,
  url TEXT NOT NULL UNIQUE,
  public_key TEXT NOT NULL,
  tier TEXT NOT NULL DEFAULT 'third-party' CHECK (tier IN ('official', 'third-party')),
  enabled INTEGER NOT NULL DEFAULT 1,
  added_at INTEGER NOT NULL
) WITHOUT ROWID;

-- Herkunft eines Addons aus einem Katalog; Addons aus fremden Katalogen gelten als `third-party`
-- (die Stufe in `addons.tier` bleibt dann `community`, weil SQLite den CHECK nicht ändern kann)
ALTER TABLE addons ADD COLUMN catalog TEXT;
