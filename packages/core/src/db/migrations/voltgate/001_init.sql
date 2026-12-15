-- Grundtabellen: Einstellungen, Admin-Benutzer, Sitzungen, API-Tokens
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
) WITHOUT ROWID;

-- Genau ein Admin (id = 1); ohne Zeile ist das Setup offen
CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  password_hash TEXT NOT NULL,
  created INTEGER NOT NULL
);

-- id ist der sha256 des Cookie-Werts; der Wert selbst wird nie gespeichert
CREATE TABLE auth_sessions (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created INTEGER NOT NULL,
  expires INTEGER NOT NULL
) WITHOUT ROWID;

CREATE INDEX auth_sessions_expires ON auth_sessions (expires);

-- hash ist der sha256 des Tokens; scope read | control | admin
CREATE TABLE api_tokens (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  hash TEXT NOT NULL UNIQUE,
  scope TEXT NOT NULL CHECK (scope IN ('read', 'control', 'admin')),
  name TEXT NOT NULL,
  created INTEGER NOT NULL,
  last_used INTEGER
);
