# **TITLE**

Sprachpaket `__LANG__` für voltgate. Es enthält eine Datei je Namensraum unter `i18n/__LANG__/`:
`shell.json` (Oberfläche), `core.json` (Fehler, Begründungen, Ereignisse) und `<addon-id>.json` für
Addons. Fehlende Texte fallen auf Englisch zurück.

Die englischen Referenztexte liegen im voltgate-Repository: `packages/shell/i18n/en.json`,
`packages/core/i18n/en.json` und `addons/<id>/i18n/en.json`. Schlüssel und Platzhalter wie
`{power}` bleiben, übersetzt werden nur die Texte.

## Befehle

| Befehl            | Was passiert                                                                         |
| ----------------- | ------------------------------------------------------------------------------------ |
| `npm test`        | Prüft Namensräume, Texte und Platzhalter                                             |
| `npm run dev`     | voltgate mit diesem Paket unter http://127.0.0.1:7070 (Sprache in den Einstellungen) |
| `npm run lint`    | ESLint, Prettier und TypeScript                                                      |
| `npm run package` | ZIP und Katalog-Eintrag (`<id>.yaml`) in `release/`                                  |

Wie du das Paket im Katalog einreichst, beschreibt die Anleitung „Addons für voltgate entwickeln“
(`docs/addon-development.md` im voltgate-Repository).
