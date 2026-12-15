-- Messreihen in history.db (getrennt von voltgate.db, eigener Snapshot): `key` ist Knoten plus Größe,
-- z. B. `grid.power`, `pv.power`, `battery.soc`, `consumer:<id>.power`. Zeiten in ms (UTC).
CREATE TABLE series_1m (
  key TEXT NOT NULL,
  ts INTEGER NOT NULL,
  avg REAL NOT NULL,
  min REAL NOT NULL,
  max REAL NOT NULL,
  PRIMARY KEY (key, ts)
) WITHOUT ROWID;

-- 15-Minuten-Werte: Mittelwert und Netto-Energie in Wh (Trapezregel)
CREATE TABLE series_15m (
  key TEXT NOT NULL,
  ts INTEGER NOT NULL,
  avg REAL NOT NULL,
  energy_wh REAL NOT NULL,
  PRIMARY KEY (key, ts)
) WITHOUT ROWID;

-- Tagesenergie in der Zeitzone des Systems (`day` = YYYY-MM-DD): Bezug (positive Leistung),
-- Abgabe (negative Leistung), Kosten des Bezugs (nur `grid.power`, sonst NULL)
CREATE TABLE energy_day (
  key TEXT NOT NULL,
  day TEXT NOT NULL,
  import_wh REAL NOT NULL,
  export_wh REAL NOT NULL,
  cost REAL,
  PRIMARY KEY (key, day)
) WITHOUT ROWID;
