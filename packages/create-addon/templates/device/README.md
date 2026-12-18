# **TITLE**

voltgate-Addon mit dem Gerätetyp `__ID__-switch`: eine Steckdose, die voltgate über ihre HTTP-API schaltet
und misst (`GET /status`, `POST /switch`). Passe `src/client.ts` an dein Gerät an.

## Befehle

| Befehl            | Was passiert                                                        |
| ----------------- | ------------------------------------------------------------------- |
| `npm test`        | Tests mit dem Worker-Harness gegen das Fake-Gerät in `test/`        |
| `npm run dev`     | voltgate mit Simulator und diesem Addon unter http://127.0.0.1:7070 |
| `npm run fake`    | Das Fake-Gerät unter 127.0.0.1:8099 (für `npm run dev`)             |
| `npm run lint`    | ESLint, Prettier und TypeScript                                     |
| `npm run package` | ZIP und Katalog-Eintrag (`<id>.yaml`) in `release/`                 |

`npm run dev` baut und installiert das Addon bei jeder Änderung in `src/`, `i18n/` und
`voltgate-addon.json` neu. Melde dich mit dem beim Start ausgegebenen Passwort an und lege das Gerät
unter Geräte → „Gerät hinzufügen“ in drei Schritten an: unter „Hersteller“ dieses Addon wählen, die
Verbindung eintragen (eine echte Steckdose oder das Fake-Gerät aus `npm run fake`, Adresse
`127.0.0.1`, Port `8099`) und mit „Weiter“ testen, zuletzt einordnen: Name, Raum, Funktion
„Verbraucher“ und „Schalten erlauben“.

## Aufbau

- `voltgate-addon.json` – Manifest: Gerätetyp, Capabilities (`switch@1`, `meter.power@1`), Config-Felder
- `src/worker.ts` – Einstieg des Workers (`defineAddon`)
- `src/device.ts` – der Gerätetyp: Abfrage, Befehle, Verbindungstest. Der Test meldet in
  `provides`, was das Gerät wirklich kann (höchstens die `provides` des Manifests), und das Modell;
  das laufende Gerät liest das Ergebnis aus `ctx.provides` und meldet nur diese Capabilities
- `src/client.ts` – HTTP-Client des Geräts
- `i18n/` – Texte (Schlüssel im Namensraum `__ID__`)
- `test/` – Tests mit `createWorkerHarness` und einem HTTP-Fake des Geräts

Konzepte, Referenzen und das Einreichen im Katalog beschreibt die Anleitung „Addons für voltgate
entwickeln“ (`docs/addon-development.md` im voltgate-Repository).
