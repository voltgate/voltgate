-- Kapazität, Reserve und Ladeleistung wandern aus den Zielen von „Netzladen nach Prognose“
-- (`strategy-battery/forecast`) an den Speicher (`assets.settings`), der Wirkungsgrad entfällt.
-- Die Werte setzt `up` über `moveStorageValues` (control/storage-migration.ts); kein Schema.
SELECT 1;
