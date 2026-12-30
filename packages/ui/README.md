# @voltgate/ui

Lit-Komponenten und Theme-Tokens von [voltgate](https://github.com/voltgate/voltgate), dem
Energiemanagement für PV, Hausspeicher, Wallbox und Steckdosen auf dem Raspberry Pi.

```sh
npm install --save-dev @voltgate/ui lit
```

In einer View eines Addons stellt die Shell `@voltgate/ui` über ihre Import Map bereit; `voltgate-addon build`
bündelt es nicht mit. Das Paket wird für Typen und für View-Tests (z. B. mit `happy-dom`) gebraucht:

```ts
import "@voltgate/ui"; // registriert voltgate-card, voltgate-value, voltgate-form, …
```

## Inhalt

| Export                    | Inhalt                                                                                                |
| ------------------------- | ----------------------------------------------------------------------------------------------------- |
| `@voltgate/ui`            | `voltgate-card`, `voltgate-value`, `voltgate-badge`, `voltgate-banner`, `voltgate-button`,            |
|                           | `voltgate-chart` (uPlot), `voltgate-form` (Formular aus dem Settings-Schema), `voltgate-mode-switch`, |
|                           | `voltgate-sortable-list`, `voltgate-strategy-target`, `voltgate-readout` (Werte am Zeiger),           |
|                           | `RangePointerController` (Bedienung eigener Diagramme), `formatValue`, `defineElement`                |
| `@voltgate/ui/tokens.css` | Theme-Tokens als CSS-Variablen `--voltgate-*`                                                         |

Die Komponenten verwenden nur die Theme-Tokens. Eigene Elemente einer View sollten das ebenso tun, damit
sie zum Theme der Shell passen.

## Lizenz

Apache-2.0
