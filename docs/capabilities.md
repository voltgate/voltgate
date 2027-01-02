# Capabilities

Eine Capability ist ein versionierter Vertrag zwischen einem Geräte-Addon und dem Rest von voltgate. Sie besteht aus Datenpunkten, die das Gerät meldet, und aus Befehlen, die voltgate an das Gerät schickt. Ein Gerätetyp nennt in `devices[].provides` von `voltgate-addon.json`, welche Capabilities ein Gerät dieses Typs höchstens hat. Was eine Verbindung wirklich kann, erkennt der Verbindungstest (`TestResult.provides`); der Core speichert das je Verbindung und übergibt es dem Gerät als `ctx.provides`.

Die Definitionen stehen in `packages/sdk/src/schema/core-capabilities.ts`. Die Prüfung der Werte steht in `packages/sdk/src/internal/capabilities.ts`.

## Grundregeln

- **Kennung**: `<name>@<major>`, z. B. `switch@1`. Eine inkompatible Änderung bekommt eine neue Major-Version. Die alte Version bleibt bestehen, bis kein Addon sie mehr meldet.
- **Einheiten**: `W`, `Wh`, `A`, `V`, `%`, `ct/kWh`, `s`, `Hz`, `°C`. Leistungen werden immer in W gemeldet, nie in kW.
- **Zeit**: Zeitstempel und die Grenzen von Zeitfenstern (`start`, `end`) sind Millisekunden seit 1970 (UTC).
- **Teilmeldungen**: `ctx.publish(capability, values)` darf einen Teil der Datenpunkte enthalten. Ein unbekannter Schlüssel oder ein ungültiger Wert verwirft die ganze Meldung. Der Core loggt das dann als `datapoint invalid`.
- **Optionale Datenpunkte** (unten mit `?` markiert) darf ein Gerät weglassen.
- **Reihenfolge**: Der Core verwirft eine Meldung, wenn sie älter ist als die zuletzt gespeicherte. Zeitstempel aus der Zukunft setzt er auf die aktuelle Zeit.

## Qualität

Jeder Datenpunkt hat eine Qualität:

| Qualität | Bedeutung |
|---|---|
| `good` | Der Wert ist aktuell. |
| `stale` | Seit `staleAfter` Sekunden ist keine Meldung gekommen. Der Standard ist 3 × `pollInterval` (ohne Angabe 10 s), mindestens 30 s. Der Core prüft das jede Sekunde. |
| `error` | Das Gerät hat `ctx.status("error", …)` gemeldet, oder sein Addon läuft nicht (Gerätezustand `offline`). |

Der Gerätezustand in der API ist `ok`, `error`, `offline` oder `disabled`.

Die Regelung nutzt für Entscheidungen nur Werte mit `good` (→ ADR-015). Der Netzwert gilt zusätzlich nur, solange er höchstens 30 s alt ist, auch bei einem größeren `staleAfter`: Netzzähler müssen deshalb mindestens alle 30 s einen Wert melden, sonst pausiert die Regelung und geht nach `holdAfterStale` in den sicheren Zustand. Fehlt der Wert eines Zählers an einem Stromkreis oder der Wert eines Speichers, wird nichts eingeschaltet.

Summen aus mehreren Geräten (Netz, PV, Batterie, Verbrauch) tragen die schlechteste Qualität ihrer Teile (`live-totals.ts` im SDK, dieselbe Regel für Übersicht, `site.live` und Verlauf):

- Die Übersicht zeigt den letzten Wert mit dem Hinweis „veraltet“, der Verlauf speichert nur Summen mit `good`. Hat ein Teil noch nie einen Wert gemeldet, gibt es keine Summe („–“).
- Ein Erzeuger, der mit weniger als 50 W ausfällt (`stale` oder `error`), zählt als 0 W mit `good`: Viele Wechselrichter gehen nachts offline.
- Der Hausverbrauch (`home`) ist Netz + PV + Batterie ohne die Verbraucher mit `good`. Ein Verbraucher ohne guten Wert wird nicht abgezogen, sein Verbrauch steckt im Haus. Ohne gute Bilanz ist `home` `null`.

## Vorzeichen

| Wo | Positiv | Negativ |
|---|---|---|
| Netz (`meter.power@1` am Netzanschluss) | Bezug | Einspeisung |
| Erzeuger (PV) | Erzeugung (immer ≥ 0) | – |
| Batterie (`battery@1.power`) | Entladen | Laden |
| Verbraucher (Schalter, Wallbox, Haus) | Verbrauch (immer ≥ 0) | – |

Damit gilt für die Anlage: Netz = Verbrauch − PV − Batterie. Anders gesagt: Netz + PV + Batterie = Verbrauch.

`energyImport` und `energyExport` sind Zählerstände, die nur wachsen. Am Netz ist `energyImport` der Bezug und `energyExport` die Einspeisung. Bei Erzeugern und Verbrauchern zählt `energyImport` die erzeugte bzw. verbrauchte Energie; `energyExport` fehlt dort meist.

## Befehle und Bestätigung

`POST /api/v1/devices/<id>/commands` mit `{capability, name, args}` braucht den Scope `control`. Alle Argumente sind Pflicht, außer sie sind `optional`.

Ein Befehl mit `confirms` (Datenpunkt → Argument) bleibt offen, bis das Gerät den verlangten Zustand meldet. Das Ergebnis ist dann `{confirmed: true, ms}`. Kommt der Zustand nicht innerhalb von 15 s, antwortet der Core mit `command-unconfirmed` (504). Lehnt das Gerät den Befehl ab, kommt `command-failed` (502).

Meldet das Gerät eine andere feste Kennung als die gespeicherte (siehe „Kennung des Geräts“ in [addon-development.md](addon-development.md)), antwortet unter der Adresse ein anderes Gerät. Dann enden alle Befehle an die Verbindung mit 409 `device-identity-mismatch` (`details: {device, expected, reported}`), und ihre Werte haben die Qualität `error`.

Ändert sich ein bestätigter Datenpunkt, ohne dass ein Befehl offen ist, meldet der Core `state changed externally`. Das ist zum Beispiel der Fall, wenn jemand am Gerät von Hand schaltet.

## Core-Capabilities

### `meter.power@1` – Zähler

| Datenpunkt | Typ | Einheit | Hinweis |
|---|---|---|---|
| `power` | number | W | Vorzeichen siehe oben |
| `energyImport` | number | Wh | ≥ 0, Zählerstand |
| `energyExport`? | number | Wh | ≥ 0, Zählerstand |
| `currents`? | list of number | A | Strom pro Phase (L1, L2, L3) |

Am Netz meldet der Zähler mindestens alle 30 s einen Wert (siehe [Qualität](#qualität)).

### `switch@1` – Schalter

| Datenpunkt | Typ | Hinweis |
|---|---|---|
| `on` | boolean | |

Befehl `set {on: boolean}`, bestätigt durch `on`.

### `charger@1` – Wallbox

| Datenpunkt | Typ | Einheit | Hinweis |
|---|---|---|---|
| `status` | enum | | `idle`, `connected`, `charging`, `complete`, `error` |
| `enabled` | boolean | | Laden freigegeben |
| `current` | number | A | ≥ 0, eingestellter Ladestrom |
| `minCurrent` | number | A | ≥ 0 |
| `maxCurrent` | number | A | ≥ 0 |

Befehle:

- `enable {enabled: boolean}`, bestätigt durch `enabled`
- `setCurrent {current: number ≥ 0}`, bestätigt durch `current`

Die Ladeleistung meldet die Wallbox zusätzlich über `meter.power@1`.

Ein `setCurrent` außerhalb von `minCurrent`…`maxCurrent` darf das Gerät ablehnen (Fehler des Befehls). Die Regelung erhöht den Strom einer laufenden Wallbox höchstens alle 30 s und senkt ihn höchstens alle 10 s; an der Grenze eines Stromkreises oder der Höchstleistung senkt sie sofort. Unter `minCurrent` setzt sie keinen Strom, sondern pausiert die Wallbox (`enable false`). Liegt die eingestellte Höchstleistung des Verbrauchers unter `minCurrent × 230 V × Phasen`, gibt sie die Wallbox nicht frei.

### `charger.phases@1` – Phasenumschaltung

| Datenpunkt | Typ | Hinweis |
|---|---|---|
| `phases` | integer | `1` oder `3` |

Befehl `setPhases {phases: 1 | 3}`, bestätigt durch `phases`. Der Core nimmt ihn nur an, wenn die Wallbox stromlos ist: Meldet `charger@1` den Status `charging` oder `meter.power@1` mindestens 100 W, endet er mit 409 `charger-busy`, auch über die API. Dasselbe gilt, wenn der Status fehlt oder er bzw. die gemeldete Leistung nicht die Qualität `good` hat (veraltet, Gerät im Fehler). Die Regelung pausiert die Wallbox dafür vorher (`enable false`), wartet bis zu 30 s auf stromlos (es zählen nur Werte, die nach der Pause gemeldet wurden) und gibt sie erst in einem folgenden Zyklus wieder frei.

### `battery@1` – Batterie

| Datenpunkt | Typ | Einheit | Hinweis |
|---|---|---|---|
| `soc` | number | % | 0 bis 100 |
| `power` | number | W | + Entladen, − Laden |
| `capacity`? | number | Wh | ≥ 0, nutzbare Kapazität |
| `reserveSoc`? | number | % | 0 bis 100, Entladegrenze im Modus `normal`; „Netzladen nach Prognose“ rechnet ohne Feld am Speicher damit; Obergrenze für „Reserve aus dem Netz halten“ |
| `phases`? | integer | – | `1` oder `3`, Phasen des Netzanschlusses; nur melden, wenn sie sicher bekannt sind. Damit verteilt die Regelung das Netzladen am Netzanschluss auf die Phasen, wenn der Zähler keine `currents` meldet. Das Feld „Phasen“ am Speicher geht vor; ohne beides gilt eine Phase |

Ohne `power` und `soc` mit `good` nutzt die Regelung bis 60 s den letzten Wert (nur Entladung zählt), danach schaltet sie nichts mehr ein.

### `battery.control@1` – Batteriesteuerung

| Datenpunkt | Typ | Hinweis |
|---|---|---|
| `mode` | enum | `normal` (eigene Regelung), `hold` (nicht entladen), `charge` (aus dem Netz laden) |

Befehl `setMode {mode}`, bestätigt durch `mode`.

Regeln für Geräte-Addons und Verhalten der Regelung (→ ADR-015):

- Das Addon meldet `mode` aus dem Zustand des Geräts, nicht aus eigenem Speicher. Ändert jemand den Speicher in der App des Herstellers, folgt der gemeldete Modus.
- `normal` und `hold` laden nicht aus dem Netz. Nur ein kurzer, vom Hersteller bedingter Weckvorgang ist erlaubt; das Addon nennt ihn in seiner Beschreibung.
- Die Regelung setzt jeden Speicher mit Modus ≠ `normal` (Qualität `good`) auf `normal`, den keine aktive Strategie führt und der weder hält noch seine Reserve nachlädt; nach einem Fehler frühestens nach 60 s erneut. Ein `setMode` von Hand über die API hält ohne führende Strategie deshalb nur bis zum nächsten Zyklus.
- Halten am Speicher (→ ADR-039): Läuft ein Verbraucher aus „Halten, solange läuft“ (Settings `holdWhile` des Speichers, Karte „Regelung“), setzt die Regelung den Speicher auf `hold`, auch ohne Strategie; aus einer Vorgabe `normal` wird `hold`, `charge` und `hold` einer Strategie bleiben. „Läuft“ heißt: Eine Wallbox meldet `charger@1/status = charging` mit Qualität `good`, andere Verbraucher messen über 100 W (`good`), ohne Messwert gilt der Schaltzustand der Regelung, höchstens 12 h nach dem Einschalten. Nicht erreichbar heißt „läuft nicht“, das gilt auch für Verbraucher ohne „Schalten erlauben“. Nach dem Stopp des letzten Verbrauchers hält der Speicher noch 60 s.
- Reserve nachladen (→ ADR-015): Ist „Reserve aus dem Netz halten“ an (Settings `keepReserve` des Speichers, Karte „Regelung“, Standard aus), setzt die Regelung den Speicher 2 Prozentpunkte unter der Reserve auf `charge`, auch ohne Strategie oder bei der Vorgabe `normal`, und bei erreichter Reserve wieder auf `normal`. Ziel ist das Kleinere aus der Reserve am Speicher und `battery@1/reserveSoc`; ohne `soc` oder `reserveSoc` mit Qualität `good` lädt sie nicht nach. Halten am Speicher sowie `charge` und `hold` einer Strategie gehen vor.
- Netzladen und Grenzen (→ ADR-015): Die Regelung setzt einen Speicher nur auf `charge`, wenn seine Ladeleistung unter die Grenzen von Netzanschluss und Stromkreisen passt. Ist eine Grenze beim Netzladen überschritten oder hält sie einen Verbraucher im Modus „An“ zurück, geht zuerst der Speicher auf `normal`, frühestens nach 5 min lädt er wieder. Melde `mode` und `battery@1/power` deshalb zeitnah: Laufende Verbraucher schont die Regelung nach dem Ende des Netzladens höchstens 60 s.
- Zwischen zwei verschiedenen Modi liegen mindestens 60 s. Sofort endet nur `charge`; die Rückkehr auf `normal` in den Fällen des nächsten Punkts (sicherer Zustand usw.) wartet ebenfalls nicht.
- Ein geführter Speicher ohne Vorgabe bleibt 60 s in seinem Modus, danach geht er auf `normal`. `charge` aus dem Nachladen der Reserve endet ohne diese Wartezeit. Im sicheren Zustand, ohne Netzanschluss im Baum, beim Wechsel in den Schattenbetrieb und beim geordneten Beenden des Core gehen alle Speicher auf `normal`.

### `tariff.prices@1` – Strompreise

| Datenpunkt | Typ | Einheit | Hinweis |
|---|---|---|---|
| `slots` | slots | ct/kWh | `[{start, end, price}]`, `end > start`, höchstens 1000 |
| `currency` | string | | z. B. `EUR` |

Die Preise gelten für den **Bezug**, nie für die Einspeisung. Die Vergütung für eingespeisten Strom
zahlt der Netzbetreiber; sie steht am Netzanschluss des Hauses (Haus › Elektrik, `feedIn` in
`GET /api/v1/house`, → ADR-042).

### `forecast.pv@1` – PV-Prognose

| Datenpunkt | Typ | Einheit | Hinweis |
|---|---|---|---|
| `slots` | slots | W | `[{start, end, power}]`, mittlere Leistung im Fenster |
| `remainingToday` | number | Wh | ≥ 0, erwartete Erzeugung bis Mitternacht |

### `weather@1` – Wetter

| Datenpunkt | Typ | Einheit | Hinweis |
|---|---|---|---|
| `temperature` | number | °C | Lufttemperatur am Standort |
| `condition` | enum | – | optional, Wetterlage (siehe unten); fehlt bei einem unbekannten Code der Quelle |
| `cloudCover` | number | % | 0–100 |
| `isDay` | boolean | – | Tag am Standort (für „Sonnig“ bzw. „Klar“ und das Symbol) |
| `source` | string | – | optional, Name der Quelle für die Quellenangabe, z. B. `Open-Meteo` |
| `sourceUrl` | string | – | optional, Link zur Quelle; Views verlinken nur `http(s)://` |

Wetterlagen (`WEATHER_CONDITIONS` in `@voltgate/sdk/schema`, herstellerneutral): `clear`,
`mostly-clear`, `partly-cloudy`, `overcast`, `fog`, `drizzle`, `rain`, `showers`, `snow`,
`thunderstorm`. Ein Addon ordnet die Codes seiner Quelle diesen Lagen zu; was nicht passt, meldet es
ohne `condition`. Die Übersicht zeigt das erste Gerät mit `weather@1` (nach Id) in der Unterzeile,
mit der Quelle als Link, wenn die Lizenz der Quelle eine Angabe verlangt (z. B. CC BY 4.0 bei
Open-Meteo). Das Addon braucht dafür den Standort (`permissions.location: "read"`).

`tariff.prices@1`, `forecast.pv@1` und `weather@1` gelten **anlagenweit**: Sie hängen an keinem
Knoten, sondern gelten, sobald ein aktives Gerät sie liefert (`SITE_WIDE_CAPABILITIES` in
`@voltgate/sdk/schema`). Das zählt auch für `requires` von Views, z. B. die Preiskarte von Tibber.
Eine Verbindung nur mit solchen Capabilities wird ein Dienst (Symbol je Capability: Wetter `cloud`,
PV-Prognose `cloudsun`, sonst `tag`).

Im Strategie-Abbild kommt der Tarif vom ersten Gerät mit Preisen. Die PV-Prognose ist die Summe
aller Geräte mit `forecast.pv@1` (z. B. eine Instanz `forecast-solar-plane` pro Dachfläche).

## Beispiele: Geräte an Verbindungen

Eine Verbindung (ein Gerätetyp eines Addons, `/api/v1/devices`) kann mehrere Geräte bedienen
(`/api/v1/assets`), jedes mit einer Funktion: Netz, Erzeuger, Speicher, Verbraucher, Messpunkt oder
Dienst. Jede Capability einer Verbindung gehört höchstens einem Gerät:

| Funktion | belegt |
|---|---|
| Netz, Erzeuger, Messpunkt | `meter.power@1` |
| Speicher | `battery@1`, `battery.control@1` |
| Verbraucher | `charger@1` bzw. `switch@1` (Wallbox vor Schalter) und `meter.power@1` |
| Dienst | die ganze Verbindung (nur Tarif, Prognose, Wetter und andere anlagenweite Capabilities) |

Welche Capabilities eine Verbindung hat, erkennt der Verbindungstest. Erkennt ein neuer Test unter
„Verbindung bearbeiten“ weniger, gilt (`capabilityLoss` in `@voltgate/sdk/internal`): Ein
Verbraucher mit „Schalten erlauben“, dessen `switch@1` bzw. `charger@1` wegfällt oder wechselt,
verliert die Erlaubnis (Modus „Aus“, ohne Befehl). Passt die Funktion eines Geräts nicht mehr, etwa
ein Speicher ohne `battery@1`, lehnt voltgate das Speichern mit 409 `capability-missing` ab.

Verbraucher mit `switch@1` bzw. `charger@1` schaltet voltgate nur mit „Schalten erlauben“. Ohne
Erlaubnis liest die Regelung sie nur über `meter.power@1` (Art `meter`), sendet keinen Befehl und
verwirft Vorgaben von Strategien. Speicher dürfen immer schalten. Steuernde Befehle über die API
(`switch@1`, `charger@1`, `charger.phases@1` zum Verbraucher, `battery.control@1` zum Speicher)
enden ohne Verbraucher mit Erlaubnis bzw. ohne Speicher an der Verbindung mit 409
`switching-not-allowed`.

Freigaben: Benutzer mit der Rolle `user` schalten nur Geräte, die ein Admin ihnen freigegeben hat
(„Benutzer › Darf schalten“, auch je Raum). Freigebbar sind Speicher und Verbraucher mit `switch@1`
bzw. `charger@1`; ohne „Schalten erlauben“ bleibt auch ein freigegebenes Gerät gesperrt (403
`not-granted`). Eine Freigabe gilt für den Modus, die steuernden Befehle des Geräts und seine
Strategie-Ziele. Die Beispiele stammen aus den Addons
`lg-ess` und `goe` im Repository `voltgate-addons` (Marketplace).

**LG ESS (eine Verbindung mit zwei Geräten, dazu ein Netzzähler):**

| Gerät | Verbindung (Typ) | Capability | Wert |
|---|---|---|---|
| Netz | `lg-ess-grid` | `meter.power@1` | Netz, positiv = Bezug (aus `direction.is_grid_selling_`) |
| Erzeuger „PV“ | `lg-ess` (Home 8/10 und Home 15, Modell erkennt der Test) | `meter.power@1` | PV-Leistung |
| Speicher | dieselbe Verbindung | `battery@1` | Ladestand, Leistung positiv = Entladen (aus `direction.is_battery_discharging_`), `phases` = 3 beim Home 8 und Home 10 (Wechselrichter `D008K…`/`D010K…` in der Systeminfo), sonst ohne |

`battery.control@1` gehört zum Speicher derselben Verbindung, wenn der Verbindungstest die Steuerung erkannt hat (ab Firmware-Build 7430). Beim Einordnen schlägt das Formular für `lg-ess` Speicher und Erzeuger vor, für `lg-ess-grid` den Netzanschluss (`devices[].assets`).
`lg-ess-grid` ist eine eigene Verbindung, weil der Erzeuger `meter.power@1` der ESS-Verbindung schon
belegt; beide teilen sich im Addon Anmeldung und Abfrage. Misst ein anderer Zähler das Netz (z. B.
Tibber Pulse), entfällt `lg-ess-grid`.

**go-e Charger (eine Verbindung mit einem Gerät):**

| Gerät | Verbindung (Typ) | Capability | Wert |
|---|---|---|---|
| Verbraucher „Wallbox“ | `goe-charger` | `charger@1` | Status aus `car`, Freigabe `frc`, Strom `amp` (`mca`/`ama` als Grenzen) |

Dieselbe Verbindung liefert `charger.phases@1` (`psm`: 1 = einphasig, 2 = dreiphasig) und
`meter.power@1` (`nrg[11]` in W, `eto` in Wh); beide gehören zum Verbraucher „Wallbox“, die
Regelung liest Phasen und Leistung über ihn mit.

## Addon-Capabilities

Ein Addon kann eigene Capabilities in `capabilities` seines Manifests definieren:

```json
{
  "id": "modbus",
  "capabilities": [
    {
      "id": "modbus.register@1",
      "name": "modbus.capability.register",
      "datapoints": [{ "key": "value", "type": "number", "label": "modbus.datapoint.value" }],
      "commands": [
        {
          "name": "write",
          "label": "modbus.command.write",
          "args": [{ "key": "value", "type": "number", "label": "modbus.datapoint.value" }],
          "confirms": { "value": "value" }
        }
      ]
    }
  ]
}
```

Dafür gelten diese Regeln:

- **Kennung**: `<addon-id>.<name>@<n>`. Ein Addon darf nur Capabilities in seinem eigenen Namensraum definieren.
- **Labels** sind i18n-Schlüssel im Namensraum des Addons.
- **Eindeutigkeit**: Die Schlüssel der Datenpunkte und die Namen der Befehle sind innerhalb einer Capability eindeutig.
- **`confirms`** verweist auf einen vorhandenen Datenpunkt und ein vorhandenes Argument.
- **Andere Gerätetypen** dürfen die Capability ebenfalls in `provides` nennen, wenn sie das definierende Addon in `dependencies` aufführen.

Unbekannte Capabilities lehnt schon `voltgate-addon validate` ab, nicht erst der Core.
