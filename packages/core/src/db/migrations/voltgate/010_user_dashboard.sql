-- Anordnung der Übersicht je Benutzer als JSON (`DashboardLayout`, fehlende Felder = Standard)
CREATE TABLE user_dashboard (
  user_id INTEGER PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  layout TEXT NOT NULL
);

-- Die bisher gemeinsame Kartenreihenfolge wird zum Startwert jedes Benutzers; „Heute“ (`lead`)
-- stand bisher fest vorn
INSERT INTO user_dashboard (user_id, layout)
  SELECT users.id, json_object('cards', json('["lead",' || substr(settings.value, 2)))
  FROM users, settings
  WHERE settings.key = 'dashboard.order' AND json_array_length(settings.value) > 0;

DELETE FROM settings WHERE key = 'dashboard.order';
