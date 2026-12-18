-- Erkennung beim Verbindungstest: Capabilities (JSON-Liste) und Modell je Verbindung;
-- NULL = unbekannt, dann gelten die `provides` des Gerätetyps
ALTER TABLE devices ADD COLUMN provides TEXT;
ALTER TABLE devices ADD COLUMN model TEXT;
