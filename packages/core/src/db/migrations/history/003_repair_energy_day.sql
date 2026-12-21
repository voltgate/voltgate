-- Ohne Schemaänderung: `up` in index.ts korrigiert Tage in energy_day, deren Wert nach einem
-- Neustart (bis 0.14) bei 0 neu begann, aus den 15-Minuten-Werten (history/repair.ts)
SELECT 1;
