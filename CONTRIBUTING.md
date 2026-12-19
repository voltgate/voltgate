# Beitragen zu voltgate

Danke, dass du voltgate verbessern willst. Das Projekt besteht aus drei Repositories:

| Repository                                                       | Inhalt                                                        |
| ---------------------------------------------------------------- | ------------------------------------------------------------- |
| [voltgate](https://github.com/voltgate/voltgate)                 | Core, Oberfläche, SDK, CLI, `create-addon`, Views, Strategien |
| [voltgate-addons](https://github.com/voltgate/voltgate-addons)   | offizielle Geräte- und Dienst-Addons                          |
| [voltgate-catalog](https://github.com/voltgate/voltgate-catalog) | Katalog des Marketplace, auch für Addons von Dritten          |

Für ein eigenes Addon (Gerät, Sprache, Ansicht, Strategie) brauchst du keinen Beitrag zu diesem
Repository: Lege es mit `npx @voltgate/create-addon` in einem eigenen Repository an und reiche es im
Katalog ein. Anleitung: [docs/addon-development.md](docs/addon-development.md).

## Lizenz deiner Beiträge

voltgate steht unter der [Apache License 2.0](LICENSE). Nach deren Abschnitt 5 steht jeder Beitrag,
den du einreichst (Pull Request, Patch), ebenfalls unter Apache-2.0. Eine zusätzliche Vereinbarung
(CLA) gibt es nicht; das Urheberrecht an deinem Beitrag bleibt bei dir.

## Developer Certificate of Origin (DCO)

Mit jedem Commit bestätigst du das [Developer Certificate of Origin 1.1](https://developercertificate.org).
Kurz gefasst (verbindlich ist der englische Text): Du hast den Beitrag selbst geschrieben oder darfst
ihn unter der Lizenz des Projekts einreichen, und du bist einverstanden, dass er samt deiner Angaben
öffentlich und dauerhaft im Projekt bleibt.

Dazu gehört in jede Commit-Nachricht eine Zeile `Signed-off-by` mit deinem Namen und einer
erreichbaren E-Mail-Adresse. Git schreibt sie selbst:

```sh
git commit -s -m "fix(core): Phasenwechsel erst nach Bestätigung"
git rebase --signoff main   # vergessene Zeilen nachträglich ergänzen
```

Ein Pseudonym ist in Ordnung, wenn du unter diesem Namen bekannt und erreichbar bist. Der Workflow
`dco` prüft jeden Pull Request; Merge-Commits sind ausgenommen.

## Fremder Code

- Übernimm nur Code unter Lizenzen, die mit Apache-2.0 vereinbar sind: `Apache-2.0`, `MIT`,
  `BSD-2-Clause`, `BSD-3-Clause`, `ISC`, `0BSD`, `MIT-0`, `Zlib` und ähnliche freizügige Lizenzen.
- Kein Code unter Copyleft-Lizenzen (GPL, AGPL, LGPL, MPL, EPL …) und keiner ohne Lizenzangabe, etwa
  aus Foren oder Repositories ohne `LICENSE`. Das gilt auch für Testdaten.
- Nenne Herkunft, Version bzw. Commit, Copyright und Lizenz in
  [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) unter „Portierter Code und Vorlagen“. Lizenz- und
  Copyright-Hinweise in übernommenen Dateien bleiben stehen.
- Neue Abhängigkeiten, die mit dem Core, der Oberfläche oder einem Addon ausgeliefert werden, brauchen
  ebenfalls eine freizügige Lizenz und einen Eintrag in `THIRD_PARTY_NOTICES.md`.

## Code aus Addons in den Core übernehmen

Passt eine Funktion aus einem Addon besser in den Core, übernehmen wir sie dorthin. Das hängt an der
Lizenz des Addons:

- **Freizügig** (`Apache-2.0`, `MIT`, `BSD-*`, `ISC` …): Der Code darf übernommen werden. Wir sprechen
  die Autorinnen und Autoren vorher an und laden sie ein, den Pull Request selbst zu stellen. Herkunft
  und Urheber stehen danach in `THIRD_PARTY_NOTICES.md`, bei `Apache-2.0` übernehmen wir auch den
  Inhalt einer `NOTICE`-Datei des Addons.
- **Copyleft** (GPL, AGPL, LGPL, MPL, EPL …): nur, wenn alle Urheber zustimmen und den Code per Pull
  Request mit `Signed-off-by` unter Apache-2.0 beisteuern. Sonst setzen wir die Funktion eigenständig
  neu um, ohne Code zu übernehmen. Der Katalog weist auf solche Addons mit der Warnung `W103` hin.

Die Addons aus `voltgate` und `voltgate-addons` stehen unter Apache-2.0 und können direkt in den
Core wandern.

## Vorlagen von create-addon

Der Code in [packages/create-addon/templates/](packages/create-addon/templates/) steht zusätzlich
unter [MIT-0](packages/create-addon/templates/LICENSE): Projekte, die daraus entstehen, dürfen ihn
unter jeder Lizenz verwenden, ohne Hinweis auf voltgate. Die `LICENSE` (Apache-2.0), die
`create-addon` ins neue Projekt legt, ist nur ein Vorschlag. Wer sie behält, ermöglicht die
Übernahme in den Core ohne Rückfrage. Beiträge zu den Vorlagen reichst du deshalb unter Apache-2.0
und MIT-0 ein.

## Ablauf eines Pull Requests

1. Größere Änderungen vorher in einem Issue besprechen.
2. Konventionen beachten (Abschnitt „Konventionen“ in [CLAUDE.md](CLAUDE.md)): TypeScript, Bezeichner
   auf Englisch, Kommentare auf Deutsch, Funktionen höchstens 20 Zeilen, Zeit nur über die Uhr,
   sichtbare Texte nur als i18n-Schlüssel.
3. `npm run lint` und `npm test` müssen durchlaufen, bei Änderungen an der Oberfläche auch
   `npm run e2e`. API-Änderungen bestätigst du mit `npm run api:update`.
4. Commit-Nachrichten nach Conventional Commits auf Deutsch, z. B.
   `feat(shell): Sitzungen als CSV exportieren`, jeweils mit `Signed-off-by`.
5. Für Nutzer sichtbare Änderungen beschreibst du unter `## Unveröffentlicht` oben in
   [RELEASES.md](RELEASES.md) (für Nutzer, nicht für Entwickler; Änderungen der Addon-API unter
   „Für Addon-Autoren“). Version und Datum setzen die Maintainer beim Release.
