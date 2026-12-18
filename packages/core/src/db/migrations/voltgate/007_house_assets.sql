-- Haus und Geräte: Etagen, Räume, Stromkreise und Geräte (Assets) an Verbindungen (`devices`).
-- Der Core leitet daraus den Anlagenbaum ab; die Tabelle `site` bleibt ungelesen stehen und wird
-- in einer späteren Migration gelöscht. `up` (house/migrate-site.ts) wandelt den alten Baum um.

-- Etagen nach Ebene: −1 Keller, 0 Erdgeschoss, 1 Obergeschoss …; `name` NULL = Standardname
CREATE TABLE floors (
  id TEXT PRIMARY KEY,
  level INTEGER NOT NULL UNIQUE,
  name TEXT
) WITHOUT ROWID;

-- Räume; `floor` NULL = Außen
CREATE TABLE rooms (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  floor TEXT REFERENCES floors (id),
  icon TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;

-- Stromkreise; `parent` NULL = am Netz, `meter` = Messpunkt-Gerät als Zähler. Kreise und Geräte
-- verweisen gegenseitig aufeinander: Löschen immer erst `meter = NULL`, dann Geräte, dann Kreise.
CREATE TABLE circuits (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  parent TEXT REFERENCES circuits (id),
  max_current REAL,
  max_power REAL,
  meter TEXT REFERENCES assets (id),
  sort INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;

-- Geräte an genau einer Verbindung; Entfernen über den Dienst (Bereinigung von Regelung und
-- Strategien), deshalb ohne Cascade
CREATE TABLE assets (
  id TEXT PRIMARY KEY,
  device TEXT NOT NULL REFERENCES devices (id),
  function TEXT NOT NULL
    CHECK (function IN ('grid', 'producer', 'storage', 'consumer', 'measurement', 'service')),
  name TEXT NOT NULL,
  icon TEXT,
  room TEXT REFERENCES rooms (id),
  circuit TEXT REFERENCES circuits (id),
  switchable INTEGER NOT NULL DEFAULT 0,
  settings TEXT NOT NULL DEFAULT '{}',
  sort INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL
) WITHOUT ROWID;

CREATE INDEX assets_device ON assets (device);
CREATE INDEX assets_room ON assets (room);
CREATE INDEX assets_circuit ON assets (circuit);
