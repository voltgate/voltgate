# Releases

## 0.7.0 (Datum folgt)

- Deine Anlage besteht jetzt aus Geräten statt aus einem Baum, den du von Hand pflegst: Jedes Gerät hat eine Funktion (Netz, Erzeuger, Speicher, Verbraucher, Messpunkt), einen Raum und einen Stromkreis; eine Verbindung wie ein Wechselrichter kann mehrere Geräte bedienen. Stromkreise und Netzgrenzen gehören zum Haus. Den Baum für Regelung, Energiefluss und Verlauf leitet voltgate daraus selbst ab
- Bestehende Anlagen werden beim Update automatisch umgestellt. Knoten ohne Gerät entfallen dabei (das Log nennt sie); ein Messpunkt mit Geräten darunter wird zu einem Stromkreis mit diesem Messpunkt als Zähler
- Neu: „Schalten erlauben“ für Verbraucher mit Schalter oder Wallbox. Nur mit dieser Erlaubnis schaltet voltgate sie, auch über die API; ohne Erlaubnis misst voltgate nur. Umgestellte Anlagen behalten ihr Verhalten: Schalter und Wallboxen, die voltgate bisher geregelt hat, bekommen die Erlaubnis. Nimmst du sie weg, steht der Verbraucher auf „Aus“, ohne dass voltgate noch etwas schaltet. Speicher steuert voltgate wie bisher immer
- Der Baum-Editor „Anlage“ entfällt. Stromkreise und Netzgrenzen pflegst du unter „Haus › Elektrik“, Geräte ordnest du unter „Geräte“ ein
- Backups enthalten jetzt Haus und Geräte (Format 2). Ältere Backups lassen sich weiter einspielen und werden dabei wie beim Update umgestellt
- Neu unter „Verwaltung“: „Haus“. Im Reiter „Standort“ trägst du Name, Adresse (optional, nur zur Anzeige), Breite und Länge sowie die Zeitzone ein; die Zeitzone wählst du aus einer Liste mit Abkürzung und Versatz, und darunter stehen Sonnenauf- und -untergang von heute. Auf dem Telefon oder über HTTPS übernimmst du Breite und Länge auf Wunsch vom Gerät. Die Karte „Standort“ in den Einstellungen entfällt
- Im Reiter „Etagen & Räume“ legst du fest, wie viele Etagen dein Haus hat und ob die unterste ein Keller ist, benennst Etagen um und legst Räume und Bereiche draußen an, jeweils mit Symbol. Jede Raumkachel zeigt, wie viele Geräte darin stehen und was die Verbraucher gerade ziehen. Einen Raum mit Geräten kannst du erst löschen, wenn die Geräte woanders stehen; auf dem Telefon bearbeitest du Räume in einem Sheet
- Im Reiter „Elektrik“ pflegst du den Netzanschluss (Zähler, Grenze je Phase und Leistung, was gerade fließt) und deine Stromkreise: Name, an welchem Kreis er hängt, Grenzen, Zähler und welche Geräte darin stecken. Jeder Kreis zeigt live, wie stark er ausgelastet ist, je Phase, wenn ein Zähler Phasenwerte liefert, und „voll“, sobald die Regelung wegen seiner Grenze weniger zuteilt. Daneben siehst du, wie die Regelung dein Haus sieht, und wie viele Verbraucher noch ohne Stromkreis sind. Einen Kreis mit Geräten oder Unterkreisen kannst du erst löschen, wenn er leer ist
- Der Name deines Hauses steht neben der Uhrzeit in der Seitenleiste und vorn in der Unterzeile der Übersicht
- „Geräte“ steht jetzt unter „Betrieb“ und ist für alle da, auch ohne Anmeldung zum Lesen; auf dem Telefon ist es der zweite Reiter. Die Liste ordnet deine Geräte nach Raum (Etagen von unten nach oben, dann draußen, ohne Raum und Dienste) und zeigt Leistung, Modus und Zustand. Du filterst nach Etage und Funktion und suchst nach Name, Typ oder Raum. Verbraucher schaltest du direkt in der Liste zwischen Aus, Smart und An um; Geräte ohne „Schalten erlauben“ zeigen „Nur Messen“
- Jedes Gerät hat eine eigene Seite: „Jetzt“ mit Leistung, Energie von heute, Modus, Begründung und Handschaltung („Jetzt Smart“), „Regelung“ mit Priorität und Regelparametern zum Bearbeiten, „Strategien“ mit den Einstellungen deiner Strategie-Addons, „Gerät“ mit Funktion, Raum, Stromkreis und „Schalten erlauben“ und „Verbindung“ mit Addon, Zustand, allen Datenpunkten und Befehlen. Speicher zeigen Ladestand und Batteriemodus
- Die Seite „Verbraucher“ entfällt, ihre Aufgaben übernehmen die Geräteliste und die Seite des Geräts. Die Reihenfolge der geregelten Verbraucher änderst du über „Reihenfolge“ in der Liste
- „Gerät hinzufügen“ führt dich in drei Schritten zum fertigen Gerät: Zuerst wählst du ein gefundenes Gerät aus dem Netzwerk, einen Hersteller (bei mehreren Gerätetypen mit Auswahl) oder ein Gerät aus dem Marketplace, dessen Addon voltgate dann installiert. Dann trägst du die Verbindung ein; „Weiter“ testet sie und geht erst bei Erfolg weiter. Zuletzt ordnest du ein: Name, Raum, Funktion, Stromkreis und „Schalten erlauben“. Erst „Gerät anlegen“ speichert, danach landest du auf der Seite des Geräts. Mit „Zurück“ bleiben deine Eingaben erhalten; auf dem Telefon füllt der Dialog den Bildschirm
- Eine Verbindung kann gleich mehrere Geräte bekommen, z. B. ein Wechselrichter mit Batterie als „PV-Anlage“ und „Hausbatterie“: über „Weiteres Gerät dieser Verbindung“ im letzten Schritt. Der Simulator bietet dafür das „Simulierte Speichersystem“
- Neue Verbindungen ohne Gerät stehen unter „Nicht eingeordnet“; mit „Einordnen“ gibst du ihnen Name, Raum, Funktion, Stromkreis und „Schalten erlauben“, auch als mehrere Geräte einer Verbindung. Gefundene Geräte im Netzwerk meldet ein Hinweis über der Liste
- „Verbindung bearbeiten“ auf der Seite eines Geräts nutzt dasselbe Formular mit „Verbindung testen“
- In der Übersicht führt „Alle Geräte“ zur Geräteliste und „Gerät hinzufügen“ zum Dialog
- Neu im Verlauf: „Verbrauch nach Raum“ zeigt für Tag, Woche, Monat und Jahr, wie viel deine Verbraucher in jedem Raum gebraucht haben, die sechs größten Räume zuerst. Unter „Übrige“ steht der Rest, etwa Verbraucher ohne Raum und der übrige Hausverbrauch. Die Karte erscheint, sobald Verbraucher in Räumen stehen

### Für Addon-Autoren

- `PUT /api/v1/site` entfällt, `GET /api/v1/site` liefert den abgeleiteten Baum (ohne `version`). Neu sind `/api/v1/assets` (Geräte an Verbindungen; `POST` legt auch eine neue Verbindung mit ihren Geräten in einem Aufruf an; „Schalten erlauben“ über `PUT /api/v1/assets/:id/switchable`) und `/api/v1/house` (Etagen, Räume, Stromkreise, Netzgrenzen)
- Knoten-IDs (`nodeRef`, Ziele von Strategien) sind die IDs der Geräte bzw. Stromkreise; ohne Netz-Gerät heißt die Wurzel `grid`
- Steuernde Befehle (`switch@1`, `charger@1`, `charger.phases@1`) an Verbindungen ohne Verbraucher mit Erlaubnis und `battery.control@1` an Verbindungen ohne Speicher enden mit 409 `switching-not-allowed`
- Testing: `api(page).createAsset({...})` und `setHouse({...})` ersetzen `setSite` und `siteNode`. Geschaltete Verbraucher brauchen `switchable: true`, Speicher dürfen immer schalten
- Views: `ctx.houseName()` liefert den Namen des Hauses (`null` ohne Namen); `GET /api/v1/system/info` enthält `houseName`. Baust du in Tests einen `ViewContext` von Hand, ergänze `houseName: () => null` (mit `renderView`/`createViewContext` geht es über die Option `houseName`). Die Systemeinstellungen haben die Felder `houseName` und `address` (Gruppe `location`); die Adresse steht nie in der Systeminfo und nie im Log
- `sunTimes(day, lat, lon, timezone)` aus `@voltgate/sdk`, `@voltgate/sdk/view` und `@voltgate/sdk/worker` berechnet Sonnenauf- und -untergang eines Tages (`null` bei Polartag und -nacht)
- `ControlSummary.limits` (WS `control`) nennt je Zyklus für den Netzanschluss und jeden Stromkreis mit Grenze die Last (`w`, `a`, Phasenströme `currents`) und `limiting`, wenn die Grenze gekürzt oder ein Einschalten verhindert hat
- Die Slots `consumer.actions`, `storage.actions` und `device.detail` zeigt jetzt die Seite des Geräts (`#/devices/<id>`) in den Karten „Strategien“ bzw. „Verbindung“; `view-consumers` wird nicht mehr mitgeliefert. Neue Routen der Shell: `#/devices/<id>` und `#/devices/new`, z. B. für `ctx.navigate`
- „Gerät hinzufügen“ in drei Schritten: Gerätetypen deines Addons stehen unter „Hersteller“ (mit `description` und `recommended`), Funde aus `discover.identify`/`discover.scan` unter „Gefunden im Netzwerk“. „Weiter“ ruft `device.test` auf und geht nur bei `ok: true` weiter, die Meldung erscheint im letzten Schritt. Welche Funktionen dort wählbar sind, bestimmt `provides`; ein Typ mit `meter.power@1` und `battery@1` kann als Erzeuger und Speicher an einer Verbindung dienen. Siehe „Gerät hinzufügen“ in `docs/addon-development.md`
- `@voltgate/ui`: neue Bausteine `voltgate-stepper` (Zähler mit `min`/`max`), `voltgate-icon-picker` (Symbolauswahl als Radiogruppe), `voltgate-phase-bars` (Auslastung je Phase), `voltgate-lock-note` (Hinweis mit Schloss), `voltgate-option-tiles` (Auswahl als Kacheln, gesperrte Kacheln werden übersprungen), `voltgate-steps` (Schrittanzeige mit `steps` und `current`) und `voltgate-bar-list` (waagrechte Balken mit Name und Wert); `voltgate-dialog` hat `full` (auf dem Telefon über die ganze Höhe)
- Simulator: Gerätetyp `sim-ess` (PV und Batterie an einer Verbindung) für Tests mit `startVoltgateWithAddon`
- `PLATFORM_API_VERSION` ist `1.0.0-beta.30`

## 0.6.0 (17.12.2026)

- Neuer, aufgeräumter Look: Karten, Knöpfe, Etiketten, Hinweise, Modus-Schalter und Formulare sind ruhiger und klarer, hell wie dunkel. Ja/nein-Einstellungen sind jetzt Schalter, die Navigation zeigt einheitliche Symbole
- Neue Seitenleiste statt der Kopfzeile: „Betrieb“ mit Übersicht, Verlauf und den Seiten deiner Addons, „Verwaltung“ mit Geräten, Benutzern, Addons und Einstellungen (nur angemeldet). Die Leiste lässt sich auf Symbole einklappen und merkt sich das. Darunter schaltest du jederzeit zwischen hell und dunkel um und meldest dich an oder ab
- Auf dem Telefon führen vier Reiter unten zu Übersicht, deiner ersten Addon-Seite, Verlauf und „Mehr“; dort findest du alle übrigen Seiten, die Verwaltung und die Darstellung. Hell/Dunkel wechselst du auch oben im Seitenkopf
- Jede Seite hat einen einheitlichen Kopf mit Titel und Kurzbeschreibung; die Uhrzeit neben „Haus“ folgt der Zeitzone deiner Anlage
- Geräte liegen jetzt unter „Verwaltung → Geräte“ statt in den Einstellungen. Übersicht und Verlauf sind feste Bestandteile von voltgate und lassen sich nicht mehr abschalten. Alte Lesezeichen auf einzelne Seiten führen zur Übersicht
- Neue Übersicht: oben vier Kennzahlen (PV mit der Prognose für heute, Verbrauch mit dem größten Verbraucher, Batterie mit Ladestand, Netz mit Einspeisung oder Bezug und dem aktuellen Preis), darunter der Energiefluss mit PV, Netz, Verbrauch und Batterie und daneben „Aktiv“: deine geregelten Verbraucher mit Begründung, Leistung und Modus zum Umschalten, dazu was sonst gerade Strom zieht. „Heute“ zeigt Autarkie, Erzeugung, Verbrauch, Netzbezug und Einspeisung des Tages. Die Karten anderer Addons stehen im Raster darunter
- Den Probelauf zeigt die Übersicht als Pille am Energiefluss und mit „Schattenbetrieb seit N Tagen“ in der Unterzeile statt als Banner. Die bisherige Karte „Verbraucher“ entfällt, ihre Aufgabe übernimmt „Aktiv“
- Auf dem Telefon kommen zuerst die Kennzahlen als Leiste und „Aktiv“; den Modus wählst du dort über eine Pille, die die Auswahl von unten einblendet. Bestätigungsdialoge erscheinen auf dem Telefon ebenfalls als Sheet
- Neuer Verlauf: Das Tagesdiagramm zeigt PV als Fläche, den Verbrauch und den Ladestand der Batterie in Prozent auf einer zweiten Achse; Netz, Batterieleistung und einzelne Verbraucher blendest du über Chips dazu. Der Ausschnitt in Sechs-Stunden-Blöcken entfällt. „Ganzen Tag als CSV“ lädt alle Werte des Tages im Minutentakt herunter
- Die Energie des Zeitraums steht als sechs Kennzahlen nebeneinander (PV-Erzeugung, Verbrauch, Netzbezug, Einspeisung, Autarkie, Kosten); Woche, Monat und Jahr zeigen darunter weiter die Balken. Die Sitzungen filterst du per Chip nach Gerät, die Dauer steht als „4 h 15 min“ und die Spalte „Preis“ entfällt
- Addons haben eine eigene Seite unter „Verwaltung → Addons“ mit den Reitern Installiert, Marketplace, Strategien und Kataloge. „Installiert“ zeigt deine Addons als Tabelle nach Art (Geräte & Dienste, Funktionen, Ansichten, Sprachen) mit Herkunft, Version, Geräten und Schalter; verfügbare Updates stehen als Hinweis darüber. „Addon hochladen“ und „Nach Updates suchen“ findest du oben im Seitenkopf
- Die Einstellungen sind eine Seite mit Karten: links Regelung (Probelauf als Schalter, Beenden mit Bestätigung, Takt und Sicherheitsverhalten auf einen Blick, „Bearbeiten“ im Dialog) und die letzten Entscheidungen mit „Alle anzeigen“, rechts Update (Release-Hinweise im Dialog), Backup, Historie, Standort und System (Logs im Dialog). Die Karte Regelung nennt, seit wann der Schattenbetrieb läuft oder an welchem Tag er endete
- „Benutzer“ unter „Verwaltung“ bündelt „Lesen ohne Anmeldung“ und die API-Tokens für Programme; ein neues Token legst du im Dialog an, die Liste zeigt die letzte Nutzung („vor 3 Stunden“), Widerrufen fragt nach
- „Mein Konto“ erreichst du über deinen Namen unten in der Seitenleiste bzw. unter „Mehr“: Passwort ändern, Sprache, Farben (Automatisch, Hell, Dunkel) und Abmelden
- Jedes Addon hat eine eigene Seite mit Einstellungen, Status, Berechtigungen, Version samt Kanal Stabil/Beta und „Entfernen“
- Im Marketplace suchst du über ein Suchfeld und filterst per Chip nach Art; die Addons stehen als Karten nebeneinander, darunter der Signaturstatus jedes Katalogs. Der Installationsdialog zeigt, was passiert und was das Addon darf, und aktiviert es gleich mit
- Die Reihenfolge der Strategien legst du jetzt unter „Addons → Strategien“ fest; dort schaltest du Strategien auch an und aus. Kataloge von Dritten verwaltest du im Reiter „Kataloge“

### Für Addon-Autoren

- Neue Theme-Tokens für getönte Flächen (z. B. `--voltgate-color-tint-primary`, `-success-subtle`, `-divider`), Schriftstufen (`--voltgate-font-size-caption` bis `-title`), das Gewicht `--voltgate-font-weight-heavy`, Radien (`-xs`, `-control`, `-modal`) und Layoutmaße (`--voltgate-layout-*`). Die bisherigen Tokens bleiben unverändert
- `@voltgate/ui`: neu sind `voltgate-icon` (Strich-Icons) und `voltgate-toggle` (Schalter). `voltgate-button` kennt die Variante `link`, `size="sm"` und `icon`, `voltgate-badge` die Variante `consumer`, `voltgate-card` den Slot `actions`, `voltgate-banner` die Slots `icon` und `actions`, `voltgate-mode-switch` `size="sm"`
- `@voltgate/ui`: neu sind `voltgate-page-header` (Seitenkopf mit Titel, Kurzbeschreibung, Brotkrume, Aktionen und Reitern), `voltgate-tabs` und `voltgate-avatar`; `voltgate-button` wird mit `href` zum Link. Seiten (`page`) zeichnen ihren Kopf selbst mit `voltgate-page-header` und geben `theme=${ctx.theme()}` mit; die Shell zeichnet nur Rahmen und Navigation
- Feste Routen `#/overview`, `#/history` und `#/devices`; Seiten von Addons bleiben unter `#/a/<addon-id>/…`. `ctx.navigate("/history")` öffnet den Verlauf. `#/a/view-overview` und `#/a/view-history` gibt es nicht mehr
- `ctx.timezone()` liefert die Zeitzone der Anlage, `GET /api/v1/system/info` das Feld `timezone`
- `AddonInfo.required` markiert Pflicht-Addons (`view-overview`, `view-history`); Deaktivieren und Entfernen antworten mit 409 `addon-required`
- `@voltgate/ui`: neu sind `voltgate-kpi` (Kennzahl), `voltgate-device-row` (Zeile eines Geräts mit Farbe der Funktion und Slot `control`) und `voltgate-dialog` (modal, mobil als Sheet); `voltgate-mode-switch` kennt `compact` (Pille) und eine Tönung je Option; `iconParts` zeichnet Icons in eigenen SVGs
- Karten im Slot `dashboard.card` stehen in einem Raster mit drei Spalten unter den Kennzahlen; `<voltgate-slot>` hat dafür den Eingang `lead` für die erste Zelle
- `@voltgate/sdk/view` exportiert `dayOf`, `startOfDay`, `endOfDay`, `addDays` und `timeOfDay` für Tage und Uhrzeiten in `ctx.timezone()`
- `@voltgate/ui`: neu sind `voltgate-chip` (Filter- und Reihen-Chips) und `tableStyles` (Tabellen im neuen Look); `voltgate-chart` zeichnet Reihen mit `axis: "percent"` auf einer zweiten Achse rechts (0–100 %), gestrichelt (`dash`) und mit Fläche (`fill`)
- `@voltgate/ui`: neu ist `voltgate-search` (Suchfeld); der Griff von `voltgate-sortable-list` ist ein Symbol; `voltgate-button` mit `collapse` zeigt auf dem Telefon nur sein Icon
- `ShadowStatus.endedAt` (`GET /api/v1/control/shadow`): Ende des letzten Probelaufs, solange keiner läuft; neues Layout-Token `--voltgate-layout-column` (400 px); der Slot `settings.section` steht als Karte in der rechten Spalte der Einstellungen
- `AddonInfo.strategies` nennt die Ids der Strategien eines Addons, auch wenn es inaktiv ist
- `GET /api/v1/history/series.csv` liefert Messreihen mit denselben Parametern wie `/api/v1/history/series` als CSV (Spalte `time` in der Zeitzone der Anlage, danach je Schlüssel der Mittelwert)
- Seiten können in `views[].icon` jedes Symbol von `voltgate-icon` nutzen (`VIEW_ICON_NAMES`). Dafür braucht das Manifest `engines.voltgate` ab `1.0.0-beta.21`. Plattform-API `1.0.0-beta.26`

## 0.5.0 (16.12.2026)

- Der Marketplace lädt den offiziellen Katalog von voltgate. Sein Index ist signiert; voltgate prüft die Signatur und zeigt einen abgelehnten oder nicht erreichbaren Katalog als Fehler an
- voltgate liegt jetzt öffentlich auf GitHub unter github.com/voltgate. Das Paket kannst du dort herunterladen, und Updates installierst du ab dieser Version direkt aus der Oberfläche (Einstellungen → System → Update); voltgate prüft die Signatur jedes Releases
- Beim Beenden während eines Katalog-Abrufs erscheint kein Fehler mehr im Log

## 0.4.0 (16.12.2026)

- Mehr Schutz im Browser: Die Oberfläche lässt sich nicht mehr in fremde Seiten einbetten, und Browser führen heruntergeladene Addon-Dateien nur noch als das aus, was sie laut Server sind. Das Einbetten per iframe, z. B. in Home Assistant, geht dadurch nicht mehr
- Mitmachen: `CONTRIBUTING.md` beschreibt Lizenz, Developer Certificate of Origin (`Signed-off-by` in jedem Commit) und die Übernahme von Addon-Code in den Core

### Für Addon-Autoren

- Fachlich ungültige Eingaben antworten mit 422 statt 400, z. B. ungültige Einstellungen (`settings-invalid`), ein ungültiger Anlagenbaum (`site-invalid`) oder ein ungültiges Manifest (`manifest-invalid`). 400 bleibt für Anfragen, die nicht zum Schema der Schnittstelle passen. Die Fehlercodes sind unverändert; der Test-Harness antwortet wie voltgate. Plattform-API `1.0.0-beta.20`
- Code, den `create-addon` erzeugt, steht unter MIT-0: Du wählst die Lizenz deines Addons frei, die mitgelieferte Apache-2.0 ist nur ein Vorschlag

## 0.3.0 (16.12.2026)

- Das Paket bringt keine Geräte-Addons mehr mit. Bereits installierte bleiben erhalten; neue kommen aus dem Marketplace. Shelly, Tapo, go-e, LG ESS, Tibber, Forecast.Solar und Benachrichtigungen erscheinen beim Hinzufügen eines Geräts in der Gruppe „Im Marketplace“, gefundene Shellys und LG ESS schlagen in der Inbox „Addon installieren“ vor
- Der Simulator ist nur noch Teil der Entwicklungsumgebung. Wer ihn schon installiert hat, behält ihn
- Die Geräte-Addons bekommen eigene Versionen und Release-Hinweise und können unabhängig von voltgate aktualisiert werden

## 0.2.0 (16.12.2026)

- „Gerät hinzufügen“ bietet Geräte aus dem Marketplace an: Gerätetypen nicht installierter Addons stehen in der Gruppe „Im Marketplace“, „Addon installieren“ führt über den Installationsplan direkt zum Formular. Ein nicht erreichbarer Katalog wird angezeigt, blockiert die Geräteseite aber nicht
- „Gefunden im Netzwerk“ schlägt passende Addons aus dem Marketplace vor und aktiviert installierte: Für ein Gerät ohne laufendes Addon erscheinen „Addon installieren“ bzw. „Addon aktivieren“, danach öffnet sich der Dialog „Gerät hinzufügen“ vorausgefüllt

## 0.1.0 (15.12.2026)

- Grundgerüst: Core-Server mit versionierter API (`/api/v1`, OpenAPI 3.2, WebSocket), Admin-Passwort beim ersten Start, Anmeldung, API-Tokens und Lesen ohne Anmeldung (abschaltbar)
- Weboberfläche für Handy und Desktop, hell und dunkel, Deutsch und Englisch
- Addons: Installation als ZIP (Stufe „Lokal“, mit Warnung), Aktivieren mit Bestätigung der Berechtigungen, Einstellungen als Formular (Gruppen, „Erweitert“, bedingte Felder, Secrets verschlüsselt), Löschen
- Geräte: Anlegen aus den Gerätetypen der Addons mit „Verbindung testen“, Liste mit Live-Werten und Qualität (aktuell, veraltet, Fehler), Detailansicht mit allen Werten und Befehlen; Befehle gelten erst als ausgeführt, wenn das Gerät den neuen Zustand meldet
- Anlage: Seite „Anlage“ mit Baum-Editor (Netzanschluss, Erzeuger, Speicher, Verbraucher, Messpunkte, Stromkreise mit Grenzen), Geräte per Auswahl anbinden, Reihenfolge per Drag-and-Drop oder Tastatur, Fehler direkt am Knoten
- Übersicht: Startseite mit Live-Energiefluss (Netz, PV, Batterie mit Ladestand, Verbraucher, Haus) und Karten anderer Addons, deren Reihenfolge sich anordnen lässt
- Addons können eigene Seiten, Karten und Bereiche in Geräte- und Systemansicht beitragen; ein fehlerhaftes Addon zeigt nur auf seiner Karte einen Fehler
- Regelung: verteilt den PV-Überschuss in der Reihenfolge der Prioritäten auf Steckdosen und Wallbox (Strom zwischen Mindest- und Höchststrom), mit Einschalt- und Ausschaltverzögerung, Mindestlaufzeit, Mindestpause, Sonnenanteil und Netztoleranz; die Batterie hat bis zu einem einstellbaren Ladestand Vorrang
- Seite „Verbraucher“: Modus Aus/Smart/An je Verbraucher, Leistung und verständliche Begründung jeder Entscheidung, Priorität per Drag-and-Drop, Regelparameter je Verbraucher; Karte für die Übersicht
- dry-run (bei Neuinstallation an): die Regelung entscheidet, schaltet aber nichts; ein Banner zeigt das an. Einstellungen unter „Einstellungen → Regelung“ mit Entscheidungs-Log der letzten 24 Stunden, filterbar nach Verbraucher
- Sicherheit der Regelung: Fehlt der Netzwert, bleibt eine Minute lang alles, danach gehen Verbraucher in ihren sicheren Zustand (einstellbar: aus, an, halten); ein Banner zeigt „Regelung pausiert“. Nicht erreichbare Geräte bekommen keine Befehle, und nach dem Start schaltet die Regelung erst nach zwei Zyklen
- Handschaltung am Gerät wird erkannt: Sie gilt bis zu einer Uhrzeit (Standard 00:00), bleibt bestehen (Standard bei Wallboxen) oder wird zurückgeschaltet; „Jetzt Smart“ beendet sie
- Grenzen für Stromkreise und Netzanschluss (Strom und Leistung): Die Regelung verteilt nie mehr, als die Grenzen zulassen
- Wallbox: Umschalten zwischen 1 und 3 Phasen nach Überschuss (mit Verzögerung) oder fest eingestellt
- Simulator: mitgeliefertes Addon mit einer virtuellen Anlage (Netz, PV, Batterie, Wallbox, Steckdosen, Hausverbrauch) zum Ausprobieren, mit Wetter und Fehlermodi
- Historie: Seite „Historie“ mit Tagesdiagramm (PV, Netz, Batterie, Haus und Verbraucher, einzeln ein- und ausblendbar, Ausschnitt in 6-Stunden-Schritten), Energie pro Tag, Woche, Monat und Jahr als Balken mit Autarkie, Eigenverbrauch und Kosten (mit Tarif); Werte werden gesammelt und nur alle 5 Minuten geschrieben, um die SD-Karte zu schonen
- Sitzungen: Jede Ladung der Wallbox (Anstecken bis Abstecken) und jede Laufzeit einer Steckdose mit Energie, Dauer, Sonnenanteil und Kosten; Liste mit Filter und Export als CSV
- Einstellungen → System: Bereich „Allgemein“ (Zeitzone, Standort, Schreibintervall und Aufbewahrung der Historie) und „Backup“ (Konfiguration exportieren und mit Vorschau importieren, Historie herunterladen)
- Diagramme werden auf Handys mit hoher Pixeldichte richtig groß dargestellt
- Geräte im Netzwerk finden: Die Geräteseite zeigt „Gefunden im Netzwerk“ (per mDNS, beim Start, alle 10 Minuten und auf Knopfdruck); „Hinzufügen“ öffnet den Dialog fertig ausgefüllt, „Ignorieren“ blendet ein Gerät dauerhaft aus
- Shelly: Schalter mit Leistungsmessung und Zähler (Pro 3EM, Pro EM, Plus PM Mini u. a.), Gen1 und Gen2+, mit und ohne Passwort; „Verbindung testen“ zeigt Modell, Generation und Firmware
- Tapo-Steckdosen (P100, P110, P115): Schalten und Leistung; voltgate erkennt selbst, ob die Firmware KLAP oder das neuere TPAP spricht, und zeigt das Protokoll in der Gerätedetailansicht
- go-e Charger: Wallbox über die lokale HTTP-API v2 mit Freigabe, Ladestrom, Umschalten zwischen 1 und 3 Phasen und Zähler; „Verbindung testen“ erinnert daran, die API in der go-e-App zu aktivieren
- LG ESS Home 8/10 und Home 15: PV, Batterie mit Ladestand und Netz über die lokale Schnittstelle; ab Firmware-Build 7430 lässt sich die Batterie steuern (normal, halten, laden). „Verbindung testen“ zeigt Firmware und Steuerbarkeit
- Tibber: Strompreise je Viertelstunde für heute und – ab etwa 13 Uhr – morgen, mit einer Preiskarte in der Übersicht; Netzzähler Tibber Pulse über die Tibber-Cloud oder, ausfallsicher, direkt von der Pulse-Bridge im lokalen Netz
- Gerätedialog: Gerätetypen zeigen einen Hinweis zur Einrichtung, empfohlene Typen sind gekennzeichnet
- Debian-Paket für Raspberry Pi (arm64) und PC (amd64) mit eigener Node-Laufzeit: läuft als Dienst `voltgate`, startet bei einem Hänger von selbst neu und weicht auf Port 8080 aus, wenn Port 80 schon belegt ist (z. B. durch evcc-addons). `sudo voltgate reset-password` setzt das Admin-Passwort zurück
- Update aus der Oberfläche unter „Einstellungen → System → Update“: zeigt die verfügbare Version mit Release-Hinweisen und installiert sie mit Fortschrittsanzeige. Releases sind signiert; startet die neue Version nicht sauber, kehrt voltgate automatisch zur alten Version mit den alten Daten zurück und zeigt den Grund an
- Eine Datenbank aus einer neueren Version wird nicht mehr verwendet: voltgate startet dann nicht und meldet „Datenbank stammt von einer neueren Version“
- Strategien: Funktions-Addons steuern Verbraucher und Speicher über Vorgaben mit Begründung. Die Reihenfolge der Strategien (bei Widersprüchen gilt die obere) lässt sich unter „Einstellungen → Regelung“ ziehen; Modus An/Aus eines Verbrauchers geht immer vor. „Verbraucher“ zeigt die wirksame Vorgabe mit Strategie und Ablauf, das Entscheidungs-Log Vorgaben und Speichermodus
- Strategie Strompreis (mitgeliefert, inaktiv): schaltet Verbraucher unter einer Preisgrenze ein (Wallbox mit Mindestleistung) und sorgt für eine Laufzeit pro Tag bis zu einer Uhrzeit, gelegt auf die günstigsten Viertelstunden; Laufzeit mit PV zählt mit
- Strategie Batterie (mitgeliefert, inaktiv): hält den Speicher, solange z. B. die Wallbox lädt, lädt ihn unter einer Preisgrenze bis zu einem Ladestand aus dem Netz und gibt Verbraucher ab einem Ladestand frei (mit Hysterese); eingestellt direkt am Speicher in „Anlage“ bzw. am Verbraucher
- Simulator: simulierter Stromtarif mit einstellbaren Stundenpreisen
- PV-Prognose mit Forecast.Solar (mitgeliefert, inaktiv): eine Dachfläche pro Gerät mit Neigung, Ausrichtung und Leistung, Standort aus den System-Einstellungen; die Abfragen werden über alle Flächen verteilt (höchstens 10 pro Stunde ohne API-Key). Die Karte in der Übersicht zeigt „Heute noch X kWh“ und den Verlauf für morgen
- Strategie Ladeplan (mitgeliefert, inaktiv): lädt bis zu einer Uhrzeit eine Energiemenge, einmalig oder an gewählten Wochentagen. Der Plan rechnet mit der PV-Prognose und dem üblichen Hausverbrauch der letzten 7 Tage und legt den Rest in die günstigsten Netz-Zeiten (ohne Tarif in die letzten vor der Uhrzeit); liegt er zurück, beginnt er früher. Der Verbraucher zeigt z. B. „20 kWh bis 07:00 · voraussichtlich 12 kWh PV, 8 kWh Netz ab 02:15“
- Benachrichtigungen (mitgeliefert, inaktiv) über ntfy, Telegram oder Webhook mit „Testnachricht senden“: Ladung beendet, Gerät länger als 10 Minuten nicht erreichbar, Regelung pausiert, Update verfügbar, Addon ausgefallen, Ladeplan verfehlt; je Kanal ein- und ausschaltbar, mit Ruhezeit und Sprache
- Simulator: simulierte PV-Prognose aus dem Wetter-Szenario, mit einstellbarem Fehler
- Jedes Addon läuft abgeschottet in einem eigenen Worker oder Prozess; hängt oder abstürzt es, startet voltgate es mit wachsender Wartezeit neu und zeigt den Status mit Fehler an
- Marketplace: Addons aus signierten Katalogen suchen (Kategorie, Kanal), mit Abhängigkeiten installieren und aktualisieren; vor der Installation zeigt ein Dialog, was installiert wird, mit Stufe und Berechtigungen. Addons von Dritten sind deutlich gekennzeichnet, inkompatible Addons nennen den Grund
- Kataloge von Dritten lassen sich mit URL und Public Key hinzufügen; ein Katalog mit falscher Signatur wird abgelehnt und die Meldung angezeigt
- Addon-Updates: Die Addon-Liste zeigt verfügbare Updates; pro Addon lässt sich der Kanal „Stabil“ oder „Beta“ wählen. Updates, die andere Addons brechen würden, werden verweigert
- Sprachpakete: Weitere Sprachen lassen sich als Addon installieren und erscheinen in der Sprachauswahl
- Für Addon-Entwickler: `npx @voltgate/create-addon` legt ein Addon-Projekt an (Vorlagen Gerät, Strategie, Karte und Sprachpaket) mit Tests ohne Hardware, Linting und CI. `npm run dev` startet voltgate mit Simulator und dem eigenen Addon und lädt es bei jeder Änderung neu, `npm run package` erzeugt die ZIP samt Lizenzen und den Eintrag für den Katalog. Die Anleitung steht in `docs/addon-development.md`
- Umstieg von evcc: Anleitung mit Checkliste in `docs/migration-from-evcc.md` (Schattenbetrieb neben evcc, Vergleich des Entscheidungs-Logs, Umschalten auf Port 80, Rückweg). Im Probelauf zeigt die Übersicht „Schattenbetrieb seit N Tagen“ mit der Zahl der Entscheidungen der letzten 24 Stunden und einem Link zur Checkliste
- evcc-Import (Marketplace bzw. ZIP, nicht mitgeliefert): übernimmt aus einer hochgeladenen `evcc.db` den Verlauf je Viertelstunde, die Tagesenergie mit Netzkosten und die Ladevorgänge. Die Seite erklärt das Kopieren der Datei, schlägt die Zuordnung von Ladepunkten und Verbrauchern nach Namen vor, zeigt eine Vorschau, den Fortschritt und einen Bericht. Vorhandene Werte bleiben erhalten, ein zweiter Import überspringt doppelte Zeilen; eine `evcc.db` mit unbekanntem Schema wird mit den fehlenden Spalten abgelehnt
- Für Addon-Entwickler: `ctx.history.import` schreibt 15-Minuten-Energie, Tagesenergie und Sitzungen (mit `permissions.history: "write"`); `ctx.api` in Views kann Dateien hochladen, der Worker-Harness bietet `upload()` und `imported`
