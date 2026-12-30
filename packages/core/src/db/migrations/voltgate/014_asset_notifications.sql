-- Meldungen je Gerät: `rules` als JSON {<art>: "off"|"once"|"always"}, fehlende = Vorgabe;
-- `threshold` (W) und `delay` (min) für „Fertig“, NULL = Vorgabe
CREATE TABLE asset_notifications (
  asset TEXT PRIMARY KEY REFERENCES assets (id) ON DELETE CASCADE,
  rules TEXT NOT NULL DEFAULT '{}',
  threshold REAL,
  delay INTEGER
) WITHOUT ROWID;
