-- Geräte-Instanzen: Typ aus dem Manifest des Addons, Config als JSON (`secret`-Felder verschlüsselt)
-- Ein Addon mit Geräten lässt sich erst löschen, wenn seine Geräte gelöscht sind
CREATE TABLE devices (
  id TEXT PRIMARY KEY,
  addon TEXT NOT NULL REFERENCES addons (id),
  type TEXT NOT NULL,
  name TEXT NOT NULL,
  config TEXT NOT NULL DEFAULT '{}',
  enabled INTEGER NOT NULL DEFAULT 1,
  created INTEGER NOT NULL
) WITHOUT ROWID;

CREATE INDEX devices_addon ON devices (addon);
