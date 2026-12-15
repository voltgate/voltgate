-- Anlagenbaum als ein JSON-Dokument; `version` steigt bei jedem Speichern (optimistisches Sperren)
CREATE TABLE site (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  version INTEGER NOT NULL,
  nodes TEXT NOT NULL,
  updated INTEGER NOT NULL
);
