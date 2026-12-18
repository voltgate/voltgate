-- Benutzer mit Anmeldename, Name und Rolle; Sitzungen mit Gerät und Browser; API-Tokens überleben
-- ihren Urheber; Freigaben und Favoriten je Benutzer und Gerät

-- `login` in Kleinbuchstaben; bestehender Benutzer 1 wird Admin „Admin“ mit Anmeldename `admin`
ALTER TABLE users ADD COLUMN login TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN name TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user'));
-- 1 = Startpasswort: die Sitzung ist nur lesend, bis der Benutzer ein eigenes Passwort setzt
ALTER TABLE users ADD COLUMN password_change INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN last_login INTEGER;

UPDATE users SET login = 'admin', name = 'Admin', role = 'admin' WHERE id = 1;

CREATE UNIQUE INDEX users_login ON users (login);

-- `device` phone|tablet|mac|windows|linux|other, `browser` safari|chrome|firefox|edge|other;
-- der rohe User-Agent wird nicht gespeichert
ALTER TABLE auth_sessions ADD COLUMN device TEXT;
ALTER TABLE auth_sessions ADD COLUMN browser TEXT;
ALTER TABLE auth_sessions ADD COLUMN last_seen INTEGER;

CREATE INDEX auth_sessions_user ON auth_sessions (user_id);

-- Tokens sind Programme des Hauses: `user_id` merkt sich nur, wer es angelegt hat
CREATE TABLE api_tokens_new (
  id INTEGER PRIMARY KEY,
  user_id INTEGER REFERENCES users (id) ON DELETE SET NULL,
  hash TEXT NOT NULL UNIQUE,
  scope TEXT NOT NULL CHECK (scope IN ('read', 'control', 'admin')),
  name TEXT NOT NULL,
  created INTEGER NOT NULL,
  last_used INTEGER
);

INSERT INTO api_tokens_new (id, user_id, hash, scope, name, created, last_used)
  SELECT id, user_id, hash, scope, name, created, last_used FROM api_tokens;

DROP TABLE api_tokens;

ALTER TABLE api_tokens_new RENAME TO api_tokens;

-- Freigaben: welcher User welches Gerät schalten darf (Admins brauchen keine)
CREATE TABLE user_grants (
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  asset_id TEXT NOT NULL REFERENCES assets (id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, asset_id)
) WITHOUT ROWID;

CREATE INDEX user_grants_asset ON user_grants (asset_id);

-- Favoriten je Benutzer in der Reihenfolge des Setzens
CREATE TABLE user_favorites (
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  asset_id TEXT NOT NULL REFERENCES assets (id) ON DELETE CASCADE,
  sort INTEGER NOT NULL,
  PRIMARY KEY (user_id, asset_id)
) WITHOUT ROWID;

CREATE INDEX user_favorites_asset ON user_favorites (asset_id);
