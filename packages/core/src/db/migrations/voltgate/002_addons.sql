-- Installierte Addons: Dateien unter <dataDir>/addons/<id>/, Zustand und Settings hier
-- source: bundled | upload | folder | catalog; tier: official | community | local
CREATE TABLE addons (
  id TEXT PRIMARY KEY,
  version TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0,
  installed_at INTEGER NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('bundled', 'upload', 'folder', 'catalog')),
  tier TEXT NOT NULL CHECK (tier IN ('official', 'community', 'local')),
  channel TEXT,
  -- Nur ausdrücklich gesetzte Werte (JSON); `secret`-Felder verschlüsselt
  settings TEXT NOT NULL DEFAULT '{}'
) WITHOUT ROWID;

-- KV-Speicher der Addons (JSON-Werte, max. 1 MB pro Addon)
CREATE TABLE addon_kv (
  addon TEXT NOT NULL REFERENCES addons (id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  PRIMARY KEY (addon, key)
) WITHOUT ROWID;
