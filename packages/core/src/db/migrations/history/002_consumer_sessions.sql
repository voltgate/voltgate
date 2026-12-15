-- Sitzungen der Verbraucher; `end_ts` ist NULL, solange die Sitzung läuft. Energie in Wh, `solar_wh`
-- ist der Teil, der nicht aus dem Netz kam, `cost` in der Währung des Tarifs.
CREATE TABLE consumer_sessions (
  id TEXT PRIMARY KEY,
  consumer TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  start_ts INTEGER NOT NULL,
  end_ts INTEGER,
  energy_wh REAL NOT NULL,
  solar_wh REAL NOT NULL,
  cost REAL,
  updated INTEGER NOT NULL
) WITHOUT ROWID;

CREATE INDEX consumer_sessions_start ON consumer_sessions (start_ts);
CREATE INDEX consumer_sessions_consumer ON consumer_sessions (consumer, start_ts);
