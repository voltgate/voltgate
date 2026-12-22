-- Feste Kennung je Verbindung (MAC oder Seriennummer, → ADR-009): NULL = noch keine;
-- `identity_confirmed` = 1, wenn sie aus einem Verbindungstest stammt, sonst vorläufig
ALTER TABLE devices ADD COLUMN identity TEXT;
ALTER TABLE devices ADD COLUMN identity_confirmed INTEGER NOT NULL DEFAULT 0;
