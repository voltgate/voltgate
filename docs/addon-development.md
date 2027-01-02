# Addons für voltgate entwickeln

Diese Anleitung richtet sich an alle, die ein Addon für voltgate schreiben: einen Gerätetreiber, eine Strategie, eine Ansicht oder ein Sprachpaket. Sie setzt Grundkenntnisse in TypeScript und npm voraus. Ein laufendes voltgate oder echte Geräte brauchst du nicht; `voltgate-addon dev` bringt Core und Simulator mit.

Die Referenzabschnitte zu Manifest, Settings-Schema und RPC erzeugt `scripts/gen-docs.mjs` aus den Schemas des SDK. Ändere sie nicht von Hand, sondern führe `npm run docs` aus.

## Schnellstart

```sh
npx @voltgate/create-addon my-plug --template device
cd my-plug
npm install
npm test        # Tests ohne Hardware
npm run dev     # voltgate mit Simulator unter http://127.0.0.1:7070
```

`npm run dev` gibt die URL und ein Passwort aus. Jede Änderung in `src/`, `i18n/` oder `voltgate-addon.json` baut das Addon neu, installiert es im laufenden Core und lädt die Shell neu.

Vorlagen (`--template`):

| Vorlage    | Inhalt                                                           |
| ---------- | ---------------------------------------------------------------- |
| `device`   | Gerätetyp für eine Steckdose mit HTTP-API, Fake-Gerät und Tests  |
| `strategy` | Strategie „Zeitfenster“: schaltet einen Verbraucher nach Uhrzeit |
| `view`     | Karte für die Übersicht mit Lit                                  |
| `locale`   | Sprachpaket für eine weitere Sprache (`--lang fr`)               |

Jedes Projekt enthält `voltgate-addon.json`, `src/`, `i18n/{de,en}.json`, `test/`, `LICENSE` (Apache-2.0, änderbar), `.github/workflows/ci.yml`, ESLint, Prettier und eine README. Solange die Pakete nicht auf npm liegen, gibst du mit `--packages <ordner>` einen Ordner mit lokalen Tarballs an (`node scripts/pack-packages.mjs` im voltgate-Repository erzeugt sie unter `dist/npm/`).

Die Lizenz wählst du selbst: Der Code aus den Vorlagen steht unter MIT-0 und ist an keine Lizenz gebunden. Der Katalog verlangt eine von der OSI anerkannte Lizenz. Empfohlen ist eine freizügige wie Apache-2.0 oder MIT, denn dann kann voltgate Teile deines Addons später in den Core übernehmen. Bei Copyleft (GPL, AGPL, LGPL, MPL …) geht das nur mit deiner Zustimmung; der Katalog zeigt dafür die Warnung `W103`. Details: [CONTRIBUTING.md](../CONTRIBUTING.md).

Vollständige Beispiele sind die offiziellen Addons. Gerätetreiber und Dienste (Shelly, Tapo, go-e, LG ESS, Tibber, Forecast.Solar, Benachrichtigungen, Umstieg von evcc) liegen mit eigenen Versionen im Repository `voltgate-addons` unter `addons/<id>/`, jeweils mit Fake-Gerät, Harness-Tests und Playwright-Tests in `e2e/`. Ansichten (`view-*`) und Strategien (`strategy-*`) gehören zum voltgate-Repository und kommen mit dem Paket.

## Konzepte

### Teile eines Addons

Ein Addon ist ein Ordner mit einem Manifest `voltgate-addon.json`. Es kann aus diesen Teilen bestehen, einzeln oder zusammen:

- **Worker** (`src/worker.ts`, gebaut nach `dist/worker.mjs`): Code, der im Core läuft. Er exportiert `defineAddon({...})` mit Gerätetypen (`devices`), Strategien (`strategies`), HTTP-Routen (`routes`) und Discovery (`discover`).
- **Views** (`src/views/*.ts`): Web Components (Lit), die die Shell in Slots einhängt.
- **Texte** (`i18n/<lang>.json`): alle sichtbaren Texte als Schlüssel im Namensraum der Addon-ID.
- **Settings**: Formular, das voltgate aus dem Settings-Schema im Manifest erzeugt.

Jedes aktive Addon läuft in einem eigenen Worker-Thread. Hängt oder stürzt es ab, startet der Core es mit wachsender Wartezeit neu; der Rest von voltgate läuft weiter.

### Capabilities

Eine Capability ist ein versionierter Vertrag aus Datenpunkten und Befehlen, z. B. `switch@1` (Datenpunkt `on`, Befehl `set`) oder `meter.power@1` (Leistung und Zählerstände). Ein Gerätetyp nennt in `provides`, welche Capabilities er liefert. Die Regelung und die Views verlassen sich nur auf Capabilities, nie auf den Gerätetyp. Alle Core-Capabilities mit Einheiten und Regeln stehen in [capabilities.md](capabilities.md). Eigene Capabilities heißen `<addon-id>.<name>@<n>` und stehen unter `capabilities` im Manifest.

### Qualität und Vorzeichen

Jeder Datenpunkt hat eine Qualität: `good`, `stale` (seit `staleAfter` Sekunden keine Meldung) oder `error` (das Gerät hat `ctx.status("error", …)` gemeldet). Melde Fehler deshalb über den Status und nicht über erfundene Werte.

Die Regelung entscheidet nur mit Werten `good`. Ein Netzzähler muss mindestens alle 30 s melden: Ein älterer Netzwert gilt auch mit `good` als veraltet, die Regelung pausiert und geht nach `holdAfterStale` in den sicheren Zustand. Der Batteriewert (`battery@1` `power` und `soc`) zählt in den Überschuss; fehlt er länger als 60 s, wird nichts eingeschaltet, ebenso hinter einem Stromkreis, dessen Zähler keinen guten Wert hat.

Liefert ein Gerät seine Messung mit eigenem Zeitstempel (etwa eine Cloud-API, die Werte verspätet weitergibt), melde ihn mit `ctx.publish(capability, values, { ts })` (ms). Dann zählen `staleAfter` und das Höchstalter von 30 s für den Netzwert ab dem Zeitpunkt der Messung, nicht ab dem Eingang. Ein Zeitpunkt in der Zukunft gilt als jetzt, eine ältere Meldung überschreibt keinen neueren Wert. Ohne `ts` gilt die Uhr des Core. Das SDK wird in den Worker gebündelt; `ts` verarbeiten auch ältere Cores.

Leistungen werden immer in W gemeldet. Am Netz bedeutet positiv Bezug, an der Batterie positiv Entladen, Erzeuger und Verbraucher melden Werte ≥ 0. Details in [capabilities.md](capabilities.md#vorzeichen).

Schreibt dein Addon von sich aus an ein Gerät (Wiederherstellen, Wecken), dann erst, nachdem es in dieser Abfrage die Kennung gemeldet hat und sie zum gemerkten Stand passt. Nach einem Anmeldefehler wartet es, mindestens 30 s, dann jeweils doppelt so lange bis 15 min. Jede Anfrage hat einen Timeout für die ganze Anfrage (`AbortSignal.timeout`), nicht nur für den Leerlauf. Meldet das Gerät eine gestörte Messung, wirf einen Fehler, statt den Wert zu melden. Lücken in `slots` (Tarif, Prognose) bleiben Lücken. Lädt ein Vorgang aus dem Netz oder ändert er Einstellungen am Gerät, steht das im Hilfetext des Gerätetyps.

### Geräte, Anlagenbaum und Regelzyklus

Eine Verbindung (`/api/v1/devices`, z. B. ein Shelly oder ein Wechselrichter) liefert Datenpunkte. Der Nutzer legt an ihr ein oder mehrere Geräte (`/api/v1/assets`) mit einer Funktion an: Netz, Erzeuger, Speicher, Verbraucher, Messpunkt oder Dienst (Tarif, Prognose). Jedes Gerät hat einen Raum und einen Stromkreis; Stromkreise und Netzgrenzen gehören zum Haus (`/api/v1/house`). Daraus leitet der Core den Anlagenbaum ab (`GET /api/v1/site`, nur lesend): Netz als Wurzel, darunter Stromkreise und Geräte. Die Knoten-IDs sind die IDs der Geräte bzw. Stromkreise; ohne Netz-Gerät heißt die Wurzel `grid`.

Verbraucher mit Schalter oder Wallbox schaltet voltgate nur mit „Schalten erlauben“; Speicher dürfen immer schalten. Ohne Erlaubnis ist ein Verbraucher im Baum nur Messung (`meter.power@1`, Art `meter`), Vorgaben an ihn werden verworfen, und steuernde Befehle (`switch@1`, `charger@1`, `charger.phases@1`) über die API enden mit 409 `switching-not-allowed`.

Der Core regelt in einem Zyklus (Standard alle 10 s, in `voltgate-addon dev` alle 2 s):

1. Datenpunkte lesen und das Prozessabbild bauen
2. Strategien befragen (`strategy.evaluate`, parallel, Timeout 2 s)
3. Überschuss nach Priorität verteilen, unter den Grenzen der Stromkreise und Phasen
4. Sicherheitsregeln anwenden, dann schalten

Mehr dazu in [architecture.md](architecture.md#regelzyklus).

### Gerät hinzufügen

Nutzer legen Geräte im Dialog „Gerät hinzufügen“ (`#/devices/new`) in drei Schritten an. Erst der letzte Schritt speichert etwas: Verbindung und Geräte entstehen zusammen in einem Aufruf (`POST /api/v1/assets` mit `device` = `{ addon, type, name, config }`).

1. **Gerät:** „Gefunden im Netzwerk“ zeigt, was `discover.identify` bzw. `discover.scan` erkannt hat, „Hersteller“ die installierten Addons mit Gerätetypen (bei mehreren Typen eine Auswahl, mit `description` und `recommended`) und „Im Marketplace“ die Gerätetypen nicht installierter Addons. Ein Fund übernimmt Typ, Name und `config` des erkannten Geräts.
2. **Verbindung:** Name und das Formular aus `devices[].config`. „Weiter“ ruft `device.test` auf und geht erst bei `ok: true` weiter. Ohne eigenen `test` im Gerätetyp gilt die Verbindung als geprüft, sobald die Config gültig ist.
3. **Einordnen:** Im Kopf stehen „✓ <Modell> · <Adresse> · Verbindung geprüft“, darunter „Erkannt: schalten und messen“ und die Meldung (`message`) des Tests. Danach je Gerät Name, Raum, Funktion, Stromkreis und „Schalten erlauben“. Welche Funktionen wählbar sind, bestimmen die erkannten `provides` der Verbindung: Erzeuger und Messpunkt brauchen `meter.power@1`, Speicher `battery@1`, Verbraucher einen Schalter (`switch@1`, `charger@1`) oder `meter.power@1`, und jede Capability nutzt nur ein Gerät. Liefert ein Typ z. B. `meter.power@1` und `battery@1`, entstehen daran eine PV-Anlage und eine Hausbatterie; mit `devices[].assets` schlägt das Formular beide von selbst vor, sonst legt sie der Nutzer über „Weiteres Gerät dieser Verbindung“ an.

**Vorgeschlagene Geräte (`devices[].assets`).** Welche Bedeutung ein Messwert hat, weiß nur dein Addon: Das `meter.power@1` eines Speichersystems ist die PV, das eines Netzzählers der Netzanschluss. Nenne deshalb die Funktionen der Geräte, die an einer Verbindung entstehen, in der gewünschten Reihenfolge, z. B. für ein Speichersystem `"assets": ["storage", "producer"]` oder für einen Netzzähler `"assets": ["grid"]`. Erlaubt sind `consumer`, `measurement`, `producer`, `storage` und `grid`, je höchstens einmal. Das Formular „Einordnen“ startet dann mit je einem Block für jede Funktion, die an der Verbindung noch fehlt und frei ist („LG ESS Speicher“, „LG ESS Erzeuger“; bei genau einem Block an einer neuen Verbindung heißt er wie die Verbindung). Der Link „+ Weiteres Gerät dieser Verbindung“ nennt die nächste fehlende Funktion. Ohne `assets` startet das Formular mit einem Block und der ersten freien Funktion. `validate` prüft, dass jede Funktion zu `provides` passt (`does not fit provides of …`) und keine Capability mit einer früheren teilt (`shares a capability with an earlier entry`). Ältere Cores lehnen das Feld ab: Ein Addon mit `assets` braucht `engines.voltgate` `^1.0.0-beta.43`.

Dieselbe Seite 2 dient im Gerätedetail als „Verbindung bearbeiten“.

**Erkennung beim Test.** `devices[].provides` im Manifest nennt, was ein Gerät dieses Typs _höchstens_ kann. Was die einzelne Verbindung wirklich kann, meldet `test()` in `provides` (Teilmenge der `provides` des Typs, nicht leer), dazu das Modell in `model` (Klartext, höchstens 80 Zeichen, z. B. „Shelly Plus Plug S“):

```ts
test: async () => {
  const info = await client.info();
  const provides = info.hasMeter ? ["switch@1", "meter.power@1"] : ["switch@1"];
  return { ok: true, message: { key: "my.test.ok" }, provides, model: info.model };
},
```

Der Core prüft das Ergebnis: Eine Capability außerhalb des Typs oder eine leere Liste wird zu `ok: false` (`core.test.providesInvalid`), ein Ergebnis gegen das Schema (z. B. `model` mit mehr als 80 Zeichen) zu `core.test.resultInvalid`. Ohne `provides` im Ergebnis gelten die des Typs. Die Shell speichert beides mit der Verbindung; Geräteliste und Detail zeigen das Modell statt des Typnamens. Das laufende Gerät bekommt die gespeicherten Capabilities als `ctx.provides` und meldet nur diese; im Test selbst ist `ctx.provides` die Liste des Typs. Ändert sich ein Gerät (z. B. durch eine neue Firmware), übernimmt ein neuer Test unter „Verbindung bearbeiten“ das Ergebnis: Die Shell schickt `provides` und `model` mit `PUT /api/v1/devices/:id` nur nach einem erfolgreichen Test der gespeicherten Werte. Fällt dabei das Schalten eines Verbrauchers weg, fragt sie nach und der Core entzieht die Erlaubnis; passt die Funktion eines Geräts nicht mehr, antwortet er mit 409 `capability-missing`. Melde in `provides` deshalb nur, was du sicher erkannt hast, und lass die Liste weg, wenn der Test es nicht feststellen kann.

### Gerätetypen zusammenlegen

Ein Typ je Produktfamilie genügt, wenn der Test erkennt, was die Verbindung kann. Hatte dein Addon bisher mehrere Typen (z. B. `my-plug` und `my-meter`), legst du sie zu einem zusammen und nennst die alten in `replaces`:

```json
{
  "type": "my-device",
  "provides": ["switch@1", "meter.power@1"],
  "replaces": [
    { "type": "my-plug", "provides": ["switch@1", "meter.power@1"] },
    { "type": "my-meter", "provides": ["meter.power@1"], "config": { "mode": "meter" } }
  ],
  "config": { "fields": [] }
}
```

Regeln, die `voltgate-addon validate` prüft:

- Ein ersetzter Typ ist kein Typ dieses Manifests und wird nur einmal ersetzt (über alle Typen).
- `provides` ist eine Teilmenge der `provides` des neuen Typs.
- Jeder Schlüssel in `config` ist ein Feld des neuen Typs, kein `secret`-Feld, und sein Wert ist gültig. Pflichtfelder musst du nicht nennen.
- Höchstens 10 Einträge je Typ.

Beim Installieren oder Aktualisieren schreibt der Core alle Verbindungen der alten Typen deines Addons um, bevor der neue Worker startet: Typ = neuer Typ, gespeicherte Config mit den Werten aus `config` überschrieben, `provides` aus dem Eintrag. Geräte, „Schalten erlauben“, Modus und Strategie-Ziele bleiben, denn sie hängen an der Kennung der Verbindung. Der Core prüft beim Start erneut, auch nach dem Import eines Backups. Ein ersetzter Typ lässt sich nicht mehr anlegen (404 `device-type-unknown`). Ein neuer Test unter „Verbindung bearbeiten“ ersetzt die `provides` aus dem Eintrag durch das Erkannte.

Gib die neue Version als Major-Version heraus (z. B. 2.0.0): Die Typen ändern sich, ein Downgrade auf die alte Version findet die umgeschriebenen Verbindungen nicht mehr. Lass `replaces` im Manifest, solange Nutzer von einer alten Version aktualisieren können.

### Vorgaben

Eine Strategie verändert nichts direkt. Sie liefert in jedem Zyklus Vorgaben (`Directive`) für Knoten, die der Nutzer ihr zugewiesen hat:

| `kind`         | Wirkung                                                        |
| -------------- | -------------------------------------------------------------- |
| `force-on`     | Verbraucher einschalten                                        |
| `force-off`    | Verbraucher ausschalten                                        |
| `min-power`    | Wallbox mit mindestens `value` W laden                         |
| `battery-mode` | Speicher mit `battery.control@1` in den Modus `value` schalten |

Eine Vorgabe gilt nur für den Zyklus, in dem deine Strategie sie liefert; liefere sie in jedem Zyklus neu. `until` (ms, in der Zukunft) sagt, bis wann sie voraussichtlich gilt, und steht in der Anzeige („Vorgabe: Strompreis · bis 13:15“). Der Core hält eine Vorgabe nicht bis `until` fest. Jede Vorgabe braucht eine Begründung `reason` als i18n-Schlüssel mit Parametern. Die Begründung sieht der Nutzer am Verbraucher. Vorgaben gelten nur im Modus „Smart“; „An“ und „Aus“ des Nutzers gehen immer vor. Vorgaben beachten die Mindestlaufzeit und die Sperrzeit des Verbrauchers (`minRuntime`, `minOffTime`, beide mindestens 60 s, auch nach einem Neustart des Core): `force-off` schaltet einen laufenden Verbraucher erst nach der Mindestlaufzeit aus, `force-on` und `min-power` schalten erst nach der Sperrzeit ein (Begründung `core.reason.minRuntime` bzw. `core.reason.minOffTime`). Nur die Modi An/Aus des Nutzers und der sichere Zustand gehen darüber hinweg (→ ADR-014). Liefern mehrere Strategien Vorgaben für denselben Knoten, entscheidet die Reihenfolge, die der Nutzer festlegt.

Speicher: Fehlt für einen Speicher, den deine Strategie führt, die Vorgabe `battery-mode`, bleibt er noch 60 s in seinem Modus und geht dann auf `normal`. Ein kurzer Aussetzer schaltet ihn also nicht um. Speicher, die keine aktive Strategie führt (Addon oder Ziel abgeschaltet), setzt der Core in jedem Zyklus auf `normal`. Speicher mit „Halten, solange läuft“ hält der Core selbst, solange ein Verbraucher aus ihrer Liste läuft (und 60 s danach); dabei wird aus `normal` deiner Strategie `hold`, `charge` und `hold` bleiben (→ ADR-039). Ist am Speicher „Reserve aus dem Netz halten“ an, kann aus `normal` kurz `charge` werden: Liegt der Ladestand 2 Prozentpunkte unter der Reserve, lädt der Core bis zur Reserve nach, auch ohne deine Vorgabe (→ ADR-015). Aus `charge` deiner Strategie wird `normal` (bzw. `hold`, wenn der Speicher gerade hält), solange Netzanschluss oder Stromkreis dafür keinen Platz haben, nach einer Überlastung mindestens 5 Minuten (Begründung `core.reason.batteryChargeLimited` bzw. `core.reason.batteryChargeNoRoom`); liefere deine Vorgabe einfach weiter. Damit ein Speicher nicht ständig zwischen zwei Modi wechselt, braucht deine Strategie selbst eine Hysterese (wie `strategy-battery`: Netzladen beginnt erst 3 % unter dem Ziel). Soll der Speicher ohne Haltezeit sofort auf `normal` gehen, gib `battery-mode` mit `value: "normal"` ausdrücklich vor, wie die Strategie `forecast` („Netzladen nach Prognose“) aus `strategy-battery`: Sie liefert in jedem Zyklus `charge`, `hold` oder `normal` mit Begründung, damit Netzladen sofort endet. Damit verdrängt sie auf diesem Speicher die Vorgaben von Strategien mit niedrigerer Priorität.

### Slots

| Slot               | Ort in der Shell                                                             | Properties am Element         |
| ------------------ | ---------------------------------------------------------------------------- | ----------------------------- |
| `page`             | eigene Seite unter `#/a/<id>/<path>`                                         | `ctx`                         |
| `dashboard.card`   | Karte in der Übersicht (Raster)                                              | `ctx`, `arranging`, `options` |
| `consumer.actions` | „Weitere Einstellungen“ der Karte „Strategien“ (Verbraucher)                 | `ctx`, `consumer`             |
| `storage.actions`  | „Weitere Einstellungen“ der Karte „Strategien“ (Speicher)                    | `ctx`, `storage`              |
| `device.detail`    | Karte „Verbindung“ im Bereich „Technik“ des Gerätedetails (`#/devices/<id>`) | `ctx`, `device`               |
| `settings.section` | Karte in den Einstellungen (rechte Spalte unter „System“)                    | `ctx`                         |

Die Karte „Strategien“ im Gerätedetail zeichnet die Shell selbst: je aktive Strategie, die zur Funktion des Geräts passt, eine Zeile mit Schalter, Kurzinfo (`note` aus [`outlook`](#geplante-zeiten-zeigen-outlook-optional)) und dem Formular aus `strategies[].config` deines Manifests, auch wenn die Strategie aus ist. Alle Strategien eines Geräts teilen einen Entwurf, den der Nutzer gemeinsam übernimmt oder verwirft; die Vorschau rechnet ihn über `outlook`. Eine Strategie braucht also keine eigene View. Views in `consumer.actions` und `storage.actions` stehen unter der Liste im aufklappbaren Bereich „Weitere Einstellungen“, z. B. für Einstellungen, die nicht ins Settings-Schema passen.

Elemente heißen `<addon-id>-…`. lit, `@voltgate/ui` und `@voltgate/sdk/view` stellt die Shell über eine Import Map bereit; die CLI bündelt sie nicht mit.

Karten im Slot `dashboard.card` legt der Slot-Host `<voltgate-slot>` in ein Raster mit drei Spalten (mobil eine). Die Seite, die den Slot einbettet, kann die erste Zelle über den Eingang `lead` füllen (`<voltgate-slot name="dashboard.card"><my-card slot="lead"></my-card></voltgate-slot>`); die Übersicht setzt dort „Heute“.

Die Zellen einer Zeile sind gleich hoch. Damit die Karte ihre Zelle füllt, bekommt das Element `:host { display: block; height: 100%; }` und die Karte `<voltgate-card fill>`. Für Tageskarten wie „Heute“, PV-Prognose und Strompreis liefert `@voltgate/ui` die Teile im gleichen Aufbau: Legende `dayLegend(inhalt)` als Zeile direkt unter dem Titel, darunter die Zeichenfläche `<div class="day-plot">` (Höhe `DAY_PLOT_HEIGHT`), Zeitachse `dayAxis(1 | 2)` und unten die Leiste `statStrip(items)`; die Stile kommen aus `dayCardStyles`. Eine Karte ohne Legende setzt `dayLegend()` leer, damit die Zeichenflächen aller Tageskarten einer Reihe auf derselben Höhe beginnen. Der Aufbau bis Plattform-API `1.0.0-beta.56` (Legende in `.day-chart` mit `DAY_CHART_HEIGHT` und `DAY_LEGEND_SPACE`) wird noch dargestellt, ist aber veraltet. Zeiträume ohne bekannte Preise schraffierst du mit `pendingHatch` (`background: ${pendingHatch}`, ab Plattform-API `1.0.0-beta.62`), damit sie überall gleich aussehen.

Eine Karte kann Einstellungen je Benutzer haben, z. B. „1 Tag“ oder „2 Tage“. Die Shell setzt `options` (gespeicherte Einstellungen, `{}` = Standard) und `arranging` (`true`, solange der Benutzer die Übersicht anordnet). Nur dann bietet die Karte ihre Einstellungen an, etwa mit `voltgate-mode-switch` im Slot `actions` von `voltgate-card`. Eine Änderung meldet sie mit dem Ereignis `CARD_OPTIONS_EVENT` aus `@voltgate/sdk/view`:

```ts
this.dispatchEvent(
  new CustomEvent<CardOptionsDetail>(CARD_OPTIONS_EVENT, {
    detail: { options: { ...this.options, days: 2 } },
    bubbles: true,
    composed: true,
  }),
);
```

Die Übersicht speichert die Einstellungen mit der Anordnung (`cardOptions` in `/api/v1/dashboard`) und setzt danach `options` neu. Erlaubt sind höchstens 20 Schlüssel mit Texten, Zahlen oder Wahrheitswerten; die Karte prüft gelesene Werte selbst und fällt auf ihren Standard zurück. Ohne Anmeldung gilt `{}`.

Die Shell zeichnet nur Rahmen und Navigation. Eine Seite (`page`) zeichnet ihren Kopf selbst mit `voltgate-page-header` (Titel, Kurzbeschreibung, Aktionen) und gibt `theme=${ctx.theme()}` mit, damit der Knopf Hell/Dunkel auf dem Telefon das richtige Symbol zeigt. Seiten fremder Addons stehen in der Navigation unter „Betrieb“, für alle sichtbar. Übersicht (`#/overview`) und Verlauf (`#/history`) sind feste Routen der Pflicht-Addons `view-overview` und `view-history`; sie lassen sich weder deaktivieren noch entfernen (409 `addon-required`). Geräte liegen unter `#/devices` („Verwaltung → Geräte“, nur für den Admin).

### Texte (i18n)

Sichtbare Texte stehen nie im Code, sondern als Schlüssel in `i18n/de.json` und `i18n/en.json`, z. B. `"my-plug.settings.host": "Adresse"`. Im Manifest, in Begründungen und Testergebnissen gibst du den Schlüssel an (`{key, params}`), in Views übersetzt `ctx.t(key, params)`. Zahlen in `params` erscheinen im Format der Sprache (auf Deutsch `6,2`, ohne Tausendertrenner); runde sie selbst und übergib eine Zeichenkette, wenn ein Wert unverändert stehen soll. Fehlt ein Text, gilt Englisch, danach der Schlüssel selbst. Sprachpakete (`locale`) ergänzen weitere Sprachen für alle Namensräume.

### Zeit

Verwende nie `Date.now()` oder globale Timer, sondern `ctx.clock.now()`, `ctx.clock.setTimeout()` und `ctx.clock.setInterval()`. Nur so funktionieren der Zeitraffer im Simulator und die `FakeClock` im Harness. Die ESLint-Konfiguration der Vorlagen prüft das.

### Logging

`ctx.logger` (bei Geräten mit `device=<id>`) schreibt Zeilen im Format logfmt; der Core übernimmt sie mit `addon=<id>` in sein Log. Nutzer schicken dir dieses Log, wenn etwas nicht geht. Damit es dann hilft und nichts verrät, gelten diese Regeln.

**Level:**

| Level   | Wann                                                                                                                                            | Beispiel                                          |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| `error` | eine Operation ist fehlgeschlagen, und niemand sonst meldet es (selten; Fehler aus `poll` und `command` melden schon SDK und Core)              | `error "import failed" error="…"`                 |
| `warn`  | Beginn eines Fehlerzustands, den das Addon abfängt                                                                                              | `warn "tibber prices failed" error="HTTP 503"`    |
| `info`  | Ende eines Fehlerzustands und seltene fachliche Ereignisse, die der Core nicht sieht                                                            | `info "tibber prices available again" failures=3` |
| `debug` | was bei der Fehlersuche fehlt und der Core nicht sieht: Übersetzung eines Befehls in Gerätewerte, Rohzustand des Geräts, Sitzungen, Zeitplanung | `debug "goe set" amp=16 mca=6 ama=16`             |

**Wechsel statt je Abfrage:** Ein Gerät, das alle 5 s abgefragt wird, schreibt keine Zeile je Abfrage, auch nicht bei `debug`. Zustände loggst du beim Wechsel, Ereignisse (Anmeldung, Befehl, neue Sitzung) einmal je Ereignis. Dafür gibt es zwei Helfer in `@voltgate/sdk/worker`:

- `changeLog(logger)` mit `debug`, `info` und `warn`: schreibt nur, wenn sich die Felder gegenüber der letzten Zeile mit derselben Meldung geändert haben. Mit `{ state }` vergleicht es nur diesen Wert, die übrigen Felder (z. B. ein Messwert) stehen trotzdem in der Zeile. Aufwendige Felder gibst du als Funktion an, sie läuft nur für eine geschriebene Zeile; mit `{ key }` trennst du Zustände mit gleicher Meldung. Solange `debug` aus ist, merkt sich `changeLog.debug` nichts: Nach dem Umschalten auf Debug steht der aktuelle Zustand bei der nächsten Abfrage im Log.
- `failureLog(logger, failedMsg, recoveredMsg)` für Fehler, die beginnen und enden: `failed(detail)` schreibt beim Beginn `warn` mit `error`, danach nur bei einer anderen Meldung `debug` mit `repeated`; `recovered()` schreibt nach einem Fehler `info` mit `failures`.

```ts
import { changeLog, failureLog } from "@voltgate/sdk/worker";

const changes = changeLog(ctx.logger);
const prices = failureLog(
  ctx.logger,
  "my-tariff prices failed",
  "my-tariff prices available again",
);

// eine Zeile, wenn `on` wechselt; die Leistung steht dabei
changes.debug("my-plug status", { on: status.on, power: status.power }, { state: status.on });

try {
  await loadPrices();
  prices.recovered(); // nach einem Fehler info mit failures
} catch (err) {
  prices.failed(err instanceof Error ? err.message : String(err)); // beim Beginn warn
}
```

**Namen:** `msg` ist englisch, klein geschrieben und bleibt über Versionen gleich (Nutzer suchen danach). Vorn steht der Hersteller bzw. Zweck (`goe set`, `forecast rate limit`), Werte stehen in Feldern, nicht in `msg`. Feldnamen in camelCase; Einheiten wie in der übrigen API (W, Wh, %, ms) und im Namen, wo sie nicht offensichtlich sind (`lagMs`, `ageMin`, `retryMs`). Eine Fehlermeldung steht im Feld `error`.

**Nie im Log** (auch nicht bei `debug`, nicht in `error`): Passwörter, Tokens, API-Keys, Cookies und Auth-Header, Schlüsselmaterial von Handshakes (Nonces, Seeds, Sitzungsschlüssel), E-Mail-Adressen und Kennungen des Kontos beim Anbieter (z. B. Home-ID), Ziele von Benachrichtigungen (Topic, Chat-ID, Webhook-URL und -Header), URLs mit Schlüssel oder Koordinaten, Ortsnamen und Koordinaten, Namen hochgeladener Dateien. Fehlermeldungen von Bibliotheken enthalten oft die URL der Anfrage: Logge sie nur, wenn darin nichts davon steht. Siehe auch [Vertrauensmodell](#vertrauensmodell).

**Was Core und SDK schon loggen:** jeden Befehl an ein Gerät samt Argumenten (`command sent`, `command confirmed`, `command failed`), bei `debug` den Regelzyklus (`cycle`, `decision`), ungültige und veraltete Datenpunkte, Zustände, die sich am Gerät selbst geändert haben, und für `polledDevice`/`startPolling` den Fehlerzustand der Abfrage (`device poll failed`, `device reachable again` mit `failures`) und zu langsame Abfragen (`device poll slow`, `device poll on time`, beide `debug`). Wiederhole das nicht; logge, was nur dein Addon weiß.

**Wo die Zeilen landen:** Bei `voltgate-addon dev` im Terminal, im Betrieb im Journal des Dienstes `voltgate`. Admins laden es unter **Einstellungen → System → Logs** herunter; der Dialog „Logs“ selbst zeigt nur die letzten 2000 Zeilen ab `info`, `debug` steht nur im Journal.

**Level zur Laufzeit:** `debug`-Zeilen verwirft schon der Worker, solange der Core auf `info` steht. Stellt ein Admin unter **Einstellungen → System → Log-Level** auf Debug um, meldet der Core das über das RPC-Ereignis `log.level`, und `ctx.logger.debug` samt jedem `child` folgt sofort. Das gilt für Addons, die mit diesem SDK gebaut sind (Plattform-API ab `1.0.0-beta.55`); ältere Builds übernehmen den Level erst beim nächsten Start des Addons. `changeLog` und `failureLog` brauchen Plattform-API `1.0.0-beta.56`.

**Testen:** `createTestDeviceContext` und `createTestAddonContext` sammeln alle Zeilen, auch `debug`, ohne Zeitstempel in `ctx.lines`. Im Worker-Harness stehen sie in `harness.logs`, `debug` nur mit der Option `logLevel: "debug"`. Prüfe, dass wiederholte Abfragen mit gleichem Zustand keine neue Zeile schreiben und dass die Zugangsdaten aus deinen Test-Settings in keiner Zeile stehen:

```ts
await clock.advanceAsync(3 * POLL_MS); // FakeClock aus createTestDeviceContext({ clock })
expect(ctx.lines.filter((line) => line.includes('msg="my-plug status"'))).toHaveLength(1);
expect(ctx.lines.join("\n")).not.toContain("test-password");
```

## Referenz: Manifest

`voltgate-addon.json` liegt im Wurzelordner. `voltgate-addon validate` prüft es samt Dateien und Texten.

<!-- gen-docs:manifest -->

| Feld                                   | Typ                                                                                                  | Pflicht | Bedeutung                                                                                                                                                                   |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                                   | Addon-ID                                                                                             | ja      | Eindeutige ID, auch Namensraum der i18n-Schlüssel und Präfix der Elemente und Ereignisse                                                                                    |
| `version`                              | Text, Muster `^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$`                                                     | ja      | Version nach SemVer, Vorabversionen wie `1.2.0-beta.1` für den Kanal `beta`                                                                                                 |
| `license`                              | Text (1–100 Zeichen)                                                                                 | ja      | SPDX-Ausdruck, z. B. `Apache-2.0`; der Katalog verlangt eine OSI-Lizenz und warnt bei Copyleft (`W103`)                                                                     |
| `name`                                 | i18n-Schlüssel                                                                                       | ja      | Anzeigename                                                                                                                                                                 |
| `description`                          | i18n-Schlüssel                                                                                       | ja      | Kurzbeschreibung für Liste und Marketplace                                                                                                                                  |
| `engines`                              | Objekt                                                                                               | ja      | Kompatibilität                                                                                                                                                              |
| `engines.voltgate`                     | Text (1–100 Zeichen)                                                                                 | ja      | Bereich der Plattform-API, z. B. `^1.0.0-beta.14`; sonst `incompatible`                                                                                                     |
| `categories`                           | Liste (1–4) von `device`, `function`, `view`, `locale`                                               | ja      | Art des Addons, bestimmt Filter und erlaubte Berechtigungen im Katalog                                                                                                      |
| `dependencies`                         | Zuordnung Addon-ID → Text (1–100 Zeichen)                                                            |         | Andere Addons mit Versionsbereich; werden mitinstalliert und zuerst gestartet                                                                                               |
| `permissions`                          | Objekt                                                                                               |         | `network` ist nur eine Angabe; `history`, `upload` und `location` setzt der Core durch (keine Sandbox, siehe Vertrauensmodell)                                              |
| `permissions.network`                  | Liste (≤ 20) von Text (≤ 100 Zeichen)                                                                |         | Ziele im Netz, z. B. `lan` oder `api.forecast.solar`                                                                                                                        |
| `permissions.history`                  | `write`                                                                                              |         | Schreibt in die Historie; Bestätigung beim Aktivieren                                                                                                                       |
| `permissions.upload`                   | Objekt                                                                                               |         | Nimmt Dateien über `POST /api/v1/addons/<id>/uploads` an                                                                                                                    |
| `permissions.upload.maxMb`             | Ganzzahl (1–2048)                                                                                    | ja      | Größte Datei in MB                                                                                                                                                          |
| `permissions.location`                 | `read`                                                                                               |         | Liest Breite und Länge des Hauses über `ctx.location()` (ohne: `null`, die Zeitzone immer); ohne Bestätigung                                                                |
| `runtime`                              | `worker`, `process`                                                                                  |         | `worker` (Standard) oder `process` für einen Sidecar                                                                                                                        |
| `worker`                               | Text (1–200 Zeichen)                                                                                 |         | Gebauter Einstieg, z. B. `dist/worker.mjs`; `voltgate-addon build` setzt ihn                                                                                                |
| `process`                              | Objekt                                                                                               |         | Sidecar-Programm für `runtime: process`                                                                                                                                     |
| `process.bin`                          | Zuordnung Schlüssel → Text (1–200 Zeichen)                                                           | ja      | Programm je Plattform (`linux-arm64`, `linux-x64`, `darwin-arm64`, `darwin-x64`)                                                                                            |
| `devices`                              | Liste (≤ 50) von Objekt                                                                              |         | Gerätetypen, die Nutzer im Dialog „Gerät hinzufügen“ anlegen                                                                                                                |
| `devices[].type`                       | Text, Muster `^[a-z][a-z0-9-]{0,39}$`                                                                | ja      | Typ, eindeutig im Addon, z. B. `tapo-plug`                                                                                                                                  |
| `devices[].name`                       | i18n-Schlüssel                                                                                       | ja      | Anzeigename des Typs                                                                                                                                                        |
| `devices[].description`                | i18n-Schlüssel                                                                                       |         | Hinweis im Dialog, etwa was im Gerät vorher freizuschalten ist                                                                                                              |
| `devices[].recommended`                | ja/nein                                                                                              |         | Im Dialog als „empfohlen“ markiert                                                                                                                                          |
| `devices[].provides`                   | Liste (≤ 20) von Capability-ID                                                                       | ja      | Capabilities, die ein Gerät dieses Typs höchstens liefert (Core, eigene oder einer Abhängigkeit); was die Verbindung wirklich kann, meldet der Test                         |
| `devices[].config`                     | [Settings-Schema](#referenz-settings-schema)                                                         |         | Formular für die Gerätekonfiguration                                                                                                                                        |
| `devices[].pollInterval`               | Zahl (0.1–86400)                                                                                     |         | Abfrageintervall in Sekunden (Hinweis für Alterung und `polledDevice`)                                                                                                      |
| `devices[].staleAfter`                 | Zahl (30–86400)                                                                                      |         | Sekunden, nach denen Werte als `stale` gelten (Standard 3 × `pollInterval`, ≥ 30)                                                                                           |
| `devices[].replaces`                   | Liste (≤ 10) von Objekt                                                                              |         | Frühere Typen dieses Addons, die dieser Typ ersetzt; der Core schreibt ihre Verbindungen beim Installieren, beim Update und beim Start um (höchstens 10)                    |
| `devices[].replaces[].type`            | Text, Muster `^[a-z][a-z0-9-]{0,39}$`                                                                | ja      | Früherer Typ; kein Typ dieses Manifests, nur einmal ersetzt                                                                                                                 |
| `devices[].replaces[].provides`        | Liste (≤ 20) von Capability-ID                                                                       | ja      | Was eine umgeschriebene Verbindung kann (Teilmenge von `provides`), bis ein neuer Test etwas anderes erkennt                                                                |
| `devices[].replaces[].config`          | Zuordnung Schlüssel → Text oder Zahl oder ja/nein oder Liste von Text oder Zahl oder beliebig        |         | Werte, die beim Umschreiben die gespeicherte Config überschreiben; nur Felder des Typs, keine `secret`-Felder                                                               |
| `devices[].assets`                     | Liste (1–5) von `consumer`, `measurement`, `producer`, `storage`, `grid`                             |         | Geräte, die das Formular „Einordnen“ für eine Verbindung dieses Typs vorschlägt (Funktionen in dieser Reihenfolge); jede passt zu `provides` und belegt eigene Capabilities |
| `capabilities`                         | Liste (≤ 20) von Objekt                                                                              |         | Eigene Capabilities `<addon-id>.<name>@<n>`                                                                                                                                 |
| `capabilities[].id`                    | Capability-ID                                                                                        | ja      | ID mit Version, z. B. `tapo.energy@1`                                                                                                                                       |
| `capabilities[].name`                  | i18n-Schlüssel                                                                                       | ja      | Anzeigename                                                                                                                                                                 |
| `capabilities[].datapoints`            | Liste (1–30) von Objekt                                                                              | ja      | Datenpunkte                                                                                                                                                                 |
| `capabilities[].datapoints[].key`      | Text, Muster `^[a-zA-Z][a-zA-Z0-9_]{0,39}$`                                                          | ja      | Schlüssel des Datenpunkts bzw. Arguments                                                                                                                                    |
| `capabilities[].datapoints[].type`     | `number`, `integer`, `boolean`, `string`, `enum`, `list`, `slots`                                    | ja      | Werttyp                                                                                                                                                                     |
| `capabilities[].datapoints[].label`    | i18n-Schlüssel                                                                                       | ja      | Anzeigename                                                                                                                                                                 |
| `capabilities[].datapoints[].unit`     | `W`, `Wh`, `A`, `V`, `%`, `ct/kWh`, `s`, `Hz`, `°C`                                                  |         | Einheit; Leistung immer in W, Energie in Wh                                                                                                                                 |
| `capabilities[].datapoints[].optional` | ja/nein                                                                                              |         | Darf fehlen                                                                                                                                                                 |
| `capabilities[].datapoints[].min`      | Zahl                                                                                                 |         | Kleinster Wert                                                                                                                                                              |
| `capabilities[].datapoints[].max`      | Zahl                                                                                                 |         | Größter Wert                                                                                                                                                                |
| `capabilities[].datapoints[].values`   | Liste (1–20) von Text (≤ 40 Zeichen) oder Zahl                                                       |         | Erlaubte Werte für `enum` und `integer`                                                                                                                                     |
| `capabilities[].datapoints[].item`     | `number`, `integer`                                                                                  |         | Elementtyp für `list`                                                                                                                                                       |
| `capabilities[].datapoints[].slotKey`  | Text, Muster `^[a-zA-Z][a-zA-Z0-9_]{0,39}$`                                                          |         | Schlüssel des Werts je Zeitfenster für `slots`                                                                                                                              |
| `capabilities[].commands`              | Liste (≤ 10) von Objekt                                                                              |         | Befehle                                                                                                                                                                     |
| `capabilities[].commands[].name`       | Text, Muster `^[a-zA-Z][a-zA-Z0-9_]{0,39}$`                                                          | ja      | Name des Befehls, z. B. `set`                                                                                                                                               |
| `capabilities[].commands[].label`      | i18n-Schlüssel                                                                                       | ja      | Anzeigename                                                                                                                                                                 |
| `capabilities[].commands[].args`       | Liste (≤ 5) von wie `capabilities[].datapoints[]`                                                    | ja      | Argumente, aufgebaut wie Datenpunkte                                                                                                                                        |
| `capabilities[].commands[].confirms`   | Zuordnung Schlüssel → Text, Muster `^[a-zA-Z][a-zA-Z0-9_]{0,39}$`                                    |         | Datenpunkt → Argument: der Core wartet, bis das Gerät diesen Wert meldet                                                                                                    |
| `strategies`                           | Liste (≤ 20) von Objekt                                                                              |         | Strategien, die im Regelzyklus Vorgaben liefern                                                                                                                             |
| `strategies[].id`                      | Text, Muster `^[a-zA-Z][a-zA-Z0-9_]{0,39}$`                                                          | ja      | ID, eindeutig im Addon                                                                                                                                                      |
| `strategies[].name`                    | i18n-Schlüssel                                                                                       | ja      | Anzeigename                                                                                                                                                                 |
| `strategies[].description`             | i18n-Schlüssel                                                                                       |         | Beschreibung über dem Formular der Strategie im Gerätedetail; die Kurzinfo kommt aus `note` des Ausblicks                                                                   |
| `strategies[].uses`                    | Liste (≤ 10) von Capability-ID                                                                       | ja      | Capabilities, die die Strategie im Abbild braucht (z. B. `tariff.price@1`)                                                                                                  |
| `strategies[].targets`                 | Liste (1–2) von `consumer`, `storage`                                                                | ja      | Knotenarten, auf die sie wirkt                                                                                                                                              |
| `strategies[].config`                  | Objekt                                                                                               |         | Formular je Zielknoten                                                                                                                                                      |
| `strategies[].config.consumer`         | [Settings-Schema](#referenz-settings-schema)                                                         |         | Formular für Verbraucher                                                                                                                                                    |
| `strategies[].config.storage`          | [Settings-Schema](#referenz-settings-schema)                                                         |         | Formular für Speicher                                                                                                                                                       |
| `views`                                | Liste (≤ 50) von Objekt                                                                              |         | Web Components für Slots der Shell                                                                                                                                          |
| `views[].slot`                         | `page`, `dashboard.card`, `consumer.actions`, `storage.actions`, `device.detail`, `settings.section` | ja      | Ort in der Shell                                                                                                                                                            |
| `views[].module`                       | Text (1–200 Zeichen)                                                                                 | ja      | Gebautes Modul, z. B. `dist/views/card.js`                                                                                                                                  |
| `views[].element`                      | Text, Muster `^[a-z][a-z0-9]*-[a-z0-9-]+$`                                                           | ja      | Name des Elements, beginnt mit `<addon-id>-`                                                                                                                                |
| `views[].label`                        | i18n-Schlüssel                                                                                       |         | Titel; Pflicht für `page`                                                                                                                                                   |
| `views[].icon`                         | einer von 84 festen Werten                                                                           |         | Symbol in der Navigation (`page`): Icon von `voltgate-icon`, Liste `VIEW_ICON_NAMES`                                                                                        |
| `views[].path`                         | Text, Muster `^[a-z0-9-]{1,40}$`                                                                     |         | Pfad der Seite unter `#/a/<addon-id>/<path>`                                                                                                                                |
| `views[].requires`                     | Liste (≤ 10) von Capability-ID                                                                       |         | Ohne diese Capabilities in der Anlage bleibt die View ausgeblendet                                                                                                          |
| `views[].order`                        | Ganzzahl (0–1000)                                                                                    |         | Reihenfolge von Seiten und Karten                                                                                                                                           |
| `discovery`                            | Objekt                                                                                               |         | Geräte finden für „Gefunden im Netzwerk“                                                                                                                                    |
| `discovery.mdns`                       | Liste (≤ 20) von Text, Muster `^_[A-Za-z0-9_-]{1,40}\._(tcp\|udp)$`                                  |         | mDNS-Service-Typen wie `_shelly._tcp`; Unterstrich erlaubt, Groß- und Kleinschreibung egal. Treffer gehen an `discover.identify`                                            |
| `discovery.scan`                       | ja/nein                                                                                              |         | Das Addon sucht selbst (`discover.scan`)                                                                                                                                    |
| `settings`                             | [Settings-Schema](#referenz-settings-schema)                                                         |         | Formular für die Settings des Addons                                                                                                                                        |
| `locales`                              | Liste (≤ 50) von Text, Muster `^[a-z]{2,3}(-[A-Z]{2})?$`                                             |         | Sprachen, die ein Sprachpaket (`locale`) unter `i18n/<lang>/` liefert                                                                                                       |

<!-- /gen-docs:manifest -->

## Referenz: Settings-Schema

Das Settings-Schema beschreibt ein Formular: die Settings des Addons (`settings`), die Config eines Gerätetyps (`devices[].config`) und die Config je Strategie-Ziel (`strategies[].config`). Es besteht aus `fields` und optional `groups` (`{id, label}`). Der Core prüft Werte gegen das Schema, setzt Defaults und speichert `secret`-Felder verschlüsselt.

```json
{
  "fields": [
    { "type": "host", "key": "host", "label": "my-plug.config.host", "required": true },
    {
      "type": "number",
      "key": "port",
      "label": "my-plug.config.port",
      "default": 80,
      "min": 1,
      "max": 65535
    },
    { "type": "secret", "key": "password", "label": "my-plug.config.password", "advanced": true }
  ]
}
```

<!-- gen-docs:settings -->

Gemeinsame Eigenschaften aller Felder:

| Eigenschaft | Typ                                         | Pflicht | Bedeutung                                                                                |
| ----------- | ------------------------------------------- | ------- | ---------------------------------------------------------------------------------------- |
| `key`       | Text, Muster `^[a-zA-Z][a-zA-Z0-9_]{0,39}$` | ja      | Schlüssel des Werts in den Settings bzw. der Config                                      |
| `label`     | i18n-Schlüssel                              | ja      | Beschriftung                                                                             |
| `help`      | i18n-Schlüssel                              |         | Hilfetext unter dem Feld                                                                 |
| `group`     | Text, Muster `^[a-zA-Z][a-zA-Z0-9_]{0,39}$` |         | ID einer Gruppe aus `groups`                                                             |
| `advanced`  | ja/nein                                     |         | Eingeklappt unter „Erweitert“                                                            |
| `required`  | ja/nein                                     |         | Muss gesetzt sein                                                                        |
| `visibleIf` | Objekt                                      |         | Nur sichtbar, wenn `field` gleich `equals` ist bzw. in `in` liegt (ohne beides: gesetzt) |

Feldtypen:

| `type`      | Weitere Eigenschaften (`?` = optional)                                                                                                          | Wert und Darstellung                                                                                                                                                                                                                |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `string`    | `default`?: Text<br>`minLength`?: Ganzzahl (≥ 0)<br>`maxLength`?: Ganzzahl (1–10000)<br>`pattern`?: Text (≤ 200 Zeichen)<br>`generate`?: Objekt | Text; mit `generate` trägt das Formular in ein leeres Feld einen zufälligen Wert ein (`prefix`?: i18n-Schlüssel, übersetzt vorangestellt; `length`: 8–32 Zeichen aus a–z und 0–9) und zeigt „Neu generieren“, z. B. für ntfy-Themen |
| `number`    | `default`?: Zahl<br>`unit`?: Text (≤ 16 Zeichen)<br>`min`?: Zahl<br>`max`?: Zahl<br>`step`?: Zahl (> 0)                                         | Zahl mit Einheit und Grenzen                                                                                                                                                                                                        |
| `boolean`   | `default`?: ja/nein<br>`display`?: `chip`                                                                                                       | Schalter; mit `display: "chip"` ein Chip, aufeinanderfolgende Chips stehen in einer Zeile (z. B. Wochentage)                                                                                                                        |
| `select`    | `options`: Liste (1–50) von Objekt<br>`default`?: Text                                                                                          | Auswahl; Wert ist `value` der Option                                                                                                                                                                                                |
| `secret`    | –                                                                                                                                               | Verschlüsselt gespeichert, in API-Antworten als `{"set": true}` maskiert                                                                                                                                                            |
| `host`      | `default`?: Text                                                                                                                                | Hostname, IPv4 oder IPv6 ohne Schema und Port                                                                                                                                                                                       |
| `duration`  | `default`?: Zahl<br>`min`?: Zahl<br>`max`?: Zahl                                                                                                | Dauer in Sekunden                                                                                                                                                                                                                   |
| `list`      | `item`: `string`, `number`, `host`<br>`default`?: Liste von Text oder Zahl<br>`maxItems`?: Ganzzahl (1–100)                                     | Liste von Texten, Zahlen oder Hosts                                                                                                                                                                                                 |
| `deviceRef` | `capability`: Text, Muster `^[a-z][a-z0-9.-]*@[0-9]+$`                                                                                          | Geräte-ID eines Geräts mit der Capability                                                                                                                                                                                           |
| `nodeRef`   | `nodeType`: `consumer`, `storage`, `producer`, `circuit`<br>`multiple`?: ja/nein                                                                | ID eines Geräts bzw. Stromkreises im abgeleiteten Anlagenbaum (mit `multiple` eine Liste); der Core prüft beim Speichern                                                                                                            |

<!-- /gen-docs:settings -->

## Referenz: Worker-API

```ts
import { defineAddon } from "@voltgate/sdk/worker";

export default defineAddon({
  async start(ctx) {}, // nach dem Start, vor dem ersten Gerät
  stop() {}, // vor dem Beenden
  devices: { "my-plug-switch": plugSwitch },
  strategies: { window: timeWindow },
  routes: {
    "GET /status": { scope: "read", handler: (request, ctx) => ({ ok: true }) },
  },
  discover: { identify: (service, ctx) => null },
});
```

Der Kontext `ctx` (`AddonContext`) bietet:

| Eigenschaft                                  | Zweck                                                                   |
| -------------------------------------------- | ----------------------------------------------------------------------- |
| `id`, `version`, `dataDir`                   | eigenes Addon und Ordner für Dateien                                    |
| `logger`                                     | Log (`debug`, `info`, `warn`, `error`), → [Logging](#logging)           |
| `clock`                                      | Uhr des Core (`now`, `setTimeout`, `setInterval`)                       |
| `settings.get(key)`, `.all()`, `.onChange()` | Settings mit Defaults                                                   |
| `kv.get/set/delete`                          | kleiner JSON-Speicher, bleibt über Neustarts erhalten                   |
| `location()`                                 | Zeitzone; Breite und Länge mit `permissions.location`                   |
| `history.query({...})`                       | Historie (15 min oder Tage)                                             |
| `history.import({...})`                      | Historie schreiben (mit `permissions.history: "write"`)                 |
| `events.on(pattern, fn)`, `events.emit(...)` | Ereignisse des Core und anderer Addons, eigene Ereignisse               |
| `notifications.status(channels)`             | als Zustell-Addon melden, → [Meldungen zustellen](#meldungen-zustellen) |
| `translate(lang, texts)`                     | Texte für Benachrichtigungen übersetzen                                 |
| `onUpload(fn)`                               | hochgeladene Dateien (mit `permissions.upload`)                         |

`ctx.logger` schickt jede Zeile an den Core, der sie mit `addon=<id>` ins Log schreibt; Level, Namen, Helfer und was nie ins Log gehört, stehen unter [Logging](#logging).

Ein Gerätetyp bekommt in `create(ctx, config)` einen `DeviceContext` mit `provides` (was die Verbindung kann, siehe [Gerät hinzufügen](#gerät-hinzufügen)), `publish(capability, values, { ts }?)` (`ts` = Zeitpunkt der Messung, siehe [Qualität und Vorzeichen](#qualität-und-vorzeichen)) und `status("ok" | "error", message?)` und liefert ein Objekt mit `start`, `stop`, `command(capability, name, args)` und `test()` (Ergebnis mit `ok`, `message` und optional `provides` und `model`). Für abgefragte Geräte gibt es `polledDevice` bzw. `startPolling`, für Strategien die Lesehilfen aus `@voltgate/sdk/worker` (`quarters`, `cheapestSlots`, Funktionen fürs Abbild und für Ortszeiten) und `LoadProfile` (siehe unten).

`LoadProfile` (ab Plattform-API `1.0.0-beta.61`) liefert den erwarteten Verbrauch je Viertelstunde des Tages aus der Historie (15 min). Optionen: `days` (1–30 Tage vor heute), `halfLifeDays` (Gewicht halbiert sich alle N Tage, ohne Angabe gleich gewichtet), `splitWeekend` (Werktag und Wochenende getrennt; ein Tagestyp mit weniger als 2 Tagen mit Werten nimmt das Profil aller Tage) und `keys` (summierte Reihen, Standard `["home.power"]`; eine Viertelstunde zählt nur mit Wert der ersten Reihe). `home.power` hat Lücken, solange Netz, ein Erzeuger oder ein Speicher keinen guten Wert meldet (Ausnahme: PV unter 50 W zählt als 0 W); diese Viertelstunden zählen nicht. `refresh(ctx, now, timezone, options)` lädt bei Bedarf und wartet; `request(…)` startet das Laden im Hintergrund und kehrt sofort zurück. So wartet `evaluate` (Timeout 2 s) nie auf eine lange Abfrage; prüfe dann `ready(timezone, options)` bzw. `loading`. Geladen wird höchstens einmal am Tag und bei geänderten Optionen, höchstens eine Abfrage zur Zeit, nach einem Fehler (Log `warn`, der alte Stand bleibt, `failed`) erst nach einer Stunde. Viele Reihen über viele Tage fragt es in mehreren Teilen ab. `powerAt(ts)` liefert die Leistung in W, `daysWithData` die Tage mit mindestens 48 Viertelstunden mit Wert. `buildLoadProfile(series, timezone, now, options)` rechnet dasselbe aus fertigen Reihen.

Fragst du `history.query` selbst ab, teile große Abfragen nach Schlüsseln oder Zeit auf: Eine RPC-Nachricht ist höchstens 1 MiB groß, sonst schlägt die Abfrage mit `rpc-too-large` fehl. Eine Reihe über 30 Tage mit Werten je Viertelstunde braucht rund 0,3 MB.

Routen sind unter `/api/v1/addons/<id>/routes/<pfad>` erreichbar und brauchen einen Scope (`public`, `read`, `control`, `admin`). Ein Fehler als `HttpError` wird zur Antwort `{code, message, details}`.

Benutzer mit der Rolle `user` haben die Stufe `read`. Freigaben des Admins gelten nur an Core-Routen, die ihre Geräte kennen (Modus eines Verbrauchers, steuernde Befehle, Strategie-Ziele). `control`- und `admin`-Routen von Addons sind für User gesperrt (403 `forbidden`). Soll ein User über dein Addon schalten, schaltet die View über die Core-Routen (`PUT /api/v1/consumers/<id>/mode`, `POST /api/v1/devices/<id>/commands`). Ohne Freigabe antworten sie mit 403 `not-granted`.

### RPC

Worker und Core sprechen über RPC (JSON-Nachrichten). Das SDK kapselt die Methoden; die Tabelle hilft beim Lesen von Logs und beim Schreiben eines Sidecars (`runtime: "process"`, Nachrichten zeilenweise über stdio).

<!-- gen-docs:rpc -->

Anfragen des Addons an den Core (`ctx.*`):

| Name                   | Parameter                          | Ergebnis                 | Bedeutung                                                                                                                                                                                                                                                           |
| ---------------------- | ---------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kv.get`               | `key`                              | `value?`                 | Wert aus dem KV-Speicher des Addons lesen (`ctx.kv.get`)                                                                                                                                                                                                            |
| `kv.set`               | `key`, `value`                     | –                        | Wert schreiben, JSON, höchstens 1 MB je Addon (`ctx.kv.set`)                                                                                                                                                                                                        |
| `kv.delete`            | `key`                              | –                        | Wert löschen (`ctx.kv.delete`)                                                                                                                                                                                                                                      |
| `core.location`        | –                                  | `lat`, `lon`, `timezone` | Standort und Zeitzone aus den Systemeinstellungen (`ctx.location()`)                                                                                                                                                                                                |
| `history.query`        | `key`, `from`, `to`, `resolution`  | `resolution`, `series`   | Historie lesen, 15 min oder Tage, höchstens 31 Tage (`ctx.history.query`)                                                                                                                                                                                           |
| `history.import`       | `quarters?`, `days?`, `sessions?`  | `written`, `skipped`     | 15-Minuten-Energie, Tagesenergie und Sitzungen schreiben (`permissions.history: "write"`); vorhandene Zeilen bleiben, unvollständige Tage wachsen mit den neuen Viertelstunden, schon zur Hälfte aufgezeichnete Sitzungen werden ausgelassen (`ctx.history.import`) |
| `events.subscribe`     | `patterns`                         | –                        | Abo ersetzen: Namen, `präfix.*` oder `*` (`ctx.events.on`)                                                                                                                                                                                                          |
| `events.emit`          | `name`, `text`, `data?`, `assets?` | –                        | Eigenes Ereignis senden; der Core setzt `<addon-id>.` davor, `assets` = betroffene Geräte (`ctx.events.emit`)                                                                                                                                                       |
| `notifications.status` | `channels`                         | –                        | Dieses Addon stellt Benachrichtigungen zu und beachtet `notify`; `channels` = so viele Kanäle nehmen Meldungen der Geräte an (`ctx.notifications.status`)                                                                                                           |
| `i18n.translate`       | `lang`, `texts`                    | `texts`                  | Texte aller Namensräume in einer Sprache (`ctx.translate`)                                                                                                                                                                                                          |

Anfragen des Core an das Addon (von `defineAddon` beantwortet):

| Name                | Parameter                                             | Ergebnis                                                        | Bedeutung                                                                                                                                                                                                                                                                                                                                       |
| ------------------- | ----------------------------------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `http.request`      | `method`, `route`, `path`, `params`, `query`, `body?` | `status`, `body?`                                               | Anfrage an eine Route aus `routes`                                                                                                                                                                                                                                                                                                              |
| `stop`              | –                                                     | –                                                               | Geordnet beenden, bevor der Worker endet                                                                                                                                                                                                                                                                                                        |
| `device.configure`  | `id`, `type`, `config`, `provides`                    | –                                                               | Gerät anlegen bzw. neu anlegen und starten (auch nach einem Neustart); `provides` = was die Verbindung kann (`ctx.provides`)                                                                                                                                                                                                                    |
| `device.remove`     | `id`                                                  | –                                                               | Gerät stoppen und vergessen (gelöscht oder deaktiviert)                                                                                                                                                                                                                                                                                         |
| `device.command`    | `id`, `capability`, `name`, `args`                    | –                                                               | Befehl ausführen; der Core wartet auf den gemeldeten Zustand                                                                                                                                                                                                                                                                                    |
| `device.test`       | `type`, `config`, `provides`                          | `ok`, `message`, `details?`, `provides?`, `model?`, `identity?` | Konfiguration testen, ohne sie zu speichern; `provides` = die des Typs, das Ergebnis nennt in `provides` und `model`, was das Gerät kann, und in `identity` seine feste Kennung                                                                                                                                                                 |
| `discover.identify` | `name`, `type`, `host`, `addresses`, `port`, `txt`    | `device`                                                        | mDNS-Treffer prüfen (`null`: kein passendes Gerät); `type` kommt kleingeschrieben                                                                                                                                                                                                                                                               |
| `discover.scan`     | –                                                     | `devices`                                                       | Selbst im Netz suchen                                                                                                                                                                                                                                                                                                                           |
| `strategy.evaluate` | `strategy`, `image`, `targets`, `now`                 | `directives`                                                    | Vorgaben für die aktiven Zielknoten, jeden Zyklus, Timeout 2 s                                                                                                                                                                                                                                                                                  |
| `strategy.outlook`  | `strategy`, `target`, `image`, `now`                  | `slots`, `note`, `deadline?`, `storage?`                        | Optional: geplante Zeiten und Kurzinfo eines aktiven oder Entwurfs-Ziels in den nächsten 24 h für das Popup der Übersicht und die Vorschau des Gerätedetails, bei einem Speicher auch der geplante Ladestand (`storage`), auf Abruf, Timeout 2 s; rechnet aus `target.config`, ohne Zustand zu ändern; ohne `Strategy.outlook` `unknown-method` |

Ereignisse vom Addon an den Core:

| Name                 | Parameter                              | Bedeutung                                                                                                                                 |
| -------------------- | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `ready`              | `routes`                               | Addon gestartet, Routen gemeldet                                                                                                          |
| `log`                | `level`, `msg`, `fields?`              | Logzeile (`ctx.logger`), im Core mit `addon=<id>`                                                                                         |
| `fatal`              | `message`                              | Start gescheitert; das Addon endet                                                                                                        |
| `datapoints.publish` | `device`, `capability`, `values`, `ts` | Neue Werte einer Capability mit Zeitpunkt der Messung (`device.publish`)                                                                  |
| `device.status`      | `device`, `state`, `message`           | Gerät erreichbar (`ok`) oder nicht (`error`, Werte bekommen Qualität `error`)                                                             |
| `device.identity`    | `device`, `identity`                   | Feste Kennung des Geräts (`ctx.identity`, nur bei einer Änderung); weicht sie von der gespeicherten ab, sperrt der Core Werte und Befehle |

Ereignisse vom Core an das Addon:

| Name               | Parameter                                                     | Bedeutung                                                                                                                             |
| ------------------ | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `init`             | `id`, `version`, `dataDir`, `settings`, `logLevel`, `clock`   | Erste Nachricht nach dem Start: ID, Version, `dataDir`, Settings, Uhr                                                                 |
| `settings.changed` | `values`                                                      | Settings wurden gespeichert                                                                                                           |
| `upload.received`  | `path`, `name`, `size`                                        | Datei liegt unter `dataDir/uploads`                                                                                                   |
| `clock.sync`       | `now`, `timeScale`                                            | Aktuelle Zeit der Core-Uhr (auch im Zeitraffer)                                                                                       |
| `event`            | `event`, `source`, `ts`, `text`, `data`, `assets?`, `notify?` | Ereignis passend zum Abo; `assets` = betroffene Geräte, `notify` = Entscheidung nach deren Regeln (fehlt bei allgemeinen Ereignissen) |
| `log.level`        | `level`                                                       | Log-Level des Cores geändert (`info`/`debug`); `ctx.logger.debug` folgt ihm ab diesem SDK                                             |

<!-- /gen-docs:rpc -->

Ereignisse des Core für `ctx.events.on`:

| Ereignis                           | Anlass                                                                                                                                                | `data`                                                                                 |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `consumer.started`                 | Ein Verbraucher arbeitet seit 1 min (Leistung über der Schwelle bzw. Wallbox lädt); ohne Messung sofort beim Einschalten                              | `consumer` (ID des Geräts), `name`, `start`; `end`, `minutes` und `energy` sind `null` |
| `consumer.finished`                | Ein Verbraucher ist fertig: Leistung 5 min höchstens so hoch wie die Schwelle bzw. Auto 5 min voll (je Gerät änderbar); ohne Messung beim Ausschalten | `consumer`, `name`, `start`, `end`, `minutes`, `energy` in Wh (`null` ohne Messung)    |
| `session.started`, `session.ended` | Gerät ein- bzw. ausgeschaltet, Auto an- bzw. abgesteckt                                                                                               | `session`, `consumer`, `name`, `kind`, `start`, `end`, `energy`, `solar`, `cost`       |
| `device.unreachable`               | Verbindung seit 10 min nicht erreichbar                                                                                                               | `device` (ID der Verbindung), `name`, `addon`, `minutes`, `message`                    |
| `control.paused`                   | Regelung seit 60 s ohne Netzwert                                                                                                                      | `device` (Name), `age`                                                                 |
| `update.available`                 | Neue Version von voltgate                                                                                                                             | `version`                                                                              |
| `addon.failed`                     | Addon ausgefallen                                                                                                                                     | `addon`, `error`                                                                       |

`consumer.*` (ab Plattform-API `1.0.0-beta.73`) meldet die Arbeit eines Geräts, `session.*` seinen Schaltzustand: Eine Waschmaschine ist fertig, obwohl ihre Steckdose eingeschaltet bleibt, und nur `consumer.finished` sagt das. Reine Messgeräte senden nur `consumer.*`. `consumer.finished` bleibt aus, wenn das Auto vorher abgesteckt wird.

Betrifft ein eigenes Ereignis bestimmte Geräte, gib ihre IDs mit (ab Plattform-API `1.0.0-beta.74`): `ctx.events.emit("filter.dirty", { key: "my-addon.event.dirty" }, {}, { assets: ["waschmaschine"] })`. Unbekannte IDs lässt der Core weg.

### Meldungen zustellen

Ab Plattform-API `1.0.0-beta.74` stellt der Nutzer im Gerätedetail ein, welche Meldungen eines Geräts er nie, nur einmal oder immer bekommt. Der Core wertet diese Regeln beim Senden aus; ein Zustell-Addon (z. B. für einen Messenger) braucht keine eigenen Schalter je Gerät. Jedes Ereignis trägt dafür zwei optionale Felder:

| Feld     | Bedeutung                                                                                                                                           |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `assets` | IDs der betroffenen Geräte                                                                                                                          |
| `notify` | `true`: zustellen. `false`: nicht zustellen. Fehlt das Feld, ist es ein allgemeines Ereignis (z. B. `update.available`), und dein Addon entscheidet |

```ts
export default defineAddon({
  async start(ctx) {
    ctx.events.on("*", (event) => {
      if (event.notify === true) void deliver(ctx, event);
    });
    await ctx.notifications.status(1); // so viele Kanäle nehmen Meldungen der Geräte an
  },
});
```

`ctx.notifications.status(channels)` sagt dem Core, dass dein Addon `notify` beachtet. Ruf es nach dem Start auf und wieder, sobald sich die Zahl der Kanäle ändert. Ohne Aufruf zeigt das Gerätedetail den Hinweis, dass ein Addon fehlt, bei `0`, dass kein Kanal Meldungen annimmt. Ab einem Kanal gilt „Nur einmal“ mit dem Senden des Ereignisses als verbraucht: Kommt die Nachricht nicht gleich an, muss dein Addon sie aufheben und erneut senden. Die Angabe entfällt, sobald das Addon nicht mehr läuft.

Im Worker-Harness stehen alle Angaben in `harness.reportedChannels`, `harness.deliver(event)` nimmt `assets` und `notify`.

## Referenz: ViewContext

Jede View bekommt die Property `ctx` (`ViewContext` aus `@voltgate/sdk/view`):

| Eigenschaft                          | Zweck                                                                                                                                                                         |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `addon`                              | `{id, settings}` des eigenen Addons, ohne Secrets                                                                                                                             |
| `subscribe(topic, filter, callback)` | WebSocket-Thema abonnieren (`site.live`, `datapoints`, …); zuerst kommt der Snapshot. Liefert die Abmeldung                                                                   |
| `api(path, init?)`                   | `/api/v1/…` direkt, sonst eine eigene Route (`status` → `/api/v1/addons/<id>/routes/status`); `init.upload` sendet eine Datei (z. B. an `/api/v1/addons/<id>/uploads?name=…`) |
| `navigate(path)`                     | Navigation der Shell, z. B. `/history`, `/devices`, `/devices/<id>` oder `/a/<addon-id>`                                                                                      |
| `t(key, params?)`                    | Übersetzung in die Sprache der Shell                                                                                                                                          |
| `locale()`, `theme()`                | Sprache und Darstellung (`light`, `dark`)                                                                                                                                     |
| `onEnvChange(callback)`              | Sprache oder Darstellung haben sich geändert                                                                                                                                  |
| `timezone()`                         | Zeitzone der Anlage (IANA, z. B. `Europe/Berlin`) für Tage und Uhrzeiten                                                                                                      |
| `houseName()`                        | Name des Hauses aus „Haus › Standort“, `null` ohne Namen (ab Plattform-API `1.0.0-beta.28`)                                                                                   |
| `session()`                          | Sitzung (`SessionInfo`): `scope`, `user` (`null` bei Token oder ohne Anmeldung), `switchable` (`"all"` oder die freigegebenen Geräte) (ab `1.0.0-beta.32`)                    |
| `canSwitch(assetId)`                 | Darf die Sitzung das Gerät schalten? Nur mit „Schalten erlauben“ und Freigabe bzw. als Admin; unbekannte Geräte `false` (ab `1.0.0-beta.32`)                                  |
| `canSetTarget(nodeId)`               | Darf die Sitzung das Strategie-Ziel des Knotens ändern? Admin immer, User nach `canSwitch`, Tokens nie (ab `1.0.0-beta.32`)                                                   |

Das Thema `control` liefert je Zyklus die `ControlSummary`; `limits` nennt darin für den Netzanschluss und jeden Stromkreis mit Grenze die Last (`w`, `a`, `currents` L1–L3 aus `meter.power@1`, sonst `null`) und ob die Grenze gekürzt oder ein Einschalten verhindert hat (`limiting`), ohne Netzwert und in der Pause eine leere Liste (ab Plattform-API `1.0.0-beta.29`).

Favoriten: `GET /api/v1/favorites` liefert `{assets, owner}`, die Geräte-IDs in der Reihenfolge des Setzens. `owner` ist `session` für den angemeldeten Benutzer und `admin`, wenn ohne Sitzung (Lesen ohne Anmeldung, Token) die Favoriten des ältesten Admins geliefert werden. `PUT` bzw. `DELETE /api/v1/favorites/<asset-id>` setzt bzw. löscht einen Favoriten und braucht eine Sitzung (sonst 403 `forbidden`; Dienste 422 `function-invalid`). Nach jeder Änderung meldet das Thema `favorites` `{user}` (ohne Inhalt, im Snapshot `user: null`); lade die Liste dann neu (ab Plattform-API `1.0.0-beta.33`).

Für Tage und Uhrzeiten in der Zeitzone der Anlage exportiert `@voltgate/sdk/view` `dayOf`, `startOfDay`, `endOfDay`, `addDays` und `timeOfDay` (z. B. `timeOfDay(live.ts, ctx.timezone())`), dazu `slotEnergy` und `sumSlots` für Prognosen und Preise. Summen aus `site.live` liefern `liveTotal(nodes, type)`, `liveConsumption(nodes)` und `liveSoc(nodes)` als `{value, quality}` mit der schlechtesten Qualität der Teile, `null` ohne vollständige Werte (ab Plattform-API `1.0.0-beta.70`, siehe [capabilities.md](capabilities.md#qualität)). `energyRatios({consumption, gridImport, pv, gridExport})` rechnet aus Energiemengen in Wh `autarky` und `selfConsumption` (0–1, `null` ohne Verbrauch bzw. PV) wie der Core (ab Plattform-API `1.0.0-beta.75`). Zeig den Wert bei `stale` und `error` mit einem Hinweis, z. B. über `warning` von `voltgate-kpi`. `slotAt(slots, ts)` liefert den Slot zu einem Zeitpunkt, sonst `undefined`; jeder Slot mit `start` und `end` passt, auch die aus `tariff.prices@1`. `controlledConsumers(consumers)` liefert die geregelten Verbraucher aus dem Thema `consumers` nach Priorität, ohne nur gemessene (beide in `@voltgate/sdk/view` ab Plattform-API `1.0.0-beta.72`). `sunTimes(day, lat, lon, timezone)` liefert Sonnenauf- und -untergang eines Tages als `{sunrise, sunset}` in ms (Rechnung nach dem Solar Calculator der NOAA, etwa eine Minute genau), bei Polartag oder Polarnacht `null`; die Funktion gibt es auch in `@voltgate/sdk/worker` und `@voltgate/sdk`, im Worker mit Breite und Länge aus `ctx.location()`. Mit `iconParts(name)` aus `@voltgate/ui` zeichnest du ein Icon in einem eigenen SVG.

Zeige Schalter und Formulare nur, wenn `ctx.canSwitch` bzw. `ctx.canSetTarget` es erlaubt, statt die Stufe selbst zu prüfen. Dieselbe Regel gibt es als reine Funktionen `canSwitch(session, asset)`, `canSetTarget(session, nodeId, asset)` und `grantable(fn, provides)` aus `@voltgate/sdk` und `@voltgate/sdk/view`; der Core prüft danach. Wer einen `ViewContext` in Tests selbst baut, braucht die drei neuen Methoden; `createViewContext` aus dem View-Harness hat sie.

`LiveController` abonniert ein Thema, solange das Element eingehängt ist, und rendert bei jedem Ereignis neu. Das Thema `datapoints` schickt nach dem Snapshot nur Änderungen; `mergeDatapoints` aus `@voltgate/sdk/view` führt sie als `reduce` zu einer Liste zusammen (`new LiveController<DatapointEntry[]>(this, { topic: "datapoints", filter: { capability }, ctx: () => this.ctx, reduce: mergeDatapoints })`, ab Plattform-API `1.0.0-beta.72`). `apiErrorText(ctx.t, err)` macht aus einem API-Fehler einen lesbaren Text: die Übersetzung von `core.error.<code>`, in die `details` eingesetzt werden. Für eigene Codes deines Addons gibt es dort keine Übersetzung; dann erscheint `message`. Für Formulare, Diagramme und Schalter gibt es Komponenten in `@voltgate/ui` (`voltgate-form`, `voltgate-chart`, `voltgate-mode-switch`, `voltgate-banner`), die nur die Theme-Tokens verwenden.

### Bausteine aus `@voltgate/ui`

Nutze die Bausteine, bevor du eigene baust (→ ADR-031). Sie sehen in der Shell und in deinem Addon gleich aus und folgen hell und dunkel dem Theme.

| Element                    | Wichtige Eigenschaften                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `voltgate-page-header`     | `heading`, `subtitle`, `back-href`/`back-label` (Brotkrume), `theme`; Slots `actions` und `tabs`; Ereignis `voltgate-theme-toggle`                                                                                                                                                                                                                                                                                                                                                                                                        |
| `voltgate-tabs`            | `tabs` (`{href, label, active}`), `label`; Reiter als Links mit `aria-current="page"`                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `voltgate-avatar`          | `initials` (sonst Icon `user`), `size` (Standard 32), `tone` (Farb-Token, Standard `primary`)                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `voltgate-kpi`             | `icon`, `tone` (Farb-Token), `label`, `value`, `note`, `warning` (Hinweis wie „veraltet“ statt `note`, Wert gedämpft); `variant="strip"` für die mobile Kennzahlen-Leiste                                                                                                                                                                                                                                                                                                                                                                 |
| `voltgate-device-row`      | `fn` (`grid`, `producer`, `storage`, `consumer`, `measurement`, `service`), `icon`, `name`, `status`, `power`; Slot `control`                                                                                                                                                                                                                                                                                                                                                                                                             |
| `voltgate-dialog`          | `open`, `heading`, `width` (Standard 640); Slot `actions`, im Kopf die Slots `icon` (links), `subheading` (Zeile unter dem Titel) und `status` (vor „Schließen“, mobil darunter); mobil als Sheet, mit `full` über die ganze Höhe; Ereignis `voltgate-close`                                                                                                                                                                                                                                                                              |
| `voltgate-card`            | `heading`; Slot `actions` rechts im Kopf, Inhalt im Standard-Slot                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `voltgate-button`          | `variant` (`primary`, `secondary`, `danger`, `link`), `size="sm"`, `icon` (Name eines Icons), `type="submit"`, `href` (Link im Stil der Schaltfläche), `collapse` (mit `icon`: unter 900 px nur das Icon), `pressed` (`"true"`/`"false"`: Umschalter mit `aria-pressed`); Slot `icon` für ein eigenes Symbol vor dem Text, z. B. `voltgate-star` (ab `1.0.0-beta.79`)                                                                                                                                                                     |
| `voltgate-badge`           | `variant` (`neutral`, `info`, `success`, `warning`, `danger`, `consumer`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `voltgate-banner`          | `variant` (`info`, `warning`, `danger`); Slots `icon` und `actions`                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `voltgate-checkbox`        | Kästchen mit `role="checkbox"`: `checked`, `indeterminate` (`aria-checked="mixed"`, ein Klick setzt es auf an), `disabled`; Beschriftung im Standard-Slot, Leertaste schaltet; Ereignis `voltgate-change` mit `{checked}`                                                                                                                                                                                                                                                                                                                 |
| `voltgate-strategy-target` | Ziel einer Strategie an einem Knoten: `ctx`, `strategy` (`<addon>/<id>`), `node`, `heading`; Kurzinfo im Standard-Slot. Mit `readonly` nur Kurzinfo und Hinweis mit Schloss (z. B. `?readonly=${!ctx.canSetTarget(node)}`)                                                                                                                                                                                                                                                                                                                |
| `voltgate-star`            | Stern für Favoriten: `pressed` (gefüllt in `pv`), `label` (Name für Screenreader), `size` (Standard 16); als Knopf mit `aria-pressed`, ein Klick erreicht umgebende Zeilen nicht; Ereignis `voltgate-change` mit `{pressed}`. Mit `static` nur das Symbol                                                                                                                                                                                                                                                                                 |
| `voltgate-toggle`          | Schalter mit `role="switch"`: `checked`, `disabled`, `label` (Name für Screenreader); Ereignis `voltgate-change` mit `{checked}`                                                                                                                                                                                                                                                                                                                                                                                                          |
| `voltgate-mode-switch`     | `options` (mit `tone` je Option), `value`, `label`, `size="sm"` für Zeilen, `compact` (Pille, Auswahl als Sheet); Ereignis `voltgate-change` mit `{value}`                                                                                                                                                                                                                                                                                                                                                                                |
| `voltgate-icon`            | `name`, `size` (Standard 20), `stroke` (Standard 2); Strich-Icon im 24er-Raster in `currentColor`, die Namen stehen in `ICON_NAMES`                                                                                                                                                                                                                                                                                                                                                                                                       |
| `voltgate-form`            | Formular aus einem Settings-Schema; ja/nein-Felder erscheinen als Schalter, `nodeRef` mit `multiple` als Pillen mit Menü; mit `readonly` alle Felder gesperrt (ab `1.0.0-beta.59`)                                                                                                                                                                                                                                                                                                                                                        |
| `voltgate-chip`            | Filter oder Reihe: `selected`, `color` (Farb-Token: Rand und Text in der Farbe); `role="button"` mit `aria-pressed`, auf Klick reagierst du selbst                                                                                                                                                                                                                                                                                                                                                                                        |
| `voltgate-more-menu`       | Knopf „+9 weitere“ hinter Pillen mit einem Menü der übrigen Einträge: `entries` (`{value, label, color, detail}`, `color` und `detail` optional), `label` (Text des Knopfs), `heading` (Überschrift des Menüs); das Menü liegt am nächsten Vorfahren mit `position: relative`; Ereignis `voltgate-change` mit `{value}` (ab `1.0.0-beta.79`)                                                                                                                                                                                              |
| `voltgate-search`          | Suchfeld mit Lupe: `value`, `placeholder`, `label` (`aria-label`); das `input`-Ereignis des Felds kommt durch                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `voltgate-chart`           | `timestamps`, `series` (`label`, `values`, `color`, `axis: "percent"` für die Achse 0–100 % rechts, `dash`, `fill` für eine Fläche), `unit`, `height`. Ab `1.0.0-beta.75`: `timezone` (IANA-Zeitzone der Zeitachse, sonst die des Browsers) und `describe` (Werte ablesen, siehe unten) mit `label` (Name für Screenreader) und `step` (Werte je Pfeiltaste, Standard 1) und `range` (gewählter Zeitraum `{from, to}` in ms oder `null`); `hint` und `reserve` für schmale Fenster (siehe unten); Ereignis `voltgate-range` mit `{range}` |
| `voltgate-readout`         | Karte mit den Werten am Zeiger: `readout` (`{title, rows, note}`, Zeilen `{label, value, color, mark}` mit `mark` `line`, `dash` oder `box`), `x` (Lage des Zeigers in px), `start` (linker Rand eines Zeitraums), `width` (Breite der Zeichenfläche); die Lage der Zeichenfläche setzt du mit `left` und `top` im `style`, das Elternelement ist `position: relative`. Unter 760 px stehen die Werte im Fluss: `hint` und `reserve` (siehe unten) (ab `1.0.0-beta.75`)                                                                   |
| `voltgate-stepper`         | Zähler „− n +“ (`role="spinbutton"`): `value`, `min`, `max`, `label`; Pfeiltasten, Pos1 und Ende; Ereignis `voltgate-change` mit `{value}`                                                                                                                                                                                                                                                                                                                                                                                                |
| `voltgate-icon-picker`     | Symbolauswahl als Radiogruppe: `options` (`{value, label}` mit Icon-Namen als `value`), `value`, `label`; Ereignis `voltgate-change` mit `{value}`                                                                                                                                                                                                                                                                                                                                                                                        |
| `voltgate-phase-bars`      | Auslastung einer Grenze: `currents` (L1–L3, sonst `null`), `max`, `a` (höchste Phase ohne `currents`), `label`; über 85 % in `danger`                                                                                                                                                                                                                                                                                                                                                                                                     |
| `voltgate-outlook-chart`   | Vorschau über 24 h in Viertelstunden: `bars` (`OutlookBar[]`: `start`, `time`, `owner` = Index in `labels`, `price`, `pv`, `saved`), `labels`, `deadline`, `muted`, `locale`; Tooltip per Zeiger und Pfeiltasten (ab `1.0.0-beta.59`)                                                                                                                                                                                                                                                                                                     |
| `voltgate-lock-note`       | Hinweis mit Schloss: `heading` (fetter Anfang), Text im Standard-Slot                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `voltgate-option-tiles`    | Auswahl als Kacheln (Radiogruppe): `options` (`{value, label, icon, color, disabled}`), `value`, `label`; gesperrte Kacheln überspringen die Pfeiltasten; Ereignis `voltgate-change` mit `{value}`                                                                                                                                                                                                                                                                                                                                        |
| `voltgate-steps`           | Schrittanzeige: `steps` (Beschriftungen), `current` (Index ab 0, `aria-current="step"`), `label`                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `voltgate-bar-list`        | Waagrechte Balken mit Name und Wert: `items` (`{label, value, unit}`), `color` (Farb-Token, Standard `consumer`), `locale`, `decimals`, `label`                                                                                                                                                                                                                                                                                                                                                                                           |

Mit `describe` liest der Nutzer Werte in `voltgate-chart` ab, per Maus und mit den Pfeiltasten, und wählt mit Ziehen oder Umschalt+Pfeiltasten einen Zeitraum (ab `1.0.0-beta.75`). Die Funktion bekommt die Auswahl (`{kind: "point", index}` oder `{kind: "range", from, to}`, alles Index in `timestamps`) und liefert den Inhalt der Karte oder `null`. Halte sie als festes Feld, nicht als neue Funktion je `render`:

```ts
private readonly describe = (selection: ChartSelection): Readout | null => {
  if (selection.kind === "range") return this.sumOf(selection.from, selection.to);
  const { number, unit } = formatValue(this.watts[selection.index], "W", this.ctx.locale());
  return {
    title: timeOfDay(this.timestamps[selection.index], this.ctx.timezone()),
    rows: [{ label: "PV", value: `${number} ${unit}`, color: "pv", mark: "line" }],
  };
};
```

Ein Zeitraum bleibt stehen, bis der Nutzer klickt, Esc drückt oder einen neuen zieht. Das Diagramm merkt ihn sich als Zeitpunkte, auch wenn sich `timestamps` ändert. Baust du es zwischendurch ab oder soll er bei neuem Inhalt wegfallen, halte ihn selbst: `.range=${this.range}` und `@voltgate-range=${(e) => (this.range = e.detail.range)}`.

Für ein eigenes Diagramm bringt `RangePointerController` dieselbe Bedienung mit (ab `1.0.0-beta.75`): `new RangePointerController(this, { target, count, indexAt, step, onChange })`. `target()` liefert das Element, das Zeiger und Tasten empfängt, `count()` die Anzahl der Werte und `indexAt(clientX)` den Index an der Stelle. Die Auswahl liest du in `render` mit `selectionOf(controller.state)`, `readoutText(readout)` macht aus der Karte den Text für `aria-valuetext`. Setze `voltgate-readout` im DOM vor die Zeichenfläche, damit die Werte auf schmalen Fenstern darüber stehen.

Mit dem Finger liest Wischen oder Tippen die Werte ab, 0,4 s halten und dann ziehen wählt einen Zeitraum, senkrechtes Wischen scrollt die Seite. Unter 760 px Fensterbreite schwebt die Karte nicht, ihre Werte stehen zweispaltig fest über der Kurve. Dafür gibt es zwei Angaben, bei `voltgate-chart` und `voltgate-readout` gleich: `hint` ist der Text ohne Auswahl, z. B. zur Bedienung, `reserve` die höchste Zahl an Zeilen, die `describe` liefern kann. Damit bleibt die Höhe beim Berühren gleich.

Tabellen bekommen ihr Aussehen über `tableStyles` aus `@voltgate/ui` in den `styles` deines Elements: `<table class="table">`, Gruppenzeilen `<tr class="grp">`, Zahlen in `.num` (rechtsbündig), fette Zellen in `.strong`, breite Tabellen in `<div class="table-wrap">`.

Tokens sind CSS-Variablen `--voltgate-<gruppe>-<name>`:

- Farben (`color-*`): `bg`, `surface`, `surface-sunken`, `border`, `divider`, `text`, `muted`, `placeholder`, `primary`, `on-primary`, `tint-primary`, `focus-ring`, `success`/`warning`/`danger` mit `-subtle` für getönte Flächen, `info-bg`/`info-border`, `warning-bg`/`warning-border`, `danger-border`, `note-bg`, `neutral-subtle`, `neutral-strong`, `control-off`, `checkbox-border`, `disabled-text`, `overlay` und die Energiefarben `pv`, `grid`, `battery`, `home`, `consumer` (mit `consumer-subtle`), dazu `strategy-1` bis `strategy-4` (je mit `-subtle`) für Strategien in ihrer Reihenfolge (ab `1.0.0-beta.59`)
- Abstände `space-1` bis `space-6` (4–32 px), für dichte Listen und Tabellen die Zwischenstufen `space-0-5` (2 px), `space-1-5` (6 px) und `space-2-5` (10 px). Die Zwischenstufen gibt es ab voltgate 0.28, gib für ältere Versionen einen Ersatzwert an: `var(--voltgate-space-1-5, 6px)`
- Layoutmaße `layout-gap`, `layout-page-x`, `layout-column` (400 px, schmale Kartenspalte), `layout-touch` (40 px Mindesthöhe für Touch-Ziele)
- Radien `radius-xs`, `-sm`, `-control`, `-md` (Karten), `-modal`, `-lg`, `-full`
- Schrift `font-family`, `font-family-mono`, Stufen `font-size-caption` (11 px) bis `font-size-title` (24 px) und `size-sm`, `-md`, `-lg`, `-xl`, Gewichte `font-weight-normal`, `-bold` (600), `-heavy` (700)

Seiten (`page`) wählen ihr Symbol in der Navigation mit `views[].icon` aus denselben Namen wie `voltgate-icon` (`VIEW_ICON_NAMES` in `@voltgate/sdk/schema`). Ein Manifest mit den neuen Namen braucht `engines.voltgate` ab `1.0.0-beta.21`; ältere voltgate-Versionen lehnen es ab. Die alten Namen `home`, `list`, `chart`, `tree`, `bolt` und `star` gelten weiter.

## Tutorial: Gerät (`device`)

Ziel: Eine Steckdose mit HTTP-API meldet ihren Zustand und ihre Leistung und lässt sich schalten.

1. Projekt anlegen: `npx @voltgate/create-addon my-plug --template device`.
2. `voltgate-addon.json`: Der Gerätetyp `my-plug-switch` liefert `switch@1` und `meter.power@1` und hat die Config-Felder `host` und `port`.
3. `src/client.ts`: Passe `status()` und `switch(on)` an die API deines Geräts an. Setze Timeouts (`AbortSignal.timeout`), damit ein hängendes Gerät den Worker nicht blockiert.
4. `src/device.ts`: `polledDevice` fragt alle 5 s ab und meldet Fehler automatisch über `ctx.status("error", …)`. Der Befehl `set` schaltet und fragt sofort neu ab, denn der Core wartet auf den gemeldeten Zustand (`confirms` in `switch@1`).
5. `test/fake-device.ts` ist ein HTTP-Fake des Geräts. `test/device.test.ts` startet das Addon im Worker-Harness gegen den Fake: Werte, Befehl, Ausfall und Verbindungstest.
6. `npm run fake` startet den Fake unter `127.0.0.1:8099`, `npm run dev` den Core. Öffne Geräte → „Gerät hinzufügen“, wähle unter „Hersteller“ dein Addon, trage diese Adresse ein und gehe mit „Weiter“ (Verbindungstest) zu „Einordnen“: als Verbraucher mit „Schalten erlauben“. Im Gerätedetail schaltest du es über den Modus oder unter „Technik“ → „Befehle senden (Test)“; die gemeldeten Werte stehen dort unter „Messwerte“.

Hat dein Gerät mDNS, trage den Service-Typ unter `discovery.mdns` ein und erkenne es in `discover.identify`; dann erscheint es unter „Gefunden im Netzwerk“ (Banner über der Geräteliste und Schritt 1 von „Gerät hinzufügen“). Der Core vergleicht Typen ohne Rücksicht auf Groß- und Kleinschreibung, `service.type` kommt kleingeschrieben an (aus `_go-e_go-eCharger._tcp` wird `_go-e_go-echarger._tcp`); verlass dich in `identify` nicht auf die Schreibweise. Lege das Gerät mit der IP aus `service.addresses[0]` als `config.host` an (nicht mit dem mDNS-Hostnamen): Daran erkennt voltgate angelegte Geräte und blendet sie aus.

Kündigt dein Gerät kein mDNS an, such selbst: `"discovery": { "scan": true }` im Manifest und `discover.scan` im Worker. Der Core ruft es bei jeder Suche (beim Start, alle 10 min und bei „Suchen“) und wartet höchstens 30 s Uhr-Zeit, im Zeitraffer mindestens 10 s echte Zeit. Rechne eigene Wartezeiten deshalb in echte Zeit um, sonst endet dein Scan im Zeitraffer zu früh oder zu spät. Fange Fehler selbst ab und liefere dann eine leere Liste. Ein vollständiges Beispiel mit UDP-Broadcast ist das Tapo-Addon (`addons/tapo/src/discover.ts` in `voltgate-addons`).

```ts
discover: {
  async scan(ctx) {
    // 4 s echte Zeit: im Zeitraffer (timeScale 60) sind das 240 s Uhr-Zeit
    const wait = (realMs: number) =>
      new Promise((resolve) => ctx.clock.setTimeout(resolve, realMs * ctx.clock.timeScale));
    const answers = await probeMyDevices(wait); // eigene Suche, z. B. per UDP
    return answers.map((a) => ({ type: "my-plug-switch", name: a.model, host: a.ip, config: { host: a.ip } }));
  },
},
```

### Kennung des Geräts

Melde eine feste Kennung des Geräts, damit voltgate merkt, wenn unter der Adresse einer Verbindung ein anderes Gerät antwortet (etwa nach einer neu vergebenen IP). Gut sind die MAC-Adresse in einer festen Schreibweise (z. B. Kleinbuchstaben ohne Trenner) oder die Seriennummer, höchstens 80 Zeichen. Nicht geeignet sind Name, Hostname oder IP: Die ändern sich, ohne dass das Gerät wechselt.

- Im Verbindungstest liefert `test()` sie als `identity` im `TestResult`. Speichert der Nutzer danach, gilt sie als bestätigt.
- Im Betrieb meldest du sie mit `ctx.identity(value)`, am besten bei jeder erfolgreichen Abfrage. Das SDK schickt sie nur bei einer Änderung an den Core. Im Verbindungstest und in `createTestDeviceContext` (Feld `identities`) ist der Aufruf ohne Wirkung; im Worker-Harness steht sie unter `device.identities`.
- Hat die Verbindung noch keine Kennung (angelegt vor der Plattform-API `1.0.0-beta.50` oder mit einem Addon ohne Kennung), übernimmt der Core die erste Meldung vorläufig; die Karte „Verbindung“ (unter „Technik“) bietet dann „Verbindung testen“ zum Bestätigen an.
- Weicht die gemeldete Kennung von der gespeicherten ab, gelten die Werte der Verbindung als `error`, die Regelung schaltet sie nicht, und Befehle enden mit 409 `device-identity-mismatch`. Das hebt erst eine wieder passende Meldung auf oder ein neuer Verbindungstest, den der Nutzer speichert. Ein späteres `ctx.status("ok")` genügt nicht.

Ändert der Nutzer die Config ohne neuen Test, löscht der Core die Kennung; die nächste Meldung wird wieder vorläufig übernommen.

## Tutorial: Strategie (`strategy`)

Ziel: Ein Verbraucher läuft jeden Tag zwischen zwei Uhrzeiten, z. B. ein Boiler nachts.

1. Projekt anlegen: `npx @voltgate/create-addon my-window --template strategy`.
2. `voltgate-addon.json`: Die Strategie `window` wirkt auf `consumer` und hat je Ziel die Config `from` und `to` (Standard 22:00–06:00).
3. `src/window.ts`: `evaluate(image, targets, now)` läuft in jedem Zyklus. `image` ist das schreibgeschützte Abbild (Zeitzone, Knoten, Leistungen, Preise, Prognose), `targets` sind die Knoten, für die der Nutzer die Strategie aktiviert hat, mit ihrer Config. Die Funktion liefert eine `force-on`-Vorgabe bis zum Ende des Fensters.
4. Halte `evaluate` schnell und ohne Netzwerkzugriff: Daten von außen holst du vorher (Timer in `start`) und legst sie im KV ab.
5. `test/window.test.ts` prüft mit `testStrategyImage` und dem Harness Uhrzeiten über Mitternacht und die Config.
6. In `npm run dev` aktivierst du das Addon, öffnest einen Verbraucher (z. B. „steckdose“) klappst in der Karte „Strategien“ die Zeile deiner Strategie auf, stellst die Uhrzeiten ein, schaltest sie ein und klickst „Übernehmen“. Die Begründung erscheint am Verbraucher.

### Geplante Zeiten zeigen (`outlook`, optional)

Klickt jemand in „Favoriten & Aktiv“ der Übersicht auf den Namen eines Verbrauchers bzw. Speichers, erklärt ein Popup das Verhalten im Modus Smart. Je Strategie mit aktivem Ziel auf dem Gerät steht dort eine Zeitleiste über die nächsten 24 h und darüber „Nächster Lauf: heute 23:15 · Strompreis“. Die Zeiten liefert deine Strategie mit der optionalen Methode `outlook` (ab Plattform-API `1.0.0-beta.53`):

```ts
const window: Strategy = {
  evaluate(image, targets, now) {
    /* … */
  },
  outlook(target, image, now) {
    const { start, end } = nextWindow(target.config, now, image.timezone);
    return {
      slots: [{ start, end, kind: "force-on" }],
      note: { key: "my-window.outlook.window", params: { from: "22:00", to: "06:00" } },
    };
  },
};
```

- Aufruf nur auf Abruf, nie im Regelzyklus: für das Popup höchstens alle 30 s je Gerät, für die Vorschau „Nächste 24 h“ im Gerätedetail bei jeder Änderung eines Entwurfs (ohne Cache). `target` ist das Ziel mit seiner Config, `image` das Abbild des letzten Zyklus, `now` die aktuelle Zeit.
- **Rechne aus `target.config`.** Die Vorschau ruft `outlook` mit noch nicht gespeicherten Entwürfen auf und für Strategien, die sonst auf dem Gerät nicht aktiv sind; ein Ergebnis aus dem letzten Zyklus zeigt dort die alte Einstellung. Den Laufzustand (z. B. bisher geladene Energie, Laufzeit im Fenster) darfst du lesen, aber nicht ändern: `outlook` ändert keinen Zustand deiner Planung. Caches wie ein geladenes Verbrauchsprofil (`LoadProfile`) sind erlaubt.
- Ohne „Schalten erlauben“ steht der Verbraucher im echten Abbild als `meter`. Für die Vorschau bekommt deine Strategie dann eine Kopie, in der er so steht, wie er mit Erlaubnis stünde (Art `switch` bzw. `charger`, bei Wallboxen mit `charger`); diese Kopie erreicht nie `evaluate`.
- `deadline` (optional, ab Plattform-API `1.0.0-beta.59`): Zeitpunkt in ms, bis zu dem die Strategie ihr Ziel erreichen will, z. B. „Fertig bis“. Die Vorschau markiert ihn. Ältere Cores lehnen das Feld ab (`additionalProperties: false`); wer es liefert, hebt `engines.voltgate` auf `>=1.0.0-beta.59`.
- `storage` (optional, ab Plattform-API `1.0.0-beta.80`, nur für Ziele vom Typ `storage`): der geplante Ladestand mit den Kennzahlen deines Plans. Das Popup zeichnet daraus eine Kurve mit Überschrift und vier Werten. Ältere Cores lehnen das Feld ab; wer es liefert, hebt `engines.voltgate` auf `>=1.0.0-beta.80`. Ohne das Feld zeigt das Popup wie bisher die Zeitleiste.

  ```ts
  return {
    slots: [{ start: night, end: morning, kind: "battery-mode", value: "charge" }],
    note: { key: "my-battery.outlook.charge" },
    storage: {
      // 2 bis 200 Punkte ab jetzt bis zum Ende des Plans, dazwischen verläuft der Ladestand gerade
      soc: [
        { ts: now, value: 85 },
        { ts: night, value: 24 },
        { ts: morning, value: 43 },
        { ts: now + 24 * 3_600_000, value: 19 },
      ],
      reserveSoc: 10,
      chargePowerW: 4000,
      // Für die nächsten 24 h bzw. bis zum Ende des Plans, wenn er früher endet
      gridWh: 2200,
      demandWh: 12_400,
      pvWh: 5200,
      targetSoc: 43, // nach dem letzten Netzladen, ohne Netzladen null
      holdMs: 0,
      nextChargeAt: night, // auch nach den 24 h; ohne geplantes Netzladen null
    },
  };
  ```

  Der Core sortiert die Punkte, schneidet sie auf die nächsten 24 h und verwirft eine Kurve mit weniger als zwei Punkten. Die Kennzahlen gibt er unverändert weiter.

- `slots` im Format der Vorgaben: `kind` `force-on`, `min-power` (mit `value` in W), `force-off` oder `battery-mode` (mit `value` `charge`, `hold` oder `normal`). Der Core schneidet auf die nächsten 24 h, sortiert und legt gleichartige, aneinanderstoßende Slots zusammen; du kannst also Viertelstunden einzeln liefern. Höchstens 500 Slots.
- `note` ist die Kurzinfo unter dem Namen der Strategie im Popup und im Gerätedetail (Schlüssel im Namensraum deines Addons): eine knappe Zusammenfassung der Einstellung samt erwartetem Ergebnis, z. B. „20 kWh bis 07:00 · erwartet 12 kWh PV, 8 kWh Netz“ oder „An ab 90 % Ladestand“. `null` als Rückgabe heißt: nichts geplant.
- Fehlt `outlook`, zeigt das Popup „Kein Zeitplan“. Antwortet die Methode nicht in 2 s, wirft sie oder liefert sie etwas außerhalb des Schemas, steht dort „Ausblick gerade nicht verfügbar“, und der Core loggt höchstens einmal je Minute `strategy outlook failed`.
- Der Ausblick ist eine Erklärung, keine Zusage: Was tatsächlich geschaltet wird, entscheidet die Regelung in jedem Zyklus neu.

Im Test rufst du die Methode mit `harness.strategy("window").outlook(image, { node: "boiler" })` auf; Abweichungen vom Schema landen in `harness.problems`.

Verbraucher im Abbild (`image.consumers`, `ImageConsumer`) tragen Art, Priorität, Modus, Zustand der Regelung (`on`), gemessene Leistung (`power`, `null` ohne Messwert) und Erreichbarkeit. Für erreichbare Wallboxen steht in `charger` (`ImageCharger`), womit die Regelung rechnet: aktuelle Phasen, `minPower` und `maxPower` in W, inklusive der Einstellungen „Mindestleistung“ und „Höchstleistung“ des Verbrauchers (`maxPower` 0 heißt: Die Höchstleistung liegt unter der kleinsten Ladeleistung, die Regelung lädt nicht; gib dann keine Vorgabe); für andere Verbraucher und nicht erreichbare Wallboxen `null`. Lies die Werte über `chargerMinPower(image, node)` und `chargerMaxPower(image, node)`. Ältere Cores (vor Plattform-API `1.0.0-beta.51`) liefern das Feld nicht; dann rechnen die Hilfen aus `minCurrent`/`maxCurrent` mit 230 V und den Phasen aus `charger.phases@1`, ohne Angabe mit 3 Phasen (`DEFAULT_CHARGER_PHASES`), und nur mit Werten in Qualität `good`. Tarif (`image.tariff`) und Prognose kommen nie von einem Gerät mit Qualität `error`.

Speicher im Abbild (`image.nodes`, Typ `storage`) tragen in `settings` die Einstellungen der Karte „Regelung“ (`StorageSettings`: Vorrang bis Ladestand, „Halten, solange läuft“, Kapazität in kWh, Reserve, „Reserve aus dem Netz halten“, Ladeleistung aus dem Netz, Phasen). Lies sie über `storageOf(image, node)` aus `@voltgate/sdk/worker` (`StorageParams`): `capacityWh` ist das Feld × 1000, sonst `battery@1/capacity` des Geräts (nur > 0), sonst `null`; `reserveSoc` das Feld, sonst `battery@1/reserveSoc` (Qualität `good`), sonst 10 %; `chargePower` das Feld, sonst 3000 W; `priorityUntilSoc` das Feld, sonst 50 %. Ältere Cores (vor Plattform-API `1.0.0-beta.64`) liefern `settings` nicht; dann gelten die Werte des Geräts bzw. die Defaults.

## Tutorial: Ansicht (`view`)

Ziel: Eine Karte in der Übersicht zeigt Netz, PV und Hausverbrauch.

1. Projekt anlegen: `npx @voltgate/create-addon my-card --template view`.
2. `voltgate-addon.json`: `views` enthält die Karte im Slot `dashboard.card` mit `requires: ["meter.power@1"]`. `module` nennt die gebaute Datei; `src/views/card.ts` wird zu `views/card.js`.
3. `src/views/card.ts`: Ein Lit-Element `my-card-card` abonniert mit `LiveController` das Thema `site.live` und rendert die Werte. Texte kommen aus `ctx.t`, Farben und Abstände aus den Tokens (`var(--voltgate-…)`).
4. `test/card.view.test.ts` rendert die Karte mit `renderView` in happy-dom, mit einem Snapshot für `site.live` und den Texten aus `i18n/`.
5. In `npm run dev` erscheint die Karte in der Übersicht unter den Kennzahlen, im Raster mit drei Spalten neben „Heute“ (mobil untereinander). Über „Anordnen“ im Seitenkopf zieht jeder angemeldete Benutzer die Karten mit der Maus an ihren Platz; die Anordnung gilt je Benutzer, neue Karten stehen hinten. Jede Änderung lädt die Seite neu.

## Tutorial: Sprachpaket (`locale`)

Ziel: voltgate auf Französisch.

1. Projekt anlegen: `npx @voltgate/create-addon voltgate-fr --template locale --lang fr`.
2. `i18n/fr/<namensraum>.json` enthält die Texte je Namensraum: `shell.json`, `core.json` und je Addon `<addon-id>.json`. Als Vorlage dienen die englischen Texte (`GET /api/v1/i18n/en` im laufenden Core).
3. `test/texts.test.ts` prüft, dass alle Dateien gültiges JSON mit Texten sind.
4. In `npm run dev` erscheint „fr“ in der Sprachauswahl. Eigene Texte eines Addons gehen einem Sprachpaket immer vor.

## Testen

### Worker-Harness

`createWorkerHarness(addonDir)` aus `@voltgate/sdk/testing` startet den Worker eines Addons gegen einen Fake-Core, ohne Thread und ohne Netzwerk. Der Fake-Core prüft alles, was das Addon sendet, gegen dieselben Schemas wie der echte Core; Verstöße landen in `harness.problems`.

```ts
const harness = await createWorkerHarness(ADDON, { settings: { token: "x" } });
const device = await harness.device("my-plug-switch", { host: "127.0.0.1", port: 8099 });
await waitFor(() => device.status);
expect(device.values("switch@1")).toEqual({ on: false });
await device.command("switch@1", "set", { on: true });
await harness.clock.advanceAsync(5000); // FakeClock
const directives = await harness.strategy("window").evaluate(image, [{ node: "boiler" }]);
const outlook = await harness.strategy("window").outlook(image, { node: "boiler" });
const response = await harness.request("GET", "/status");
expect(harness.problems).toEqual([]);
await harness.stop();
```

`harness.device(type, config, id?, { provides })` legt ein Gerät mit erkannten Capabilities an (Standard: die des Typs); Meldungen außerhalb davon stehen in `problems`. `harness.test(type, config)` prüft das Ergebnis wie der Core: `provides` außerhalb des Typs, eine leere Liste oder ein zu langes `model` stehen ebenfalls in `problems`. `createTestDeviceContext({ provides })` setzt `ctx.provides` (Standard leer).

Weitere Methoden: `test(type, config)`, `removeDevice(id)`, `setSettings(values)`, `deliver(event)`, `upload(file, name?)` (wie ein Upload über die API, braucht `permissions.upload`), `identify(service)`, `scan()`, dazu `kv`, `logs`, `emitted` und `imported` (was das Addon mit `history.import` geschrieben hat; ohne `permissions.history: "write"` lehnt der Fake-Core wie der echte ab). Auch `location()` verhält sich wie im Core: Breite und Länge aus der Option `location` gibt es nur mit `permissions.location: "read"` im Manifest; `createTestAddonContext` und `createTestDeviceContext` nehmen dafür die Option `permissions`. Für Tests ohne Harness gibt es `createTestAddonContext`, `createTestDeviceContext` und `testStrategyImage`.

`defineAddonTestConfig` aus `@voltgate/sdk/vitest` ist die Vitest-Konfiguration der Vorlagen. Sie sorgt unter anderem dafür, dass der Harness die TypeScript-Quellen des Addons direkt laden kann.

### View-Harness

`renderView(tag, props, options)` hängt eine View mit einem Fake-`ViewContext` ein (happy-dom). `options.api` beantwortet `ctx.api` (Funktion oder Tabelle `"GET /api/v1/…"`), `options.live` liefert Snapshots für `subscribe`, `loadViewMessages` lädt die Texte. `view.ctx.publish(topic, payload)` schickt neue Ereignisse, `view.ctx.calls` zeigt die API-Aufrufe. `options.session` (Teil von `SessionInfo`, Standard Admin) und `options.assets` (Geräte mit `id`, `function`, `switchable`) bestimmen `ctx.session`, `ctx.canSwitch` und `ctx.canSetTarget`; so testest du die Ansicht für Leser und User mit und ohne Freigabe.

### End-to-End mit Playwright

`startVoltgateWithAddon({ addonDir })` aus `@voltgate/sdk/testing/playwright` startet wie `voltgate-addon dev` einen Core mit Simulator und deinem Addon (freier Port) und liefert `url`, `loginName` (`admin`), `password`, `login(page, hash)`, `api(page)` und `stop()`. `loginPage(page, url, login, password, hash)` meldet eine Seite mit einem beliebigen Benutzer an. Dafür braucht das Projekt `@voltgate/cli` und `@playwright/test`.

Weitere Optionen: `addonDirs` installiert zusätzliche lokale Addons (einmal beim Start, ohne Hot-Reload), `simulator: false` lässt den Simulator weg, `timeScale`, `startTime` und `mdnsFile` gehen an den Core (Zeitraffer, Startzeit der Uhr, mDNS-Treffer aus einer JSON-Datei `{services: [...]}` für Tests von „Gefunden im Netzwerk“). Standard ist `offline: true`: Der Core fragt dann weder Katalog noch Releases (geschlossene lokale Adresse) und hat Adresssuche und Karte aus, damit kein Test am Internet hängt; `offline: false` nutzt die echten Dienste wie `voltgate-addon dev`. `api(page)` bzw. `voltgateApi(page, url)` ist ein API-Client mit der Sitzung der Seite: `get`, `post`, `put`, `createDevice({ addon, type, name, config })` (nur die Verbindung), `createAsset({ device, function, name, room, circuit, switchable, settings })` (Gerät an einer vorhandenen Verbindung, `device` = ID, oder an einer neuen, `device` = `{ addon, type, name, config }`) `setHouse({ grid, floors, rooms, circuits })` (Netzgrenzen, Etagen, Räume und Stromkreise) und `createUser({ name, login, role })` (Benutzer mit Startpasswort, Antwort `{ id, password }`; der Benutzer muss es bei der ersten Anmeldung ändern) und `setGrants(id, assets)` (Freigaben eines Users). Geschaltete Verbraucher brauchen `switchable: true`, Speicher dürfen immer schalten.

### `voltgate-addon dev`

`npm run dev` startet den Core aus `@voltgate/cli` mit einem temporären Datenordner, dem Simulator (Netz, PV mit 8 kWp, Batterie, Wallbox, Steckdose, Haus, Tarif und Prognose; Wallbox und Steckdose mit „Schalten erlauben“), `dryRun` aus und einem Zyklus von 2 s. Anmelden mit `admin` und dem Passwort `voltgate-dev`. Dein Addon wird als `local` installiert und aktiviert. Bei jeder Änderung baut die CLI neu und installiert eine Version `<version>-dev.<n>`; der Core startet den Worker neu, die Shell lädt die Seite neu. Optionen: `--port <n>` (Standard 7070) und `--no-simulator`. Log-Zeilen deines Addons und Fehler erscheinen im Terminal.

## Paketieren und Einreichen

`npm run package` (`voltgate-addon pack`) prüft das Manifest, baut, legt `LICENSE` und `THIRD_PARTY_NOTICES.md` (Lizenzen aller mitgebündelten Pakete) in die ZIP und schreibt:

- `release/<id>-<version>.zip`
- `release/<id>.yaml`: den Katalog-Eintrag mit Download-URL und `sha256`

Die URL ist ohne `--url` `<homepage>/releases/download/v<version>/<datei>`, mit `homepage` bzw. `repository` aus `package.json`. Vorabversionen (`1.1.0-beta.1`) landen im Kanal `beta`.

Release-Hinweise: Liegt neben dem Manifest eine `RELEASES.md` mit einem Abschnitt `## <version> (YYYY-MM-DD)` (auch `DD.MM.YYYY`), übernimmt `pack` das Datum als `published` und den Text des Abschnitts als `notes` (Klartext, auf 4000 Zeichen gekürzt) in den Eintrag. voltgate zeigt `notes` beim Update unter „Release-Hinweise“. Fehlt der Abschnitt, warnt `pack` (`RELEASES.md has no section for <version>`) und lässt beide Felder weg. Schreib den Abschnitt für Nutzer, nicht für Entwickler; Markdown erscheint unverändert als Text.

Einreichen:

1. Lade die ZIP als Asset eines Releases hoch (z. B. GitHub Release `v<version>`).
2. Öffne einen Pull Request im Katalog-Repo `voltgate-catalog` mit `addons/<id>.yaml`. Bei einem Update ergänzt du die neue Version im bestehenden Eintrag.
3. Der Check im Katalog lädt die ZIP, prüft `sha256`, Manifest, Lizenz (OSI), `engines.voltgate`, Abhängigkeiten und Berechtigungen und kommentiert das Ergebnis. Nach dem Review signiert der Katalog den neuen Index.

Zum Ausprobieren ohne Katalog lädt ein Admin die ZIP unter Verwaltung → Addons mit „Addon hochladen“ hoch (Stufe `local`).

### Mehrere Addons in einem Repository

`voltgate-addon release [addonsDir] --catalog <ordner> --base-url <url> --homepage <url>` packt alle Addons unter `addonsDir` (Standard `addons`), deren Version noch nicht im Kanal ihres Katalog-Eintrags steht, und schreibt die Einträge direkt in den Katalog-Ordner (`addons/<id>.yaml`). Unveränderte Addons werden übersprungen. Jedes Addon bekommt den Tag `<id>-v<version>`; die Download-URL ist `<base-url>/<id>-v<version>/<id>-<version>.zip`. `--homepage` ist eine Vorlage mit `{id}`, z. B. `https://github.com/<owner>/<repo>/tree/main/addons/{id}`. Weitere Optionen: `--out` (Standard `dist/addons`), `--license <datei>`, `--tier` (neue Einträge, Standard `community`), `--only` und `--exclude` (Listen von IDs). `published` und `notes` kommen wie bei `pack` aus `RELEASES.md`. Ist der Eintrag neu, setzt `release` zusätzlich `added` (Tag des Release bzw. heute); der Marketplace zeigt das Addon 30 Tage lang als „neu“. Ein vorhandenes `added` bleibt bei Updates erhalten.

Die Ausgabe nennt je neuem Paket den Befehl zum Hochladen, z. B. `gh release create my-plug-v1.0.1 dist/addons/my-plug-1.0.1.zip --latest=false`. Lade Addon-Releases immer mit `--latest=false` hoch, damit sie in einem Repository mit eigenen App-Releases nicht als „latest“ gelten. So arbeiten die offiziellen Addons in `voltgate` (`node scripts/release-addons.mjs`) und `voltgate-addons` (`npm run release`).

### Wie Nutzer dein Addon finden

Neben der Suche im Marketplace finden Nutzer ein Geräte-Addon dort, wo sie ein Gerät anlegen. Dafür übernimmt der Katalog beim Bauen des Index einen Auszug aus deinem Paket:

- Die Gerätetypen (`devices`: `type`, `name`, `description`, `recommended`, `provides`) erscheinen in Schritt 1 von „Gerät hinzufügen“ unter „Im Marketplace“, solange dein Addon nicht installiert ist. Wählt der Nutzer einen davon, installiert voltgate dein Addon nach dem Plan und geht mit dem Formular des Typs zu Schritt 2.
- Die mDNS-Typen (`discovery.mdns`) stehen ebenfalls im Index. Findet voltgate unter „Gefunden im Netzwerk“ einen Dienst dieses Typs und bedient ihn kein laufendes Addon, schlägt sie dein Addon vor: „Addon installieren“ (aus dem Katalog) bzw. „Addon aktivieren“ (installiert, inaktiv). Dein `discover.identify` läuft erst danach; erkennt es das Gerät, geht es mit vorbelegtem Schritt 2 weiter. `discovery.scan` braucht das laufende Addon und gehört nicht in den Index. Typen außerhalb des alten Musters (Unterstrich oder Großbuchstaben im Namen, z. B. `_go-e_go-eCharger._tcp`) stehen im Index unter `discovery.extraMdns` und erzeugen Vorschläge erst ab Core 0.11; das Addon selbst braucht dafür `engines.voltgate` ab `1.0.0-beta.46`.
- Vor der Installation hat voltgate deine Texte nicht. Name und Beschreibung jedes Gerätetyps kommen deshalb aus `i18n/de.json` und `i18n/en.json` in den Index (gekürzt auf 200 bzw. 2000 Zeichen). Beide Sprachen sind Pflicht: Fehlt der Name eines Gerätetyps in einer davon, meldet der Katalog-Check `W102`, und der Dialog zeigt nur den Schlüssel.

Maßgeblich ist `devices` im Manifest, nicht die Kategorie `device`. Auch Addons wie Benachrichtigungskanäle erscheinen so im Dialog.

## Vertrauensmodell

voltgate hat keine Sandbox. Ein Addon läuft mit den Rechten des Core-Prozesses: Es kann Dateien lesen, ins Netz gehen und Geräte schalten. Ressourcenlimits und der Watchdog schützen nur vor Abstürzen und Endlosschleifen, nicht vor Absicht.

Darum gibt es Stufen:

| Stufe         | Herkunft                                         |
| ------------- | ------------------------------------------------ |
| `official`    | vom voltgate-Projekt, im offiziellen Katalog     |
| `community`   | von Dritten, nach Review im offiziellen Katalog  |
| `third-party` | aus einem Katalog, den der Admin hinzugefügt hat |
| `local`       | als ZIP hochgeladen                              |

`permissions` im Manifest prüft der Katalog-Check, und der Marketplace zeigt sie an. `network` ist nur eine Angabe zur Transparenz. Erzwungen werden `history: "write"` und `upload` (beides bestätigt der Nutzer beim Aktivieren) sowie `location: "read"` (ohne Bestätigung). Ohne `location: "read"` liefert `ctx.location()` für `lat` und `lon` den Wert `null`, die Zeitzone aber immer; ein Addon, das nur Tagesgrenzen braucht, kommt also ohne die Berechtigung aus. Die Berechtigungen gelten für Worker und Prozess. Views laufen dagegen in der Shell mit der Sitzung des Benutzers und sehen, was diese sieht: In einer Admin-Sitzung kann eine View die Systemeinstellungen samt Koordinaten lesen. Daraus folgt für dich:

- Secrets nur in `secret`-Feldern, nie im KV, im Log oder in Antworten von Routen (was sonst nicht ins Log gehört, steht unter [Logging](#logging)).
- Netzziele vollständig unter `permissions.network` angeben.
- Routen mit dem kleinsten nötigen Scope; schaltende Routen mindestens `control`.

## Versionierung

- Das Addon folgt SemVer. Eine neue Major-Version, wenn sich Settings oder gespeicherte Daten inkompatibel ändern; dann migriert das Addon in `start` seine KV-Daten.
- `engines.voltgate` ist ein Bereich der Plattform-API (`PLATFORM_API_VERSION`), nicht der App-Version. Passt der Bereich nicht, zeigt der Marketplace `incompatible`.
- `voltgate-addon validate` (und damit `pack` und `release`) bricht mit `engines-mismatch` ab, wenn die `PLATFORM_API_VERSION` des installierten SDK nicht in `engines.voltgate` liegt: „built against `<version>`, engines.voltgate allows `<bereich>`“. Hebe nach einem SDK-Update den Bereich an, sobald deine Tests gegen die neue Version laufen.
- Während der Beta-Phase (`1.0.0-beta.N`) kann sich die API mit jedem `beta.N` ändern. Gib einen Bereich wie `^1.0.0-beta.15` an und teste gegen neue Betas. Ab `1.0.0` gelten inkompatible Änderungen nur noch mit einer neuen Major-Version.
- Capabilities sind einzeln versioniert (`@1`, `@2`). Eine alte Version bleibt bestehen, bis kein Addon sie mehr meldet.
- Die Snapshots der API liegen im voltgate-Repository unter `api/` (`rpc.json`, `sdk.d.ts`, `openapi.json`); dort sieht man jede Änderung.
