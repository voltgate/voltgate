# **TITLE**

voltgate-Addon mit der Strategie `window`: Sie schaltet einen Verbraucher jeden Tag zwischen `from` und
`to` (Ortszeit der Anlage) ein, auch über Mitternacht. voltgate fragt die Strategie in jedem Regelzyklus
und wägt ihre Vorgaben gegen die anderer Strategien ab.

## Befehle

| Befehl            | Was passiert                                                        |
| ----------------- | ------------------------------------------------------------------- |
| `npm test`        | Tests mit dem Worker-Harness (`harness.strategy("window")`)         |
| `npm run dev`     | voltgate mit Simulator und diesem Addon unter http://127.0.0.1:7070 |
| `npm run lint`    | ESLint, Prettier und TypeScript                                     |
| `npm run package` | ZIP und Katalog-Eintrag (`<id>.yaml`) in `release/`                 |

Öffne in `npm run dev` unter „Geräte“ einen Verbraucher (z. B. die „Steckdose“ des Simulators)
und aktiviere die Strategie für ihn in der Karte „Strategien“. Das Entscheidungs-Log zeigt die Begründung jeder
Vorgabe.

## Aufbau

- `voltgate-addon.json` – Manifest: Strategie, ihre Ziele und die Config je Ziel
- `src/worker.ts` – Einstieg des Workers (`defineAddon`)
- `src/window.ts` – die Strategie (`evaluate(image, targets, now)` → Vorgaben)
- `i18n/` – Texte (Schlüssel im Namensraum `__ID__`)
- `test/` – Tests mit `createWorkerHarness` und `testStrategyImage`

Konzepte, Referenzen und das Einreichen im Katalog beschreibt die Anleitung „Addons für voltgate
entwickeln“ (`docs/addon-development.md` im voltgate-Repository).
