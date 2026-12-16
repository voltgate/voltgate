# @voltgate/cli

Kommandozeile für Addons von [voltgate](https://github.com/voltgate-pi/voltgate): bauen, prüfen, packen und mit
Hot-Reload gegen einen lokalen voltgate mit Simulator entwickeln.

```sh
npx voltgate-addon build [dir] [--out <dir>]      # Worker und Views bündeln nach dist/
npx voltgate-addon validate [dir]                 # gebautes Addon prüfen wie der Core
npx voltgate-addon pack [dir] [--url <url>]       # ZIP mit LICENSE und THIRD_PARTY_NOTICES.md,
                                              # sha256 und Katalog-Eintrag (release/<id>.yaml)
npx voltgate-addon dev [dir] [--port 7070]        # voltgate mit Simulator und dem Addon, Hot-Reload
npx voltgate-addon release [addons] --catalog <dir> --base-url <url> --homepage <url-mit-{id}>
                                              # alle Addons eines Ordners mit neuer Version packen
                                              # und ihre Einträge im Katalog-Repo schreiben
```

`voltgate-addon dev` startet den mitgelieferten Core (`runtime/`) mit temporären Daten auf
`127.0.0.1`, legt den Simulator mit einer Standardanlage an (Netz, PV, Speicher, Haus, Wallbox,
Steckdose, Tarif, Prognose), schaltet die Regelung scharf (Takt 2 s, ohne dry-run) und installiert
das Addon als `local`. Jede Änderung in `src/`, `i18n/` oder `voltgate-addon.json` baut es neu
(Version `<version>-dev.<n>`), startet den Worker neu und lädt offene Seiten mit Views neu. Mit
`--no-simulator` bleibt die Anlage leer.

`voltgate-addon release` ist für Repos mit mehreren Addons gedacht: Es packt jedes Addon, dessen
Version noch nicht im Katalog-Eintrag steht (Vorabversionen im Kanal `beta`), legt die ZIP als
`<out>/<id>-<version>.zip` ab und schreibt `addons/<id>.yaml` im Katalog-Repo. Die Download-URL ist
`<base-url>/<id>-v<version>/<id>-<version>.zip`; die Ausgabe nennt je Addon den Befehl zum Hochladen
(`gh release create <id>-v<version> … --latest=false`).

Programmierschnittstelle: `buildAddon`, `validateAddon`, `packAddon`, `releaseAddons`, `startDev`.

Die Laufzeit unter `runtime/` enthält den gebündelten Core; die Lizenzen seiner Abhängigkeiten
stehen in `runtime/THIRD_PARTY_NOTICES.md`.

## Lizenz

Apache-2.0
