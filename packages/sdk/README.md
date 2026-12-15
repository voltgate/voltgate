# @voltgate/sdk

SDK für Addons von [voltgate](https://github.com/voltgate-pi/voltgate), dem Energiemanagement für PV,
Hausspeicher, Wallbox und Steckdosen auf dem Raspberry Pi.

```sh
npm create @voltgate/addon my-addon        # neues Projekt mit SDK, CLI, Tests und CI
npm install --save-dev @voltgate/sdk       # nur das SDK
```

## Einstiegspunkte

| Import                             | Inhalt                                                                                  |
| ---------------------------------- | --------------------------------------------------------------------------------------- |
| `@voltgate/sdk/worker`             | `defineAddon`, Geräte, Strategien, Routen, Discovery, `AddonContext`, Zeit-Helfer       |
| `@voltgate/sdk/view`               | `ViewContext`, Slot-Properties, `LiveController`, `apiErrorText`                        |
| `@voltgate/sdk/schema`             | TypeBox-Schemas und Typen: Manifest, Settings, Capabilities, API                        |
| `@voltgate/sdk/testing`            | `createWorkerHarness`, `renderView`, `FakeClock`, `testStrategyImage`, `waitFor`        |
| `@voltgate/sdk/testing/playwright` | `startVoltgateWithAddon` für E2E-Tests (braucht `@voltgate/cli` und `@playwright/test`) |
| `@voltgate/sdk/vitest`             | `defineAddonTestConfig` für Vitest                                                      |
| `@voltgate/sdk`                    | Gemeinsame Typen (`Clock`, `Logger`) und Slot-Helfer                                    |

`@voltgate/sdk/internal` und `@voltgate/sdk/internal/node` sind **intern**: gemeinsamer Code von Core, Shell,
CLI und Katalog. Sie sind keine Addon-API und können sich in jeder Version ändern.

## Beispiel

```ts
import { defineAddon, polledDevice } from "@voltgate/sdk/worker";

export default defineAddon({
  devices: {
    "my-plug": {
      create: (ctx, config) =>
        polledDevice(ctx, 5000, async () => {
          ctx.publish("switch@1", { on: await readState(config.host) });
        }),
    },
  },
});
```

Die Anleitung „Addons für voltgate entwickeln“ (`docs/addon-development.md` im voltgate-Repository)
beschreibt Konzepte, Manifest, Settings-Schema, RPC und ViewContext, Tests und das Einreichen im
Katalog.

## Lizenz

Apache-2.0
