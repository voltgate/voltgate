# **TITLE**

voltgate-Addon mit einer Karte für die Übersicht (`__ID__-card`, Slot `dashboard.card`): Leistung von
Netz, PV und Haus aus den Live-Werten der Anlage. Sie erscheint, sobald die Anlage einen Zähler hat.

## Befehle

| Befehl            | Was passiert                                                        |
| ----------------- | ------------------------------------------------------------------- |
| `npm test`        | Tests mit dem View-Harness in happy-dom                             |
| `npm run dev`     | voltgate mit Simulator und diesem Addon unter http://127.0.0.1:7070 |
| `npm run lint`    | ESLint, Prettier und TypeScript                                     |
| `npm run package` | ZIP und Katalog-Eintrag (`<id>.yaml`) in `release/`                 |

`npm run dev` baut die Karte bei jeder Änderung neu; die offene Seite lädt sich selbst neu.

## Aufbau

- `voltgate-addon.json` – Manifest: die View, ihr Slot und die nötigen Capabilities
- `src/views/card.ts` – Lit-Element; `lit`, `@voltgate/ui` und `@voltgate/sdk/view` stellt die Shell bereit
- `i18n/` – Texte (Schlüssel im Namensraum `__ID__`)
- `test/` – Tests mit `renderView` aus `@voltgate/sdk/testing`

Konzepte, Referenzen und das Einreichen im Katalog beschreibt die Anleitung „Addons für voltgate
entwickeln“ (`docs/addon-development.md` im voltgate-Repository).
