# @voltgate/create-addon

Legt ein neues Addon-Projekt für [voltgate](https://github.com/voltgate-pi/voltgate) an.

```sh
npm create @voltgate/addon my-addon -- --template device
npx @voltgate/create-addon my-addon --template strategy
```

| Vorlage    | Inhalt                                                                     |
| ---------- | -------------------------------------------------------------------------- |
| `device`   | Gerätetyp (Steckdose über HTTP) mit Fake-Gerät und Tests im Worker-Harness |
| `strategy` | Strategie „Zeitfenster“ mit Tests im Worker-Harness                        |
| `view`     | Karte für die Übersicht mit Lit und Tests im View-Harness                  |
| `locale`   | Sprachpaket (`--lang fr`) mit Prüfung der Texte                            |

Jedes Projekt enthält `voltgate-addon.json`, `src/`, `i18n/{de,en}.json`, `test/`, `LICENSE`
(Apache-2.0, änderbar), `.github/workflows/ci.yml`, ESLint- und Prettier-Konfiguration und eine
README. Optionen: `--dir <ordner>`, `--lang <code>` und `--packages <ordner>` (lokale Tarballs
`voltgate-sdk-*.tgz` und `voltgate-cli-*.tgz` statt der npm-Registry).

## Lizenz

Apache-2.0
