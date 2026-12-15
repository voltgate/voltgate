-- Ziele der Strategien: pro Addon, Strategie und Knoten aktiv/inaktiv mit Config (JSON nach dem
-- Schema `strategies[].config.<art>` im Manifest). Die Reihenfolge der Strategien steht in
-- `settings` unter `control.strategyOrder`.
CREATE TABLE strategy_targets (
  addon TEXT NOT NULL,
  strategy TEXT NOT NULL,
  node TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  config TEXT NOT NULL DEFAULT '{}',
  PRIMARY KEY (addon, strategy, node)
) WITHOUT ROWID;
