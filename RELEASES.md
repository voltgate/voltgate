# Releases

## Unveröffentlicht

## 0.37.0 (02.01.2027)

- Übersicht: Läuft ein Gerät mit weniger als 10 W, etwa eine Lichterkette, sagt das Popup jetzt, dass du die Nennleistung eintragen musst, damit Smart es schalten kann. Bisher stand dort, voltgate lerne die Leistung beim ersten Lauf, was bei so kleinen Verbrauchern nicht passiert
- Neu: Unter **Haus → Elektrik** trägst du am Netzanschluss die Vergütung für Einspeisung ein, die dein Netzbetreiber zahlt. Ändert sie sich später, kommt ein weiterer Satz „ab Datum“ dazu
- Übersicht: Die Kachel „Netz“ zeigt beim Einspeisen jetzt diese Vergütung, ohne Eintrag nur „Einspeisung“. Bisher stand dort der Preis deines Stromtarifs, der nur für den Bezug gilt
- Verlauf: Neben „Kosten“ steht jetzt der Erlös deiner Einspeisung, bei Tag, Woche, Monat und Jahr und in der Karte zu den Balken. Er zählt jeden Tag mit der Vergütung, die an ihm galt, auch für vergangene und importierte Tage. Ohne Vergütung bleibt der Verlauf wie bisher. Zeiten mit negativen Börsenpreisen zieht voltgate nicht ab, maßgeblich ist die Abrechnung deines Netzbetreibers

### Für Addon-Autoren und API-Nutzer

- `GET /api/v1/house` liefert die Vergütung als `feedIn` (`[{from, price}]` in ct/kWh, `from: null` = von Anfang an, bei älteren Cores fehlt das Feld). `PUT /api/v1/house/feed-in` ersetzt sie (Admin)
- `@voltgate/sdk/view` enthält `feedInPriceAt(rates, day)` für den Satz an einem Tag. `tariff.prices@1` ist der Preis für den Bezug und gilt nicht für Einspeisung
- `GET /api/v1/history/energy`: `totals` und `buckets` enthalten `earnings`, den Erlös in `currency`, ohne Tarif in Euro. Ohne Vergütung und in den Stunden eines Tages ist er `null`, bei älteren Cores fehlt das Feld

## 0.36.3 (02.01.2027)

- „Netzladen nach Prognose“ plant wieder, wenn du viele Geräte und einige Wochen Verlauf hast, zum Beispiel nach dem Übernehmen der Historie aus evcc. Bisher blieb es bei „Verlauf wird geladen“, und der Speicher lud nicht aus dem Netz. Hast du deshalb „Verlauf“ verkürzt, kannst du wieder 28 Tage einstellen
- Lässt sich der Verlauf nicht laden, steht das jetzt auch so an der Strategie, samt Hinweis auf den nächsten Versuch

### Für Addon-Autoren und API-Nutzer

- `LoadProfile` teilt Abfragen mit vielen Reihen auf, damit jede Antwort unter der Grenze von 1 MiB je RPC-Nachricht bleibt. Bisher schlug das Laden dann mit `rpc-too-large` fehl

## 0.36.2 (02.01.2027)

- Übersicht → „Favoriten & Aktiv“: Am Desktop passen jetzt fünf Geräte in die Karte, auf dem Handy bis zu vier. Dafür sind die Linien zwischen den Geräten und der Kasten um „Außerdem an“ weggefallen. Favoriten stehen weiter oben und tragen den Stern
- Der Schalter für An und Smart zeigt den Modus jetzt als Wort und in Farbe: „An“ grün, „Smart“ gelb und „Aus“ grau. Bisher war „Aus“ nur daran zu erkennen, dass kein Knopf gefüllt war. Bedient wird er wie bisher. Das gilt in der Übersicht, in der Geräteliste und auf der Seite des Geräts; auf dem Handy und in schmalen Fenstern zeigt er nur Symbole und Farbe
- Auch die Pille mit dem Modus auf der Seite eines Geräts und im Popup der Übersicht hat jetzt die Farben des Schalters

### Für Addon-Autoren und API-Nutzer

- `voltgate-mode-buttons`: Optionen nehmen zusätzlich `tone` (Farb-Token, dazu gehört `<tone>-subtle`) und `offLabel` (Wort auf dem Knopf, solange `off-value` gilt). Der gewählte Knopf zeigt sein `label` jetzt als Wort. `consumerModeButtons(label)` ruft `label` auch mit `off` auf
- Neue Farb-Tokens `--voltgate-color-smart` und `--voltgate-color-smart-subtle`, dazu die Variante `smart` von `voltgate-badge`

## 0.36.1 (02.01.2027)

- Schaltest du ein Gerät direkt am Gerät oder in der App des Herstellers, zieht der Schalter in der Übersicht, in der Geräteliste und auf der Seite des Geräts jetzt nach. Bisher zeigte er weiter den in voltgate gewählten Modus

## 0.36.0 (01.01.2027)

- Historie aus evcc übernehmen: Ladevorgänge, die voltgate im Schattenbetrieb schon selbst aufgezeichnet hat, erscheinen danach nicht mehr doppelt
- Historie aus evcc übernehmen: Tage, die voltgate nur teilweise aufgezeichnet hat, zum Beispiel der Tag der Installation, zeigen danach die Energie des ganzen Tags. Bisher fehlten die Stunden davor in Tag, Woche, Monat und Jahr

### Für Addon-Autoren und API-Nutzer

- `ctx.history.import` lässt Sitzungen aus, deren Dauer mindestens zur Hälfte durch Sitzungen desselben Verbrauchers abgedeckt ist, die nicht vom eigenen Addon stammen. Sie zählen in `skipped.sessions`. Fehlt einem gespeicherten Tag gegenüber seinen Viertelstunden nach dem Import Energie, gilt deren Summe. Sende darum die Viertelstunden vor den Tagen. Das Schema bleibt gleich (Plattform-API `1.0.0-beta.82`)

## 0.35.0 (01.01.2027)

- Übersicht → „Favoriten & Aktiv“: Das Popup eines Geräts zeigt im Kopf jetzt Symbol, Raum, aktuelle Leistung und den Modus. Auf dem Handy öffnet es sich als Blatt am unteren Rand und ist nur so hoch wie nötig
- Übersicht → Hausbatterie: Das Popup zeigt den geplanten Ladestand der nächsten 24 Stunden als Kurve, mit Netzladen, Aufheben und Sonne. Darüber steht in einem Satz, was als Nächstes passiert, darunter Netzladen, Ladeziel, Bedarf und PV. Mit Maus, Finger oder Pfeiltasten liest du Ladestand und Strompreis je Viertelstunde ab. Dafür muss „Netzladen nach Prognose“ aktiv sein
- Übersicht → Hausbatterie: Geht eine andere Strategie vor, zum Beispiel „Netzladen nach Preis“, weist das Popup darauf hin. Sind die Preise für morgen noch nicht bekannt, endet die Kurve dort und der Rest ist schraffiert
- Übersicht → Hausbatterie: Ohne Plan zeigt das Popup den aktuellen Ladestand und den Grund. Ist der Ladestand veraltet, steht dabei, von wann er ist

### Für Addon-Autoren und API-Nutzer

- `voltgate-dialog` hat die neuen Slots `icon`, `subheading` und `status` für den Kopf. Ohne sie sieht der Dialog aus wie bisher
- Strategien für Speicher können in `outlook` mit `storage` ihren geplanten Ladestand liefern (Plattform-API `1.0.0-beta.80`). Wer das Feld liefert, hebt `engines.voltgate` auf `>=1.0.0-beta.80`. Strategien ohne das Feld funktionieren unverändert

## 0.34.2 (01.01.2027)

- Seitenleiste: Ist sie eingeklappt, sind die Initialen auf dem Knopf „Mein Konto“ nicht mehr unterstrichen
- Gerät → „Vorschau · nächste 24 h“: Die Linie „bisher gespeichert“ ist in der Legende jetzt gestrichelt wie im Diagramm
- Speicher → „Regelung“ → „Bearbeiten“: „Halten, solange läuft“ zeigt nur noch die ausgewählten Geräte als Pillen. Weitere wählst du rechts über „+9 weitere“, ein Klick auf eine Pille entfernt das Gerät. Kapazität, Reserve, Ladeleistung und Phasen stehen jetzt immer da, „Erweitert“ entfällt
- Gerät: Der Stern auf dem Knopf „Favorit“ sitzt jetzt auf einer Höhe mit dem Text und hat etwas Abstand
- Gerät → „Technik“ → „Verbindung“: Andere Geräte derselben Verbindung stehen als eigene Zeile „Weitere“ in der Liste

### Für Addon-Autoren und API-Nutzer

- `voltgate-form` zeigt Felder `nodeRef` mit `multiple` als Pillen mit Menü statt als Liste von Häkchen
- `@voltgate/ui` hat den neuen Baustein `voltgate-more-menu`: Knopf „+9 weitere“ mit einem Menü der übrigen Einträge (Plattform-API `1.0.0-beta.79`)
- `voltgate-button` hat den neuen Slot `icon` für ein eigenes Symbol vor dem Text, z. B. `voltgate-star` (ab `1.0.0-beta.79`)

## 0.34.1 (01.01.2027)

- Wallbox: Steht „Phasen“ auf „Automatisch“ und lädt die Wallbox noch nicht, wählt voltgate die passende Phasenzahl sofort. Bei wenig Überschuss beginnt das Laden jetzt nach gut einer Minute mit einer Phase (ab etwa 1,4 kW). Bisher wartete voltgate davor 5 Minuten. Beim Laden gilt weiter die Zeit unter „Phasenwechsel nach“
- Wallbox: Startest du das Laden am Gerät oder in der App der Wallbox, lässt voltgate den dort eingestellten Strom stehen und senkt ihn nur, wenn eine Grenze es verlangt. Bisher stellte voltgate auf volle Leistung. Für volle Leistung schalte in voltgate auf „An“
- Wallbox: „Einschalten ab Überschuss“ nennt jetzt die Schwelle für eine Phase, wenn die Wallbox umschalten kann. Wartet ein Phasenwechsel noch, steht zum Beispiel „Wechselt in 120 s auf 1 Phase“ als Begründung da

### Für Addon-Autoren und API-Nutzer

- `ConsumerStatus.manual` und `AssetOutlook.manual` haben das neue optionale Feld `current`: der am Gerät eingestellte Ladestrom einer von Hand gestarteten Wallbox (Plattform-API `1.0.0-beta.78`)

## 0.34.0 (01.01.2027)

- Netzladen nach Prognose: voltgate rechnet jetzt damit, dass der Speicher PV- und Netzstrom zusammen nur mit seiner Ladeleistung aufnimmt. Bei Sonne plant es deshalb mehr günstige Viertelstunden ein, statt zu wenig zu laden
- Netzladen nach Prognose: Das Laden endet nicht mehr zu früh, wenn gleichzeitig die PV lädt, und die Begründung nennt keinen Beginn mehr, der gerade schon vorbei ist
- Speicher: Neues Feld „Phasen“ in der Karte „Regelung“ unter „Erweitert“. Ist dein Speicher dreiphasig angeschlossen, trag hier „3 Phasen“ ein, sofern das Gerät es nicht selbst meldet. voltgate rechnet die Last am Netzanschluss dann richtig und schaltet beim Netzladen keine Verbraucher mehr unnötig ab
- Netzladen: Wird der Netzanschluss zu stark belastet, beendet voltgate zuerst das Netzladen und lässt deine Geräte an. Frühestens nach 5 Minuten lädt der Speicher weiter, wenn genug Platz ist. Reicht der Platz nie, obwohl der Anschluss es hergäbe, prüfe am Speicher das Feld „Phasen“
- Log-Level „Debug“: Das Journal ist deutlich kleiner. Entscheidungen stehen nur noch beim Wechsel darin, dazu alle 15 Minuten der volle Stand. Neu sind der Plan von „Netzladen nach Prognose“ je Viertelstunde und, auch bei „Info“, Beginn und Ende jedes Netzladens mit der Energie aus Netz und PV

### Für Addon-Autoren und API-Nutzer

- `battery@1` hat den neuen optionalen Datenpunkt `phases` (1 oder 3), `StorageSettings` das gleichnamige Feld (`"1"` oder `"3"`). Melde `phases` nur, wenn der Anschluss des Geräts sicher bekannt ist (Plattform-API `1.0.0-beta.77`)
- `changeLog` nimmt die Felder auch als Funktion an. Zusammen mit `{ state }` läuft sie nur, wenn die Zeile wirklich geschrieben wird

## 0.33.0 (31.12.2026)

- Speicher: Neue Option „Reserve aus dem Netz halten“ in der Karte „Regelung“ unter „Erweitert“. Ein Speicher verliert auch im Stillstand Energie und kann so unter die Reserve fallen. Ist die Option an, lädt voltgate ab 2 Prozentpunkten unter der Reserve kurz aus dem Netz nach, unabhängig vom Strompreis. Standardmäßig ist sie aus

### Für Addon-Autoren und API-Nutzer

- `StorageSettings` hat das neue optionale Feld `keepReserve` („Reserve aus dem Netz halten“). Ist es an, kann der Core einen Speicher auch bei der Vorgabe `normal` kurz auf `charge` setzen. Voraussetzung ist, dass das Gerät `battery@1/reserveSoc` meldet (Plattform-API `1.0.0-beta.76`)

## 0.32.2 (31.12.2026)

- Netzladen nach Prognose: Ein leerer Speicher lädt jetzt auch dann in den günstigen Stunden, wenn die PV den Verbrauch den ganzen Tag nicht deckt, zum Beispiel im Winter. Bisher plante voltgate in diesem Fall kein Netzladen und meldete „Preisabstand zu klein“, auch bei großem Preisabstand. Bei langsam steigenden Preisen wägt voltgate jetzt außerdem alle Stunden gemeinsam ab, statt nur die nächste teure
- Netzladen nach Prognose: Der Plan reicht jetzt so weit, wie Strompreise und PV-Prognose vorliegen, höchstens 48 Stunden. Bisher endete er nach 24 Stunden. So lädt der Speicher zum Beispiel am Sonntagmittag schon für den teuren Montagabend. Die Vorschau zeigt weiter die nächsten 24 Stunden; beginnt das Netzladen erst danach, steht bei der Strategie „Netzladen ab morgen 15:00“

## 0.32.1 (31.12.2026)

- Regelung: Eine Wallbox ohne Auto oder mit voll geladenem Auto zählt an den Grenzen von Netzanschluss und Stromkreisen nicht mehr mit ihrem eingestellten Strom. Bisher rechnete voltgate sie mit bis zu 16 A ein, solange sie freigegeben war, und schaltete deshalb andere Geräte mit „Begrenzt durch Netzanschluss“ ab, obwohl genug Platz war
- Regelung: Ist eine Grenze überschritten, bleiben jetzt auch Geräte aus, deren Leistung voltgate nicht kennt, zum Beispiel eine Lichterkette unter 10 W ohne eingetragene Nennleistung. Bisher gingen sie im Modus **An** alle 5 Minuten kurz an und gleich wieder aus
- Regelung: Eine Wallbox ohne eigene Leistungsmessung, an der kein Auto lädt, verdeckt eine Überschreitung am Netzanschluss nicht mehr, und ihr eingestellter Strom zählt nicht mehr als verfügbarer Überschuss

## 0.32.0 (30.12.2026)

- Verlauf: Die Karte **Leistung** zeigt nur noch die eingeblendeten Kurven als Pills, ein Klick blendet eine aus. Alle anderen findest du hinter „+9 weitere“, bei den Geräten mit dem größten Verbrauch des Tages zuerst. Der Titel steht jetzt immer oben links, egal wie viele Zeilen die Pills brauchen
- Diagramme: Wechselst du bei offener Seite zwischen Hell und Dunkel, passen sich Gitterlinien, Beschriftung und Kurven jetzt sofort an

## 0.31.0 (30.12.2026)

- Verlauf: Fährst du mit der Maus über das Tagesdiagramm, siehst du die Werte zu dieser Uhrzeit: beim Haus alle eingeschalteten Reihen, bei den Geräten die sechs größten Verbraucher und den Rest zusammengefasst. Mit den Pfeiltasten geht es auch ohne Maus, und Screenreader lesen die Werte vor
- Verlauf: Ziehst du mit der Maus über das Tagesdiagramm, summiert voltgate den Zeitraum: Dauer, kWh je eingeschalteter Reihe, Änderung des Ladestands, Netzbezug und Autarkie, bei den Geräten den Verbrauch je Gerät. Mit der Tastatur geht es mit Umschalt und den Pfeiltasten. Der Zeitraum bleibt stehen, bis du klickst, Esc drückst oder blätterst. Die Summen kommen aus Minutenwerten und können leicht von der Karte **Energie** abweichen
- Verlauf: Bei Woche, Monat und Jahr geht beides auch an den Balken. Du siehst PV, Eigenversorgung, Netzbezug, Verbrauch, Autarkie und mit Tarif die Kosten für einen Tag oder Monat, beim Ziehen für mehrere zusammen
- Verlauf auf dem Handy: Wischst du über Kurve oder Balken, stehen die Werte in einer festen Zeile darüber und bleiben dort, wenn du loslässt. Hältst du kurz und ziehst dann, summiert voltgate den Zeitraum. Tippen hebt ihn auf, senkrechtes Wischen scrollt wie gewohnt die Seite. Die Balken eines Monats passen jetzt immer in die Breite
- Verlauf: Das Tagesdiagramm zeigt immer die Uhrzeit des Hauses, auch wenn dein Gerät in einer anderen Zeitzone ist

### Für Addon-Autoren und API-Nutzer

- `voltgate-chart` kann Werte am Zeiger zeigen: `describe` bekommt die Auswahl und liefert Titel und Zeilen der Karte, dazu gehören `label` (Name für Screenreader) und `step` (Werte je Pfeiltaste). Ziehen wählt einen Zeitraum, den `voltgate-range` meldet und `range` setzt. Unter 760 px Fensterbreite stehen die Werte fest über der Kurve: `hint` ist der Text ohne Auswahl, `reserve` hält die Höhe fest. Ohne `describe` bleibt das Diagramm, wie es war. `timezone` setzt die Zeitzone der Zeitachse (Plattform-API `1.0.0-beta.75`)
- Neu in `@voltgate/ui`: `voltgate-readout` und `RangePointerController` für eigene Diagramme mit derselben Bedienung
- Neu in `@voltgate/sdk/view`: `energyRatios` rechnet Autarkie und Eigenverbrauch wie der Core

## 0.30.2 (30.12.2026)

- Addons: Der Hinweis auf verfügbare Updates hat jetzt immer den Knopf **Alle aktualisieren**, und jedes Addon darin ist ein Link auf seine Seite, auch wenn nur noch ein Update offen ist. Dort stehen die Release-Hinweise. Schlägt ein Update fehl, laufen die übrigen weiter

## 0.30.1 (30.12.2026)

- Update: Erscheint eine neue Version, während die Einstellungen offen sind, bietet die Karte **Update** sie nach dem Klick auf „Auf … aktualisieren“ gleich an. Bisher blieb der Knopf mit der alten Version stehen, bis du die Seite neu geladen hast

## 0.30.0 (30.12.2026)

- Auf der Seite eines Geräts stehen die Strategien ohne Nummer vor dem Namen. Sie zählte alle Strategien im Haus und begann deshalb oft nicht bei 1. Die Reihenfolge siehst und änderst du weiter unter **Addons → Strategien**
- Auf der Seite eines Geräts ist der Bereich **Technik** aufgeräumt: Die Karte **Verbindung** zeigt oben „Verbindung: verbunden“ und „Status: aktiv“. Aktivieren und deaktivieren kannst du die Verbindung jetzt unter **Bearbeiten**
- **Befehle senden** steht unten in der Karte **Messwerte** und öffnet ein eigenes Fenster. „Einschalten“ und „Ausschalten“ senden direkt
- Der Knopf „Weiteres Gerät dieser Verbindung“ ist weg. Kann eine Verbindung noch ein Gerät tragen, zeigt die Karte **Verbindung** wie bisher einen Hinweis mit **Gerät anlegen**

## 0.29.0 (30.12.2026)

- Neu: voltgate merkt, wann ein Gerät fertig ist, auch wenn die Steckdose an oder das Auto angesteckt bleibt. Auf der Seite eines Geräts stellst du in der Karte **Benachrichtigungen** ein, ob „Gestartet“, „Fertig“, „Nicht erreichbar“ und „Ladeplan verfehlt“ nie, nur einmal oder immer gemeldet werden. „Nur einmal“ gilt für den laufenden bzw. nächsten Lauf und steht danach wieder auf „Aus“
- „Gestartet“ und „Fertig“ sind anfangs aus, „Nicht erreichbar“ und „Ladeplan verfehlt“ an. „Gestartet“ und „Fertig“ kann jeder angemeldete Benutzer ändern, alles andere nur ein Admin
- Fertig ist ein Gerät, wenn es 5 Minuten lang höchstens 10 W braucht, eine Wallbox, wenn das Auto 5 Minuten lang „fertig geladen“ meldet. Kommt die Meldung zu früh oder nie, ändere die Werte als Admin in derselben Karte über **Bearbeiten**
- Damit die Einstellungen je Gerät gelten, brauchst du die nächste Version des Addons **Benachrichtigungen** (2.0.0). Die bisherige arbeitet wie gewohnt weiter und kennt die Einstellungen je Gerät nicht. Hast du dort „Weitere Ereignisse von Addons“ eingeschaltet, meldet sie „Gestartet“ und „Fertig“ von allen Verbrauchern
- „Nicht erreichbar“ nennt jetzt alle Geräte, die an der ausgefallenen Verbindung hängen
- Das Backup enthält die Benachrichtigungen je Gerät. Bei älteren Backups gelten die Vorgaben

### Für Addon-Autoren und API-Nutzer

- Ereignisse nennen in `assets` die betroffenen Geräte und in `notify`, ob sie nach den Einstellungen des Nutzers zugestellt werden sollen. Ein Addon, das Meldungen zustellt, wertet `notify` aus und meldet mit `ctx.notifications.status(channels)`, wie viele Kanäle Meldungen der Geräte annehmen (Plattform-API `1.0.0-beta.74`, siehe „Meldungen zustellen“ in der Addon-Doku)
- `ctx.events.emit` nimmt als viertes Argument `{ assets }`
- Neu: `GET /api/v1/assets/:id/notifications`, `PUT …/notifications/rules/:kind`, `PUT …/notifications/run` und das WS-Thema `notifications`. `canSetNotification` aus `@voltgate/sdk/view` sagt, ob die Sitzung eine Meldung ändern darf
- Neue Ereignisse `consumer.started` und `consumer.finished`: Ein Verbraucher hat angefangen zu arbeiten bzw. ist fertig, auch wenn seine Steckdose an oder das Auto angesteckt bleibt. `session.started` und `session.ended` sind unverändert

## 0.28.0 (29.12.2026)

- Backup importieren: Stammt das Backup von einer anderen Installation, startet voltgate danach wieder. Betroffene Geräte zeigen einen Fehler, bis du ihre Zugangsdaten neu eingibst. Vorher startete voltgate nicht mehr
- Übersicht: Änderst du die Reihenfolge der Strategien, zeigt „Verhalten im Modus Smart“ sie jetzt sofort. Vorher stand dort bis zu 30 Sekunden die alte
- Klickst du beim Speichern, Löschen, Installieren oder Anmelden sehr schnell zweimal, sendet voltgate die Aktion nur noch einmal

### Für Addon-Autoren und API-Nutzer

- Neue Tokens für kleine Abstände in dichten Listen und Tabellen: `--voltgate-space-0-5` (2 px), `--voltgate-space-1-5` (6 px) und `--voltgate-space-2-5` (10 px). voltgate 0.27.0 und älter kennt sie nicht, gib deshalb einen Ersatzwert an, z. B. `var(--voltgate-space-1-5, 6px)`

## 0.27.0 (29.12.2026)

- Update: Lehnt voltgate ein Update ab, nennt es jetzt den Grund in deiner Sprache, z. B. dass schon ein Update läuft oder dass es inzwischen eine neuere Version gibt. Lässt sich das Release nicht laden oder prüfen, steht genau das da und nicht mehr „kein neueres Release“
- Scheitert die Suche nach Updates oder lässt sich ein Katalog nicht laden, steht der Grund jetzt in deiner Sprache da, auch unter „Gerät hinzufügen“. Die genaue Ursache klappst du unter „Technische Details“ auf
- Scheitert ein Update oder rollt voltgate es zurück, steht auch dieser Grund in deiner Sprache in der Karte „Update“, z. B. dass sich die neue Version nicht rechtzeitig gemeldet hat
- Kataloge: Ist ein Katalog beim Hinzufügen nicht erreichbar, sagt voltgate das jetzt auch so. Vorher hieß es, der Katalog sei abgelehnt
- Fehlermeldungen in Übersicht und Verlauf zeigen Angaben wie Namen und Zeiten jetzt richtig an. Vorher standen dort manchmal Platzhalter wie `{name}`
- Übersicht: Meldet PV, Netz oder Batterie keine neuen Werte mehr, zeigen Kacheln und Energiefluss den letzten Wert jetzt gedämpft mit dem Hinweis „veraltet“, auch beim Verbrauch. Geht dein Wechselrichter nachts offline, stehen dort 0 W ohne Hinweis
- Verlauf: Fällt ein Gerät aus, fließt sein alter Wert nicht mehr in den Hausverbrauch ein. Ohne aktuelle Werte von Netz, PV oder Batterie bleibt dort eine Lücke. Eine ausgesteckte Steckdose wird nicht mehr vom Hausverbrauch abgezogen. Schon gespeicherte Werte bleiben, wie sie sind
- Verlauf: Hast du mehrere Speicher, speichert voltgate den Ladestand nur noch, wenn alle aktuelle Werte melden. Vorher galt der Mittelwert der übrigen
- Haus: Die Raum-Kacheln zählen nur noch Geräte mit aktuellen Werten zur Leistung
- Wallbox: Die Karte „Regelung“ zeigt jetzt, ab welchem Überschuss sie einschaltet, z. B. „4,1 kW (Mindestleistung der Wallbox)“. Bei Geräten, die voltgate nicht schalten darf, steht dort „–“
- Speicher: Die Karte „Regelung“ zeigt Kapazität und Reserve „vom Gerät“ nur noch, solange der Speicher aktuelle Werte meldet. So rechnen auch die Strategien. Sonst steht dort der Standardwert bzw. „–“
- Gerät hinzufügen: Sendest du das Formular „Einordnen“ sehr schnell zweimal ab, legt voltgate die Geräte nur noch einmal an
- API-Tokens: Ein Doppelklick auf „Token anlegen“ legt nur noch ein Token an. Vorher entstand ein zweites, das du nie zu sehen bekamst. Steht in deiner Liste ein Token doppelt, das nie benutzt wurde, kannst du es widerrufen
- Backup importieren: „Übernehmen“ importiert nur noch genau das Backup, dessen Vorschau du siehst. Wähltest du nach einer gültigen Datei eine zweite, deren Vorschau scheiterte, blieb der Knopf bisher aktiv und voltgate importierte die zweite Datei
- Einstellungen: In der Karte „Historie“ kannst du Schreibintervall und Aufbewahrung wieder speichern. Bisher tat „Speichern“ dort nichts
- Haus: Lässt sich die Zahl der Etagen oder „unterste ist Keller“ nicht ändern, etwa weil auf der Etage noch Räume sind, zeigen Zähler und Schalter wieder den gespeicherten Stand
- Einstellungen: Lässt sich das Log-Level nicht ändern, steht die Auswahl wieder auf dem gespeicherten Level

### Für Addon-Autoren und API-Nutzer

- `error` an Katalogen (`GET /api/v1/catalogs`) und in `errors` von `GET /api/v1/marketplace/device-types` ist jetzt ein Objekt `{code, message, details}` statt eines Textes. `checkError` in `GET /api/v1/platform` enthält zusätzlich `details`
- Der Grund eines gescheiterten oder zurückgerollten Updates steht in `GET /api/v1/platform` als Objekt in `update.error` statt als Text in `update.message`
- `voltgate-addon build` und `pack` nennen in `THIRD_PARTY_NOTICES.md` jetzt auch Pakete, die in einem anderen Paket verschachtelt sind (`node_modules/a/node_modules/b`). Vorher fehlte deren Lizenz
- `voltgate-form`: `validate()` prüft nur noch die Felder des Schemas. Zusätzliche Schlüssel in `values` machten das Formular bisher ungültig, ohne dass ein Fehler zu sehen war
- Ist ein Katalog beim Hinzufügen nicht erreichbar, antwortet `POST /api/v1/catalogs` mit `download-failed` statt `catalog-invalid`
- Neu in `@voltgate/sdk/view`: `liveTotal`, `liveConsumption` und `liveSoc` summieren die Werte aus `site.live` und nennen die schlechteste Qualität der Teile. `voltgate-kpi` hat dafür die Eigenschaft `warning`
- Neu in `@voltgate/sdk/view`: `slotAt` findet den Slot zu einem Zeitpunkt, `mergeDatapoints` führt Snapshot und Änderungen des Themas `datapoints` zusammen (als `reduce` von `LiveController`), `controlledConsumers` liefert die geregelten Verbraucher nach Priorität. `slotAt` aus `@voltgate/sdk/worker` nimmt jetzt jeden Slot mit `start` und `end`
- `home` in `site.live` ist öfter `null`: immer dann, wenn Netz, ein Erzeuger oder ein Speicher keinen guten Wert hat. In `home.power` der Historie fehlen diese Zeiten
- Verbraucher haben in `GET /api/v1/consumers` und im WS-Thema `consumers` das neue Feld `threshold`: Einschaltschwelle im Modus Smart mit Bedarf, Sonnenanteil und Herkunft (`charger`, `nominal`, `learned`), `null` für nur gemessene Verbraucher
- `apiErrorText` aus `@voltgate/sdk/view` setzt `details` in den Text ein. Ohne Übersetzung erscheint wie bisher `message`, bei leerer Meldung der Code

## 0.26.0 (28.12.2026)

- Rufst du voltgate über eine eigene Domain oder einen Reverse Proxy auf, öffne es nach dem Update einmal über die IP-Adresse und trag die Domain unter **Einstellungen → Eigene Domain** ein. Vorher zeigt voltgate unter der Domain nur einen Hinweis. IP-Adresse, `voltgate.local` und Namen deines Routers funktionieren weiter. Das schützt davor, dass fremde Webseiten über deinen Browser auf voltgate zugreifen. Kommst du nicht über die IP-Adresse heran, trag die Domain nach dem Update in `/etc/voltgate/config.json` ein, z. B. `"allowedHosts": ["voltgate.example.org"]`, und starte voltgate neu. Vor einem Downgrade auf 0.25.0 entfernst du dieses Feld wieder, sonst startet 0.25.0 nicht
- Geräte an der Grenze eines Stromkreises schalten nicht mehr ständig aus und wieder ein. Nach einer Abschaltung wegen der Grenze bleiben sie mindestens 5 Minuten aus, auch im Modus „An“
- Schaltest du ein Gerät ohne eigenen Zähler nach Überschuss, rechnet voltgate jetzt mit seiner Nennleistung und schaltet es nicht mehr kurz nach dem Start wieder aus
- Hast du am Netzanschluss eine Grenze in Ampere eingetragen und meldet dein Netzzähler keine Ströme je Phase, kann sie jetzt früher greifen: voltgate rechnet vorsichtig mit der Wallbox auf drei Phasen und allem anderen auf einer. Vorher verteilte es alles auf drei Phasen, eine einzelne Phase konnte so überlastet sein
- Fällt dein Netzzähler aus, gelten die Grenzen der Stromkreise weiter: Geräte gehen aus, wenn ein Stromkreis mit eigenem Zähler überlastet ist. Der sichere Zustand „An“ schaltet nur noch ein, wenn das Gerät in alle Stromkreise passt
- Wallbox: Beim sicheren Zustand gibt es „An“ nicht mehr, nur „Aus“ und „Halten“. Hattest du „An“ gewählt, gilt jetzt „Aus“
- Wallbox: Die eingestellte Höchstleistung wird immer eingehalten. Reicht sie nicht für die kleinste Ladeleistung, lädt die Wallbox nicht, und das Gerätedetail nennt den Grund. Kann sie die Phasen umschalten, wechselt sie im Modus „Smart“ auf eine Phase
- Speicher bekommen höchstens einmal pro Minute einen neuen Modus. Netzladen endet weiter sofort, und bei einem Ausfall des Netzzählers oder beim Beenden gehen sie wie bisher sofort auf „normal“. „Netzladen nach Prognose“ wechselt zwischen „halten“ und „normal“ nur noch zur Viertelstunde
- Wallbox: Bei wechselnder Sonne schaltet voltgate seltener zwischen einer und drei Phasen um. Auf drei Phasen geht es erst mit etwas mehr Überschuss (500 W über der kleinsten dreiphasigen Ladeleistung, bei 6 A also ab 4,6 kW). Der Ladestrom sinkt höchstens alle 10 Sekunden; an der Grenze eines Stromkreises weiter sofort
- Handschaltung: „bis HH:MM“ gilt jetzt in der Zeitzone, die du unter **Haus → Standort** eingestellt hast. Vorher galt die Zeitzone des Raspberry Pi
- Schaltest du den Schattenbetrieb aus, wartet voltgate mindestens 10 Sekunden und zwei Regelzyklen, bevor es Geräte schaltet, wie nach einem Neustart
- „Halten, solange läuft“: Ein Verbraucher ohne Messwert hält den Speicher höchstens 12 Stunden nach dem Einschalten. Ist eine Steckdose ohne Zähler dauerhaft an, kann der Speicher danach wieder entladen; das Entscheidungs-Log nennt den Grund
- Anmeldung: Die Sperre nach falschen Passwörtern greift jetzt auch, wenn viele Versuche gleichzeitig ankommen
- Widerrufst du ein API-Token oder schaltest du das Lesen ohne Anmeldung aus, enden bestehende Verbindungen sofort. Vorher bekamen sie weiter Live-Werte, bis sie sich neu verbanden
- Nutzt du die API mit eigenen Programmen: Fehlt die Anmeldung oder die nötige Stufe, antwortet voltgate jetzt immer mit 401 bzw. 403, auch wenn die Anfrage selbst fehlerhaft ist. Vorher kam in diesem Fall 400
- Update und Neustart gehen schneller: Ist voltgate in einem Browser offen, etwa auf einem Handy im Standby, wartet das Beenden nicht mehr bis zu 30 Sekunden auf ihn
- Beim Beenden setzt voltgate die Speicher auch dann zuverlässig zurück auf normal, wenn sich die Weboberfläche nicht sofort schließen lässt
- Verlauf: Im Tagesdiagramm liegen 0 kW und 0 % jetzt immer auf derselben Höhe, auch wenn Werte unter null gehen, etwa beim Einspeisen
- Verlauf: Der Browser merkt sich, welche Reihen (PV, Verbrauch, Netz und deine Geräte) du im Tagesdiagramm ein- und ausgeschaltet hast. Neue Geräte sind von Anfang an sichtbar
- iPhone: Liegt voltgate als Web-App auf dem Home-Bildschirm, sitzt die Leiste mit den Reitern jetzt näher am unteren Bildschirmrand
- Addons: Aktualisierst du ein Addon auf seiner Seite, zeigt die Karte „Version“ mit drehendem Symbol, dass das Update installiert wird, und danach „Aktualisiert auf …“, wie beim Update von voltgate
- Einstellungen: Startest du ein Update von voltgate, steht in der Karte „Update“ sofort der Text zum neuen Update. Vorher war dort für einige Sekunden noch der Text des letzten zu sehen
- Anmeldung, Einrichtung und „Neues Passwort festlegen“ stehen auf dem Desktop jetzt in der Mitte statt am linken Rand. Rufst du ohne Anmeldung z. B. die Einstellungen auf, ist das Anmeldeformular nicht mehr über die ganze Breite gezogen. Auf dem Handy nutzt es die Breite des Bildschirms
- Mit der Eingabetaste schickst du jetzt auch diese Formulare ab: Anmeldung, Einrichtung, „Neues Passwort festlegen“, Passwort ändern, Benutzer anlegen und bearbeiten, Raum, Stromkreis, Netzanschluss und das Einordnen mehrerer Geräte
- Benutzer: Öffnest du einen Benutzer aus der Liste, baut sich die Seite nicht mehr zweimal auf. Vorher konnten sehr schnelle Eingaben dabei verloren gehen
- Addons: Öffnest du ein Addon oder gehst zurück zur Liste, baut sich die Seite nicht mehr neu auf. Wechselst du über die Adresse direkt zu einem anderen Addon, zeigt die Karte „Einstellungen“ dessen Werte. Vorher blieben dort die Werte des vorigen Addons stehen
- Kataloge: Einen fremden Katalog fügst du nur noch mit Haken bei „Ich vertraue dem Herausgeber dieses Katalogs.“ hinzu. Vorher ging das mit der Eingabetaste auch ohne ihn

### Für Addon-Autoren

- Wallboxen mit `charger.phases@1`: `setPhases` braucht jetzt einen gültigen Status von `charger@1` (Qualität `good`), sonst endet der Befehl mit 409 `charger-busy`. Nach `enable {enabled: false}` muss dein Addon binnen 30 Sekunden neue Werte melden (Status und, falls vorhanden, die Leistung), sonst bricht die Regelung den Phasenwechsel ab
- `ImageConsumer.charger.maxPower` ist 0, wenn die Höchstleistung des Verbrauchers unter der kleinsten Ladeleistung liegt. Die Regelung lädt dann nicht: Gib für diese Wallbox keine Vorgabe und teile nicht durch den Wert

## 0.25.0 (25.12.2026)

- Speicher halten, solange z. B. die Wallbox lädt, stellst du jetzt am Speicher selbst ein: Gerätedetail → Regelung → Bearbeiten → „Halten, solange läuft“. Das wirkt immer, auch ohne Strategie. Nach dem Ende hält der Speicher noch eine Minute
- Kapazität, Reserve und Ladeleistung aus dem Netz stehen jetzt am Speicher: Gerätedetail → Regelung → Bearbeiten → Erweitert. Lässt du ein Feld leer, gilt der Wert, den der Speicher meldet („vom Gerät“). Deine Werte aus „Vorausschauend laden“ sind übernommen. Den Wirkungsgrad musst du nicht mehr angeben, die Strategie rechnet mit 85 %
- Simulator: Der Speicher hat eine einstellbare Reserve und entlädt nicht darunter
- Die Strategien heißen jetzt „Netzladen nach Preis“, „Schalten nach Ladestand“ (für Verbraucher, vorher Teil von „Batterie“) und „Netzladen nach Prognose“ (vorher „Vorausschauend laden“). Deine Einstellungen sind übernommen
- „Halten, solange läuft“ und „Nicht in die Prognose“ stehen jetzt gemeinsam als „Halten, solange läuft“ am Speicher. Wirksame Listen sind übernommen. War eine Strategie oder ihr Ziel ausgeschaltet, ist die Liste nicht übernommen: Prüf die Karte „Regelung“ deines Speichers
- Läuft ein Verbraucher aus der Liste, während günstig aus dem Netz geladen wird, lädt der Speicher weiter

### Für Addon-Autoren

- Plattform-API `1.0.0-beta.63`: Speicher mit „Halten, solange läuft“ hält der Core selbst; solange ein Verbraucher aus der Liste läuft, wird dabei aus `normal` deiner Strategie `hold`. `StorageSettings` hat dafür das Feld `holdWhile`
- Plattform-API `1.0.0-beta.64`: `battery@1` meldet optional `reserveSoc` (Entladegrenze in %). Speicher im Abbild tragen ihre Einstellungen in `ImageNode.settings`; lies Kapazität, Reserve und Ladeleistung über `storageOf(image, node)` aus `@voltgate/sdk/worker`, mit Rückfall auf die Werte des Geräts und die Defaults

## 0.24.1 (25.12.2026)

- Vorschau im Gerätedetail: Viertelstunden, für die es noch keine Strompreise gibt, sind schraffiert wie in der Strompreiskarte der Übersicht, meist ab Mitternacht, bis die Preise für morgen erscheinen. Vorher sahen sie aus wie die günstigsten Viertelstunden. Die Legende erklärt die Höhe der Säulen („Preis je Viertelstunde“). Die PV-Prognose ist ein schmaler oranger Streifen unter den Säulen: Er zeigt, wann die Sonne Strom liefert. Wie viel, steht im Tooltip, etwa „PV-Prognose 1,8 kW“

### Für Addon-Autoren

- Plattform-API `1.0.0-beta.62`: `pendingHatch` in `@voltgate/ui` ist die Schraffur für Zeiträume ohne bekannte Preise (`background: ${pendingHatch}`), wie in der Strompreiskarte und der Vorschau im Gerätedetail

## 0.24.0 (25.12.2026)

- Neue Strategie „Vorausschauend laden“ für den Speicher (im Addon „Strategie Batterie“): Sie lädt den Speicher zu den günstigsten Zeiten gerade so weit aus dem Netz, dass er deinen erwarteten Verbrauch der nächsten Stunden deckt, und lässt Platz für den Sonnenstrom des nächsten Tages. Den Verbrauch lernt sie aus deinem Verlauf der letzten Wochen, getrennt nach Werktag und Wochenende. Du schaltest sie im Gerätedetail des Speichers unter „Strategien“ ein. Trag unter „Nicht in die Prognose“ Verbraucher wie die Wallbox ein: Sie zählen nicht zum Verbrauch, und solange einer läuft, hält der Speicher. Die Strategie braucht Strompreise, eine PV-Prognose und mindestens 3 Tage Verlauf; fehlt etwas, lädt sie nie aus dem Netz. Die Kurzinfo zeigt, was sie vorhat, etwa „Netzladen 6,2 kWh bis 64 % · Bedarf 11,4 kWh · PV 8,1 kWh“
- „Vorausschauend laden“ kann den Speicher auch für teure Stunden aufheben: Ist der Strom am Nachmittag günstig und am Abend teuer, hält der Speicher am Nachmittag seinen Stand und bezieht den günstigen Netzstrom, damit seine Energie für den teuren Abend reicht. Halten verliert nichts, anders als Laden aus dem Netz. Die Option „Für teure Stunden aufheben“ ist eingeschaltet; die Kurzinfo nennt, wie lange der Speicher hält, und das Popup „Verhalten im Modus Smart“ zeigt die Zeiten
- Zahlen in Texten stehen jetzt im Format deiner Sprache, auf Deutsch also mit Komma, etwa „Netzladen 6,2 kWh“ oder „34,5 ct“

### Für Addon-Autoren

- Plattform-API `1.0.0-beta.61`: neues `LoadProfile` in `@voltgate/sdk/worker`, ein Verbrauchsprofil je Viertelstunde des Tages aus der Historie. Es kann jüngere Tage stärker gewichten (`halfLifeDays`), Werktag und Wochenende trennen (`splitWeekend`) und mehrere Reihen summieren (`keys`, z. B. `home.power` plus Verbraucher), über höchstens 30 Tage. `refresh` wartet auf das Laden, `request` lädt im Hintergrund, damit `evaluate` nie auf die Historie wartet. `buildLoadProfile` rechnet dasselbe ohne Laden, etwa für Tests
- Zahlen in den Parametern von Texten (`{energy}` u. a.) setzen Shell und Core im Format der Sprache ein (Dezimalkomma auf Deutsch, ohne Tausendertrenner, ohne Runden). Gerundet wird weiter im Addon; wer einen Wert unverändert zeigen will, übergibt ihn als Zeichenkette

## 0.23.1 (24.12.2026)

- Gerätedetail näher am Entwurf: Die Vorschau der nächsten 24 h steht über die ganze Breite, darunter links die Strategien und rechts „Im Haus“ und „Regelung“. Von den Strategien ist immer nur eine aufgeklappt, jede mit ihrer Farbe aus der Vorschau. Zahlen stellst du mit − und + ein, die Wochentage des Ladeplans tippst du als Chips an. Die Statusleiste ist eine flache Zeile und wiederholt den Fahrzeugstatus nicht mehr als Begründung. „Technik“ erklärt, wofür der Bereich da ist; „Befehle senden (Test)“ ist eine eigene Karte, und die Messwerte zeigen, wie alt die letzte Messung ist
- Gerätedetail: „Ungespeichert“ verschwindet wieder, wenn du eine Änderung an einer Strategie zurücknimmst

### Für Addon-Autoren

- Plattform-API `1.0.0-beta.60`: Ja/Nein-Felder im Settings-Schema haben das optionale Feld `display: "chip"`. Aufeinanderfolgende Chips stehen in einer Zeile (z. B. Wochentage). Ältere Cores lehnen das Feld ab; wer es nutzt, hebt `engines.voltgate` auf `>=1.0.0-beta.60`. `voltgate-form` in `@voltgate/ui` hat das neue Attribut `compact` (Zahlen mit −/+, schmale Felder, Gruppen ohne Rahmen)

## 0.23.0 (24.12.2026)

- Übersicht: Das Popup „Verhalten im Modus Smart“ zeigt jetzt die Zeiten deiner gespeicherten Einstellungen des Ladeplans und der Sollzeiten, auch direkt nach dem Speichern. Unter dem Namen jeder Strategie steht eine Kurzinfo, etwa „20 kWh bis 07:00 · erwartet 12 kWh PV, 8 kWh Netz“, „Unter 22 ct/kWh · 2 h täglich bis 06:00“ oder „Netzladen unter 15 ct/kWh bis 80 %“
- Gerätedetail: Strategien zeigen alle Einstellungen sofort, auch wenn eine Strategie aus ist oder „Schalten erlauben“ fehlt. Änderungen an mehreren Strategien übernimmst oder verwirfst du gemeinsam, und jede Zeile zeigt schon vor dem Speichern, was die Einstellung bewirkt, etwa „Lädt 03:00–04:45 · 1:45 h · 7,2 kWh · Ø 18,4 ct“
- Gerätedetail: Die neue Vorschau der nächsten 24 h zeigt je Viertelstunde, wann geladen wird oder ein Gerät läuft, wie lange, wie viel Energie und zu welchem Preis, samt Kosten, PV-Prognose und „Fertig bis“. Sie rechnet auch noch nicht übernommene Änderungen mit; gestrichelt siehst du dann den bisher gespeicherten Stand. Ohne „Schalten erlauben“ ist sie grau und zeigt, was mit Erlaubnis passieren würde
- Gerätedetail neu geordnet: oben Status und Vorschau, rechts „Im Haus“ und „Regelung“, technische Angaben im ausblendbaren Bereich „Technik“ mit Messwerten als Tabelle. Bei einer Wallbox zeigt die Statusleiste, ob ein Fahrzeug angesteckt ist, lädt oder fertig geladen ist. „Datenpunkte und Befehle“ heißt jetzt „Befehle senden (Test)“

### Für Addon-Autoren

- Plattform-API `1.0.0-beta.59`: neue Route `POST /api/v1/assets/:id/outlook/preview` mit Entwürfen der Strategie-Ziele (`OutlookPreviewBody`), Scope und Freigabe wie beim Speichern eines Ziels, ohne Cache und auch ohne „Schalten erlauben“. `AssetOutlook` hat die optionalen Felder `prices`, `pv` (`OutlookSeries`) und `power`, `StrategyOutlook` und `OutlookStrategy` das optionale Feld `deadline`. Ältere Cores lehnen `deadline` ab; wer es liefert, hebt `engines.voltgate` auf `>=1.0.0-beta.59`
- `Strategy.outlook` muss aus `target.config` rechnen und darf keinen Zustand der Planung ändern: Der Core ruft die Methode auch mit noch nicht gespeicherten Entwürfen auf und ohne „Schalten erlauben“ mit einem Abbild, in dem der Verbraucher so steht, wie er mit Erlaubnis stünde. `note` ist die Kurzinfo der Strategie in Popup und Gerätedetail. Der Ausblick von `GET …/outlook` wird beim Speichern eines Ziels sofort neu gerechnet
- Die Karte „Strategien“ im Gerätedetail zeichnet die Shell aus dem Settings-Schema der Strategie (`strategies[].config`); eine Strategie braucht keine eigene View mehr. Views in den Slots `consumer.actions` und `storage.actions` stehen dort unter „Weitere Einstellungen“. `voltgate-strategy-target` bleibt in `@voltgate/ui` verfügbar, `voltgate-form` hat das neue Attribut `readonly` (alle Felder gesperrt, kein `voltgate-change`). Die mitgelieferten Strategien Ladeplan, Strompreis und Batterie bringen keine Views mehr mit
- `@voltgate/ui`: neues Element `voltgate-outlook-chart` (Vorschau über 24 h in Viertelstunden), Tokens `--voltgate-color-strategy-1` bis `-4` mit `-subtle`, neue `UiTexts`-Schlüssel `outlookChart`, `outlookNone`, `outlookNoPrice` und `priceUnit`

## 0.22.0 (23.12.2026)

- Haus → Elektrik: „Stromkreise“ beginnt mit dem Netzanschluss samt Grenze und Zähler, die Stromkreise stehen eingerückt darunter. Ein Klick auf den Netzanschluss öffnet „Bearbeiten“
- Haus → Elektrik: Ein Stromkreis ohne eigenen Zähler zeigt die Auslastung von L1, L2 und L3, geschätzt aus den Geräten darin. Geräte mit Phasenwerten (etwa eine go-e-Wallbox) zählen je Phase, eine dreiphasig ladende Wallbox auf allen drei. Geräte ohne Phasenwerte zählen auf der am stärksten belasteten Phase. Die Regelung rechnet weiter wie bisher
- Haus → Elektrik: „So sieht die Regelung dein Haus“ ist breiter und zeigt vor jedem Knoten ein Icon (Netz, PV, Speicher, Stromkreis, Verbraucher) mit Verbindungslinien. Sind mehrere Phasen gleich voll, steht am Stromkreis nur „voll“ statt „L1 voll“

### Für Addon-Autoren

- Plattform-API `1.0.0-beta.58`: `LimitLoad` im WS-Thema `control` hat das neue Feld `estimated`. `currents` ist bei Kreisen ohne eigenen Zähler jetzt aus den Geräten abgeleitet statt `null`, wenn mindestens ein Gerät Phasenwerte liefert. `voltgate-phase-bars` in `@voltgate/ui` hat das Attribut `estimated` (Hinweis unter L1–L3), `UiTexts` den Text `phasesDerived`

## 0.21.0 (23.12.2026)

- Einstellungen → Update: Ist ein Update verfügbar, steht nur noch der Knopf zum Aktualisieren da. „Nach Updates suchen“ meldet „voltgate ist auf dem neuesten Stand.“ direkt in der Karte statt als Popup. „Aktualisiert auf …“ steht nur noch, solange die Seite nach dem Update offen ist
- Einstellungen → System: Version und Laufzeit stehen oben, darunter das Log-Level als eigene Zeile mit Erklärung bzw. Ablauf von Debug und der Knopf „Logs anzeigen“
- Auswahlfelder: Der Pfeil hat Abstand zum Rand. In Chrome und Edge öffnet die Liste unter dem Feld und zeigt die Auswahl mit Häkchen; Safari und Firefox zeigen weiter ihre eigene Liste
- Übersicht → Heute: Einzelne Stunden mit sehr viel Verbrauch, etwa wenn das Auto in der Nacht lädt, drücken die übrigen Säulen nicht mehr flach. Diese Säulen enden oben mit einem schrägen Bruch, die anderen Stunden bleiben gut lesbar
- Übersicht: In „Heute“ steht die Legende als eigene Zeile direkt unter dem Titel, das Diagramm beginnt darunter. „PV-Prognose“ und „Strompreis“ folgen mit ihren nächsten Versionen, dann beginnen die Diagramme aller drei Karten auf derselben Höhe

### Für Addon-Autoren

- Plattform-API `1.0.0-beta.57`: Tageskarten in `@voltgate/ui` mit der Legende als eigener Zeile. Neu `dayLegend(inhalt)` (ohne Inhalt eine leere Zeile) und die Zeichenfläche `<div class="day-plot">` mit `DAY_PLOT_HEIGHT` (64 px) darunter. `DAY_CHART_HEIGHT` und `DAY_LEGEND_SPACE` mit der Legende in `.day-chart` sind veraltet, werden aber weiter dargestellt
- `@voltgate/ui`: neue Stile `selectStyles` für `<select>` in Views (Pfeil mit Abstand zum Rand, Liste unter dem Feld in Browsern mit `appearance: base-select`); nach den eigenen Regeln für `select` einbinden. `voltgate-form` nutzt sie schon

## 0.20.0 (23.12.2026)

- Log: Fragt voltgate ein Gerät ab und schlägt das weiter fehl, aber mit einer anderen Meldung (etwa erst „nicht erreichbar“, dann „falsches Passwort“), steht beim Log-Level „Debug“ auch die neue Meldung im Log. „Wieder erreichbar“ nennt jetzt, wie viele Abfragen davor fehlgeschlagen sind. Dauert eine Abfrage länger als ihr Takt, steht bei „Debug“ einmal zu Beginn und einmal zum Ende eine Zeile im Log. Das gilt für Geräte-Addons, sobald sie mit dieser Version gebaut sind

### Für Addon-Autoren

- Plattform-API `1.0.0-beta.56`: neue Helfer `changeLog(logger)` und `failureLog(logger, failedMsg, recoveredMsg)` in `@voltgate/sdk/worker` (Typen `ChangeLog`, `ChangeOptions`, `FailureLog`). `changeLog` schreibt eine Zeile nur, wenn sich die Felder bzw. `state` gegenüber der letzten Zeile desselben Schlüssels geändert haben, und merkt sich bei `debug` nichts, solange Debug aus ist. `failureLog` schreibt den Beginn eines Fehlers als `warn`, Folgefehler mit anderer Meldung als `debug` mit `repeated` und das Ende als `info` mit `failures`
- `polledDevice`/`startPolling`: `device reachable again` trägt neu das Feld `failures`; Folgefehler mit anderer Meldung stehen als `debug "device poll failed"` mit `repeated`, langsame Abfragen als `debug "device poll slow"` (`ms`, `intervalMs`) und `debug "device poll on time"` (`slow`). Tests, die ganze Zeilen vergleichen, brauchen das neue Feld
- Doku: neuer Abschnitt „Logging“ in `docs/addon-development.md` (Level, Wechsel statt je Abfrage, Namen, was nie ins Log gehört, was Core und SDK schon loggen, Testen); die Vorlage `device` loggt den Status der Steckdose mit `changeLog`

## 0.19.0 (23.12.2026)

- Log: Jeder Befehl an ein Gerät steht im Log, mit Ursprung (Regelung, API mit Benutzer bzw. Token, Beenden), Dauer bis zur Bestätigung oder Fehler. Im Schattenbetrieb stehen dort die Befehle, die voltgate senden würde („command skipped“), verglichen mit dem Zustand, den das Gerät gerade meldet. So siehst du vor dem Umschalten Zeile für Zeile, wo voltgate anders regeln würde als dein bisheriges System
- Log: Beim Log-Level „debug“ steht jeder Regelzyklus im Log, mit Messwerten, Vorgaben der Strategien und der Entscheidung je Gerät samt Begründung
- Log: Warnungen zu überschrittenen Grenzen eines Stromkreises und zu ungültigen Messwerten eines Geräts stehen nur noch einmal beim Beginn im Log statt bei jeder Wiederholung, dazu eine Zeile, sobald es wieder passt
- Einstellungen → System: Neue Zeile „Log-Level“. Wähl „Debug für 24 h“, „Debug für 7 Tage“ oder „Debug dauerhaft“, ohne voltgate neu zu starten; nach Ablauf schaltet voltgate von selbst zurück auf „Info“. Debug-Zeilen stehen nur im Journal, der Dialog „Logs“ zeigt weiter die Zeilen ab „Info“. Geräte-Addons übernehmen Debug, sobald sie mit der neuen Version gebaut sind; bis dahin nach einmal Aus- und Einschalten
- Einstellungen → System → Logs: „Journal herunterladen“ lädt das Log von heute, den letzten 24 Stunden oder 7 Tagen als Datei, samt Debug-Zeilen und den Meldungen des Updaters
- Log: Im Journal tragen Warnungen und Fehler ihre Priorität. `journalctl -u voltgate -p warning` zeigt damit nur noch sie

### Für Addon-Autoren

- Plattform-API `1.0.0-beta.55`: neues RPC-Ereignis `log.level` (`{ level: "info" | "debug" }`) vom Core an den Worker. Mit diesem SDK gebaut folgt `ctx.logger.debug` samt jedem `child` dem Level des Core sofort; ältere Builds übernehmen ihn erst beim nächsten Start des Addons
- Neue Routen `GET`/`PUT /api/v1/system/log-level` (Scope `admin`, Schemas `LogLevelStatus` und `LogLevelBody`); 422 `log-duration-required` bei Debug ohne Dauer
- Neue Route `GET /api/v1/system/journal?range=today|24h|7d` (Scope `admin`, `application/gzip`); 503 `journal-unavailable` außerhalb von systemd

## 0.18.1 (22.12.2026)

- Haus → Standort: Die Addons in „Wer nutzt den Standort?“ erscheinen wieder als normale Zeilen statt blau und unterstrichen

## 0.18.0 (22.12.2026)

- Seitenleiste: Ein Klick auf dein Haus oben in der Leiste führt zur Übersicht
- Übersicht: Die Karten der unteren Zeile (etwa „Heute“, „PV-Prognose“ und „Strompreis“) passen nach dem Ein- und Ausklappen der Seitenleiste wieder in ihre Spalten. Bisher behielten sie die größere Breite und ragten über den Rand
- „Favoriten & Aktiv“: Favoriten tragen einen kleinen Stern am Geräte-Symbol
- Modus eines Verbrauchers: In „Favoriten & Aktiv“, in der Geräteliste und im Gerätedetail schaltest du ihn über zwei runde Knöpfe wie bei evcc: ⏻ für „An“ und ☀ für „Smart“. Ein Klick auf den gefüllten Knopf schaltet auf „Aus“. Auf dem Telefon stehen die Knöpfe direkt in der Karte statt hinter einer Pille
- „Favoriten & Aktiv“: Ein Klick auf den Namen eines Verbrauchers oder Speichers erklärt, was voltgate im Modus Smart mit ihm vorhat: warum er gerade an oder aus ist, ab wie viel PV-Überschuss er einschaltet und welche Strategien ihn steuern. Darf voltgate das Gerät nicht schalten, steht dort, wo du das ändern kannst. Unten führt ein Link zur Geräteseite. Für jede Strategie zeigt eine Zeitleiste, wann sie das Gerät in den nächsten 24 Stunden einschalten bzw. den Speicher aus dem Netz laden will, darüber steht der nächste Lauf, etwa „Nächster Lauf: heute 23:15 · Strompreis“
- Strategien Strompreis, Ladeplan und Batterie: zeigen ihre geplanten Zeiten bzw. Regeln im neuen Popup der Übersicht („Läuft unter 12 ct/kWh“, „Voraussichtlich 6 kWh aus PV, 4 kWh aus dem Netz bis 07:00“, „Hält, solange Wallbox läuft“)

### Für Addon-Autoren

- Seitenleiste: Der Haus-Chip oben ist ein zweiter Link auf `#/overview` mit dem zugänglichen Namen „Haus – Übersicht“ (mit dem Namen deines Hauses statt „Haus“, sobald er eingetragen ist). Playwright-Tests, die den Menüpunkt mit `getByRole("navigation").getByRole("link", { name: "Übersicht" })` suchen, finden deshalb zwei Links und brechen mit „strict mode violation“ ab. Such den Menüpunkt mit `{ name: "Übersicht", exact: true }`
- `@voltgate/ui`: neues Element `voltgate-mode-buttons` (Modus als runde Symbol-Knöpfe, Klick auf den gefüllten Knopf wählt `off-value`) mit `consumerModeButtons(label)` für die Knöpfe ⏻ und ☀ eines Verbrauchers, und Attribut `favorite` an `voltgate-device-row` (Stern am Icon)
- `@voltgate/ui`: `voltgate-device-row` mit `name-action` zeigt den Namen als Knopf, der im Ruhezustand wie Text aussieht und `voltgate-name-click` meldet (`bubbles`, `composed`); `name-label` setzt seinen zugänglichen Namen
- Plattform-API `1.0.0-beta.53`: neue Route `GET /api/v1/assets/:id/outlook` (Scope `read`, Schema `AssetOutlook`) mit Erlaubnis, Begründung, Einschaltschwelle, Speichermodus und den Strategien eines Verbrauchers bzw. Speichers samt geplanter Zeiten; 422 `outlook-unsupported` für andere Funktionen
- Strategien: optionale Methode `Strategy.outlook(target, image, now, ctx)` (RPC `strategy.outlook`, Typen `StrategyOutlook` und `OutlookSlot`) liefert die geplanten Zeiten eines Ziels für die nächsten 24 h und einen Hinweis; der Core ruft sie nur für das Popup auf (Timeout 2 s, 30 s vorgehalten). Ohne die Methode zeigt das Popup „Kein Zeitplan“. Im Test: `harness.strategy(id).outlook(image, target)`

## 0.17.0 (22.12.2026)

- Speicher: Die Hausbatterie kehrt zuverlässig in den Normalbetrieb zurück, wenn du eine Strategie abschaltest, der Schattenbetrieb beginnt, der Netzanschluss im Haus fehlt oder voltgate beendet wird (etwa für ein Update). Bisher konnte sie im Netzladen oder im Halten stehen bleiben
- Neustart und Update: voltgate beendet sich auch bei offenem Browser sofort geordnet. Bisher wartete es bis zu 10 Sekunden und brach dann ab, ohne Geräte und Addons sauber zu stoppen
- Speicher: Kurze Aussetzer einer Strategie schalten die Batterie nicht mehr ständig um. Fehlt eine Vorgabe, bleibt der Modus noch eine Minute
- Strategien halten die Mindestlaufzeit und die Sperrzeit eines Geräts ein. Eine Wärmepumpe startet also nicht kurz nach dem Ausschalten wieder, nur weil der Strompreis gerade günstig ist
- Mindestlaufzeit und Sperrzeit gelten auch nach einem Neustart oder Update von voltgate. Ein Gerät, das kurz davor ausgeschaltet wurde, startet also nicht gleich wieder
- Geräte und die Phasen der Wallbox schaltet voltgate höchstens einmal je Minute um, auch wenn Mindestlaufzeit, Sperrzeit oder die Verzögerung der Phasenumschaltung kürzer eingestellt sind. Die Modi „An“ und „Aus“ wirken weiterhin sofort
- Handschaltung „ignorieren“: voltgate schaltet ein Gerät höchstens einmal in 10 Minuten zurück. Schaltest du es in dieser Zeit erneut, bleibt es bis zur eingestellten Uhrzeit so. Ein Gerät, das einen Fehler meldet (etwa eine Schutzabschaltung), schaltet voltgate gar nicht zurück
- Speicher steuern: Das Netzladen beginnt erst wieder, wenn der Ladestand 3 % unter dem Ziel liegt, und lädt dann bis zum Ziel
- Speicher steuern: Zwischen „Einschalten ab Ladestand“ und „Ausschalten unter Ladestand“ eines Verbrauchers liegen immer mindestens 5 %. Sind beide gleich eingestellt, endet die Freigabe 5 % darunter, damit der Verbraucher nicht ständig umschaltet. Die Kurzinfo zeigt die wirksame Schwelle
- Ladeplan: Der Plan rechnet mit der Ladeleistung, mit der voltgate die Wallbox tatsächlich regelt, also mit ihren aktuellen Phasen und deiner Höchstleistung. Geräte ohne Messung (etwa ein Heizstab am Schaltschütz) zählen die eingetragene Leistung, solange sie laufen, und beenden den Plan, wenn das Ziel erreicht ist. Die Kurzinfo nennt dann „Geladene Energie geschätzt“
- Strategien nutzen keine Strompreise eines Tarif-Addons, das gerade einen Fehler meldet. Ohne gültige Preise lädt voltgate nicht aus dem Netz
- Regelung: voltgate arbeitet nicht mehr mit eingefrorenen Messwerten. Ist der Wert des Netzzählers älter als 30 Sekunden, pausiert die Regelung. Fällt der Zähler eines Stromkreises oder der Speicher aus, schaltet voltgate nichts mehr ein, bis wieder Messwerte kommen; Laufendes bleibt an
- Wallbox: Die Phasen werden nur noch umgeschaltet, wenn kein Strom fließt. voltgate pausiert das Laden dafür, wartet bis zu 30 Sekunden und lädt nach einer kurzen Pause weiter. Wird die Wallbox nicht stromlos, bleibt es für 5 Minuten bei den bisherigen Phasen
- Wallbox: Der Ladestrom steigt höchstens alle 30 Sekunden, damit Auto und Wallbox nicht ständig nachregeln. Weniger Überschuss senkt ihn weiterhin sofort
- Geräte: voltgate merkt sich die feste Kennung eines Geräts (etwa Seriennummer oder MAC-Adresse). Antwortet unter der Adresse einer Verbindung plötzlich ein anderes Gerät, etwa weil der Router die IP neu vergeben hat, schaltet voltgate es nicht und zeigt in der Karte „Verbindung“ beide Kennungen. Prüfe dann die Adresse und teste die Verbindung neu; Speichern übernimmt die neue Kennung. Bei bestehenden Verbindungen übernimmt voltgate die erste gemeldete Kennung vorläufig, „Verbindung testen“ bestätigt sie

### Für Addon-Autoren

- API: `setPhases` an `charger.phases@1` endet mit 409 `charger-busy`, solange die Wallbox lädt oder ihr Zähler mindestens 100 W meldet. Pausiere sie vorher
- Netzzähler müssen mindestens alle 30 Sekunden einen Wert melden. Ein älterer Netzwert pausiert die Regelung, auch wenn der Gerätetyp ein größeres `staleAfter` hat
- Plattform-API `1.0.0-beta.51` (mit den Änderungen von `beta.50`):
  - Geräte melden ihre feste Kennung (MAC normalisiert oder Seriennummer, nie Name oder IP) im Verbindungstest als `TestResult.identity` und im Betrieb über `ctx.identity(value)`; das SDK sendet sie nur bei einer Änderung. Weicht sie von der gespeicherten ab, gelten die Werte als `error` und Befehle enden mit 409 `device-identity-mismatch`. Addons, die `ctx.identity` nutzen, brauchen `engines.voltgate` ab `1.0.0-beta.50`. `DeviceInfo` (Antwort von `GET /api/v1/devices`) hat dafür das Pflichtfeld `identity` (`null` ohne Kennung); eigene Testdaten vom Typ `DeviceInfo` brauchen es ebenfalls
  - `ctx.publish(capability, values, { ts })` meldet den Zeitpunkt der Messung. Alterung und das Höchstalter des Netzwerts zählen dann ab diesem Zeitpunkt; ein Zeitpunkt in der Zukunft gilt als jetzt. Das SDK wird in den Worker gebündelt, `ts` verarbeiten also auch ältere Cores, ein neueres `engines.voltgate` ist dafür nicht nötig
  - Strategien: `ImageConsumer.charger` (`{phases, minPower, maxPower}`, `null` für andere Verbraucher und nicht erreichbare Wallboxen) nennt die Grenzen, mit denen die Regelung eine Wallbox steuert, inklusive „Mindestleistung“ und „Höchstleistung“ des Verbrauchers. `chargerMinPower`/`chargerMaxPower` lesen das Feld. Gegen ältere Cores ohne das Feld rechnen sie wie bisher aus `minCurrent`/`maxCurrent`, ohne `charger.phases@1` aber mit 3 statt 1 Phase, wie die Regelung
  - Tarif (`image.tariff`) kommt nie von einem Gerät mit Qualität `error`; gibt es nur solche, ist er `null`
  - Mindestlaufzeit, Sperrzeit und die Verzögerung automatischer Phasenwechsel wirken mindestens 60 s, auch für Vorgaben `force-on`, `force-off` und `min-power`

## 0.16.4 (21.12.2026)

- Addons: Nach dem Aktivieren zeigt die Seite eines Addons zuverlässig „Läuft“. Bisher blieb sie manchmal bis zum Neuladen auf „Startet“ stehen

## 0.16.3 (21.12.2026)

- Handy: Die Reiter unten schweben als abgerundete Leiste mit Abstand zum Rand über der Seite, der Inhalt scheint beim Scrollen leicht durch. Der aktive Reiter ist farbig hinterlegt

## 0.16.2 (21.12.2026)

- Übersicht auf dem Handy: Die Seite passt wieder auf den Bildschirm. Bisher machte eine lange Zeile „Außerdem an“ sie breiter, sodass der Browser herauszoomte oder rechts abschnitt
- Übersicht auf dem Handy: Die Karten stehen in derselben Reihenfolge wie am Desktop (Energiefluss, Favoriten & Aktiv, Heute, dann die Karten der Addons) und folgen auch deiner Anordnung

## 0.16.1 (21.12.2026)

- Übersicht: „Favoriten & Aktiv“ zeigt am Desktop jetzt mindestens vier Geräte und darunter „Außerdem an“. Die Karte und der Energiefluss daneben sind dafür etwas höher, die Linie zwischen Favoriten und laufenden Geräten hat weniger Abstand

## 0.16.0 (21.12.2026)

- Gerät hinzufügen: Benachrichtigungen (ntfy, Telegram, Webhook) werden wie Wetter oder Tarif als Dienst angelegt, ohne Funktion und ohne Raum. Bisher brach „Einordnen“ mit „Für diese Verbindung ist keine Funktion mehr frei“ ab

### Für Addon-Autoren

- Settings-Schema: String-Felder können mit `generate: { prefix, length }` einen zufälligen Wert vorschlagen. Das Formular trägt ihn in ein leeres Feld ein (übersetztes `prefix` plus `length` Zeichen aus a–z und 0–9, `length` 8–32) und zeigt rechts im Feld den Button „Neu generieren“. Ein gesetzter Wert bleibt. Ältere Cores lehnen Manifeste mit `generate` ab; Addons, die es nutzen, brauchen `engines.voltgate` ab `1.0.0-beta.49`

## 0.15.1 (21.12.2026)

- Gerät hinzufügen: Das Formular der Verbindung zeigt jetzt die Standardwerte des Gerätetyps. Bisher sahen Felder mit Vorgabe leer und eingeschaltete Schalter ausgeschaltet aus, z. B. Server und Ereignisse bei ntfy

## 0.15.0 (21.12.2026)

- Übersicht: In „Favoriten & Aktiv“ trennt eine deutlichere Linie deine Favoriten von den übrigen laufenden Geräten
- Haus: Eine Etage benennst du jetzt über den Stift direkt hinter ihrem Namen um
- Addons: Bei „Nach Updates suchen“ dreht sich das Icon, solange die Suche läuft. Gibt es kein Update, sagt dir ein kurzes Popup, dass alle Addons auf dem neuesten Stand sind, oder dass ein Katalog nicht erreichbar war
- Einstellungen → Update: Auch hier dreht sich bei „Nach Updates suchen“ das Icon, und ein Popup meldet, wenn voltgate auf dem neuesten Stand ist. Während ein Update geladen, installiert und gestartet wird, zeigt ein drehendes Icon, dass es noch läuft
- Addons → Kataloge: „Kataloge neu laden“ dreht das Icon und bestätigt das Neuladen mit einem Popup; war ein Katalog nicht erreichbar, steht das im Popup
- Gerät hinzufügen: Bei „Suchen“ unter „Gefunden im Netzwerk“ dreht sich das Icon, solange die Suche läuft
- „Verbindung testen“ hat ein Icon, das sich während des Tests dreht

### Für Addon-Autoren

- `@voltgate/ui`: `voltgate-button busy` dreht das Icon und sperrt die Schaltfläche, solange eine Aktion läuft; `busy-icon` zeigt dabei ein anderes Icon (z. B. `refresh` statt `link`). `voltgate-icon spin` dreht ein einzelnes Icon

## 0.14.2 (21.12.2026)

- Übersicht: „Favoriten & Aktiv“ sieht jetzt für Admins und Benutzer gleich aus. Oben stehen deine Favoriten, ohne Favoriten die geregelten Verbraucher. Unter einer Linie folgen die übrigen Geräte, die gerade laufen, die größten zuerst
- Am Desktop ist die Karte genau so hoch wie der Energiefluss. Was nicht mehr hineinpasst, steht ganz unten in „Außerdem an“
- Der Schalter Aus/Smart/An steht jetzt vor der Leistung, die Leistung ganz rechts. Unter dem Namen stehen die Begründung der Regelung und der Raum
- Geräte, die nur messen, zeigen kein Schloss mehr. Das Schloss erscheint nur noch, wenn ein Gerät einen Modus hat, du ihn aber nicht ändern darfst
- Stromkreise mit eigenem Zähler stehen nicht mehr in „Außerdem an“. Du siehst sie weiter im Energiefluss
- Übersicht: Die Karte „Heute“ zeigt jetzt den Verbrauch je Stunde, aufgeteilt nach PV, Batterie und Netz. Darunter stehen Autarkie, PV-Erzeugung, Netzbezug und Einspeisung in einer Leiste, der Verbrauch des Tages steht oben neben „bis …“
- Übersicht: Die Karten in der Zeile mit „Heute“ sind jetzt gleich hoch
- Übersicht: Beim Anordnen wählst du bei Karten, die das anbieten, ob sie einen Tag oder zwei Tage (heute und morgen) zeigen, z. B. PV-Prognose und Strompreis. Die Wahl gilt für dich allein und bleibt gespeichert

### Für Addon-Autoren

- Dashboard-Karten (`dashboard.card`) bekommen zusätzlich `arranging` und `options`. Mit dem Ereignis `CARD_OPTIONS_EVENT` (`voltgate-card-options`, Detail `CardOptionsDetail`) aus `@voltgate/sdk/view` speichert eine Karte ihre Einstellungen je Benutzer
- API: `DashboardLayout` hat das Feld `cardOptions` (Einstellungen je Karte), `PUT /api/v1/dashboard` nimmt es an
- `@voltgate/ui`: `voltgate-card fill` füllt die Höhe der Zelle; `dayAxis`, `statStrip`, `dayCardStyles` und `DAY_CHART_HEIGHT` für Tageskarten im Aufbau von „Heute“
- `PLATFORM_API_VERSION` ist `1.0.0-beta.48`

## 0.14.1 (21.12.2026)

- Verlauf und Übersicht: Nach einem Neustart von voltgate, etwa nach einem Update, begann die Energie des Tages wieder bei null. Die Karte „Heute“, die Summen im Verlauf und die Kosten zeigten danach nur noch die Zeit seit dem Neustart. Jetzt zählt voltgate nach einem Neustart weiter
- Betroffene Tage repariert voltgate beim ersten Start nach dem Update aus den Viertelstundenwerten. Die Kosten dieser Tage sind danach nur geschätzt: voltgate rechnet sie im Verhältnis zum ergänzten Netzbezug hoch
- Übersicht: „bis …“ in der Karte „Heute“ nennt jetzt die Uhrzeit, zu der die Werte geladen wurden. Bisher stand dort die aktuelle Uhrzeit, obwohl die Karte nur alle fünf Minuten neu lädt
- Übersicht: Beim Anordnen lässt sich auch die Karte „Heute“ mit der Maus verschieben
- Übersicht: Eine Batterie, die weder lädt noch entlädt, zeigt jetzt „wartet“ statt „ruht“
- Die Rolle „User“ heißt auf Deutsch jetzt „Benutzer“

## 0.14.0 (21.12.2026)

- Übersicht: „Anordnen“ steht jetzt oben im Seitenkopf. Danach ziehst du mit der Maus die Kennzahlen, Energiefluss und „Favoriten & Aktiv“, die Karten darunter (auch „Heute“) und die Geräte oben in „Favoriten & Aktiv“ an ihren Platz. Eine Linie zeigt, wo sie landen. Die Anordnung gilt für dich allein und bleibt gespeichert; ohne Anmeldung zeigt die Übersicht die Standard-Anordnung. Eine bisher gespeicherte Reihenfolge der Karten übernimmt jeder Benutzer
- Übersicht für Benutzer mit der Rolle User: „Meine Geräte“ und „Andere Geräte“ sind jetzt eine Karte „Favoriten & Aktiv“ wie beim Admin. Oben stehen deine Favoriten, unter einer Linie die übrigen Geräte, die gerade laufen. Geräte, die du schalten darfst, erscheinen oben erst, wenn du sie mit dem Stern zu Favoriten machst
- Nach dem Anmelden oder Abmelden zeigt die Übersicht sofort die passenden Favoriten
- Das Backup enthält die Anordnung der Übersicht jedes Benutzers
- Übersicht: Die Quelle der Wetterdaten steht jetzt als kleines Info-Symbol direkt neben dem Wetter. Ein Klick darauf öffnet die Seite des Anbieters, z. B. Open-Meteo. Die Unterzeile wird dadurch kürzer
- Geräte: In den Details eines Wetter-Dienstes ist die Quelle jetzt ein Link zum Anbieter. Die Adresse steht nicht mehr als eigene Zeile darunter

### Für Addon-Autoren

- API: `GET`/`PUT /api/v1/dashboard` (Stufe `read`) liefert bzw. ändert die Anordnung der Übersicht der Sitzung (`DashboardLayout`: `kpis`, `main`, `cards`, `devices`; `PUT` ändert nur die angegebenen Felder, ohne Sitzung 403). `/api/v1/settings/dashboard` und der Typ `DashboardSettings` entfallen
- Dashboard-Karten (`dashboard.card`) stehen in der Reihenfolge des Benutzers; eine neue Karte steht hinter den gespeicherten. Beim Anordnen ist die Zelle um die Karte `draggable`; Elemente in der Karte, die selbst gezogen werden sollen, bekommen kein `draggable`
- `@voltgate/ui`: `DragSortController` ordnet Einträge mit `data-sort-group`/`data-sort-key` per Maus, dazu `applyOrder`, `moveKey` und `dropTarget`
- `PLATFORM_API_VERSION` ist `1.0.0-beta.47`

## 0.13.0 (20.12.2026)

- Geräte: Unter „Nicht eingeordnet“ siehst du jetzt aktive Addons, für die noch kein Gerät angelegt ist, z. B. „Wetter (Open-Meteo)“. „Gerät anlegen“ öffnet „Gerät hinzufügen“ gleich mit dem passenden Gerätetyp. Bisher blieb so ein Addon ohne Hinweis wirkungslos
- Seitenleiste: Der Knopf zum Einklappen steht jetzt oben rechts neben „voltgate“. Eingeklappt klappst du die Leiste mit einem Klick auf das Logo wieder aus
- Seitenleiste: Hell und Dunkel schaltest du unten neben deinem Namen mit einem Symbol um. Abmelden findest du unter „Mein Konto“. Ohne Anmeldung führt ein Klick auf „Nicht angemeldet“ zur Anmeldung
- Seitenleiste: Statt der Uhrzeit zeigt der Hausname ein Auge, solange der Schattenbetrieb läuft. voltgate entscheidet dann nur und schaltet nichts
- Aus „Probelauf“ wird überall „Schattenbetrieb“: Unter Einstellungen → Regelung heißt der Schalter „Schattenbetrieb (nur lesend)“, und die Übersicht zeigt im Energiefluss die Pille „Schattenbetrieb“
- Die Unterzeile der Übersicht zeigt im Schattenbetrieb nur noch „Schattenbetrieb seit N Tagen“. Die Checkliste für den Umstieg von evcc findest du jetzt im Addon „evcc-Import“

## 0.12.2 (20.12.2026)

- Eingaben in Dialogen wie „Regelung bearbeiten“ bleiben jetzt erhalten, während Live-Werte eintreffen. Seit 0.12.1 konnten sie beim nächsten Regelzyklus verloren gehen, sodass etwa eine neu eingetragene Nennleistung nicht gespeichert wurde

## 0.12.1 (20.12.2026)

- Die Übersicht zeigt Karten von Addons wie PV-Prognose oder Strompreis jetzt sofort. Bisher erschienen sie manchmal erst nach einigen Sekunden, weil der Browser jede Live-Verbindung einzeln aufbaute

## 0.12.0 (20.12.2026)

- Verlauf: Rechts neben dem Datum schaltest du zwischen „Haus“ und „Geräte“ um. „Haus“ zeigt im Diagramm PV, Verbrauch und Batterie % und darunter den Verbrauch nach Raum, „Geräte“ zeigt eine Linie je Gerät und den Verbrauch nach Gerät
- Verlauf: Das Datum steht jetzt mittig, und „Weiter“ endet beim heutigen Tag bzw. beim laufenden Zeitraum. „Verbrauch nach Raum“ und „Sitzungen“ stehen nebeneinander

## 0.11.0 (20.12.2026)

- Die Liste der im Netzwerk gefundenen Geräte sehen nur noch Admins. Verliert ein Admin seine Rolle, wird er abgemeldet
- Geräte, die sich mit ungewöhnlichen Netzwerknamen melden (z. B. go-e-Wallboxen), können jetzt unter „Gefunden im Netzwerk“ erscheinen, auch mit dem Vorschlag, das passende Addon zu installieren

### Für Addon-Autoren

- API: `GET /api/v1/discovery` und das WS-Thema `discovery` verlangen die Stufe `admin`. Ein Abo mit niedrigerer Stufe beantwortet der Core mit `error` und `code: "forbidden"`
- Manifest: `discovery.mdns` erlaubt Typen mit Unterstrich und Großbuchstaben, z. B. `_go-e_go-eCharger._tcp`. Der Core vergleicht ohne Rücksicht auf Groß- und Kleinschreibung; `discover.identify` bekommt `service.type` kleingeschrieben. Im Katalog-Index stehen solche Typen unter `discovery.extraMdns`, damit ältere Cores den Index weiter lesen
- `discover.scan` bekommt auch im Zeitraffer mindestens 10 s echte Zeit. Rechne eigene Wartezeiten mit `ctx.clock.timeScale` in echte Zeit um
- `PLATFORM_API_VERSION` ist `1.0.0-beta.46`

## 0.10.4 (19.12.2026)

- Der Energiefluss zeigt die Richtung jetzt mit kleinen Pfeilspitzen auf den Linien zu PV, Batterie und Netz, dazu „Bezug“ oder „Einspeisung“ unter dem Netz und „lädt“ oder „entlädt“ an der Batterie. Die Sonne glüht, solange die PV erzeugt, und die Batterie zeigt ihren Ladestand in vier Segmenten, die sich beim Laden füllen und beim Entladen leeren. Mit der Einstellung „Bewegung reduzieren“ deines Geräts bleibt alles still
- Am Ring „Verbrauch“ steht, wie viele Geräte gerade Strom ziehen. Ein Klick auf den Ring rückt das Diagramm zusammen und zeigt die drei größten mit Leistung und Modus, dazu den Rest als „Haus“; ein zweiter Klick schließt. Auf dem Telefon bleibt das Diagramm wie bisher

## 0.10.3 (19.12.2026)

- Dienste wie PV-Prognose, Strompreis oder Wetter lassen sich wieder über „Gerät hinzufügen“ anlegen. Bisher brach Schritt 3 mit „Für diese Verbindung ist keine Funktion mehr frei“ ab. Jetzt fragt er nur nach dem Namen, und der Dienst steht in der Geräteliste unter „Dienste“

## 0.10.2 (19.12.2026)

- Beim Einordnen schlägt voltgate die Geräte vor, die zu einer Verbindung gehören, etwa beim LG ESS Speicher und Erzeuger (PV) zusammen. Netzzähler starten als Netzanschluss
- Verbindungen, an denen noch ein Gerät fehlt, stehen unter Geräte › Nicht eingeordnet, z. B. „LG ESS · noch frei: Erzeuger“, und das Gerätedetail zeigt einen Hinweis. Ohne Erzeuger fehlt in der Übersicht die PV und der Verbrauch stimmt nicht. Mit „Einordnen“ legst du ihn an

### Für Addon-Autoren

- Manifest: `devices[].assets` nennt die Funktionen der Geräte, die an einer Verbindung des Typs entstehen, z. B. `["storage", "producer"]`. Das Formular „Einordnen“ schlägt sie in dieser Reihenfolge vor. `voltgate-addon validate` prüft, dass jede Funktion zu `provides` passt und keine Capability mit einer früheren teilt. Ein Addon mit `assets` braucht `engines.voltgate` `^1.0.0-beta.43`
- API: `DeviceTypeInfo.assets` in `GET /api/v1/device-types`
- `PLATFORM_API_VERSION` ist `1.0.0-beta.43`

## 0.10.1 (18.12.2026)

- Übersicht, Verlauf und die Strategien kommen nach einem Update jetzt in der Fassung der neuen Version. Bisher blieben sie auf dem Stand der ersten Installation, etwa die alte Übersicht ohne Kennzahlen und „Favoriten & Aktiv“. Deine Einstellungen der Strategien bleiben erhalten

## 0.10.0 (18.12.2026)

- Beim Verbindungstest erkennt voltgate, was ein Gerät kann, und zeigt das Modell in Liste und Detail. Im letzten Schritt von „Gerät hinzufügen“ steht oben z. B. „✓ Shelly Plus Plug S · 192.168.1.71 · Verbindung geprüft“ und darunter „Erkannt: schalten und messen“; wählbar sind nur Funktionen, die dazu passen. Bestehende Geräte verhalten sich unverändert, bis du ihre Verbindung neu testest
- Ein neuer Test unter „Verbindung bearbeiten“ übernimmt, was das Gerät jetzt kann, samt Modell. Fällt das Schalten weg, fragt voltgate nach („Schalten fällt weg“) und nimmt die Erlaubnis zurück: Das Gerät misst dann nur, ohne dass ein Befehl gesendet wird. Passt ein Gerät nicht mehr zur Verbindung, etwa ein Speicher ohne Batterie, speichert voltgate nicht
- Shelly, LG ESS und Tibber Pulse gibt es je als einen Gerätetyp, sobald du die Addons aktualisierst (Shelly, LG ESS und Tibber 2.0.0). Bestehende Geräte werden dabei übernommen und behalten Raum, Erlaubnis, Modus und Strategien. Tapo und go-e 1.1.0 erkennen beim Test, ob die Steckdose misst bzw. die Wallbox die Phasen umschalten kann

### Für Addon-Autoren

- `TestResult` hat optional `provides` (was das Gerät kann, Teilmenge der `provides` des Typs, nicht leer) und `model` (Klartext, höchstens 80 Zeichen). Ein Ergebnis außerhalb des Typs wird zu `ok: false` (`core.test.providesInvalid` bzw. `core.test.resultInvalid`). `devices[].provides` im Manifest bedeutet jetzt „kann höchstens“
- `DeviceContext.provides`: was die Verbindung kann (gespeichert beim Anlegen); im Test die `provides` des Typs. Melde nur diese Capabilities
- Worker-Harness: `device(type, config, id?, { provides })` und Prüfung der Testergebnisse in `problems`; `createTestDeviceContext({ provides })`
- API: `DeviceInfo.model`, `DeviceCreateBody.provides`/`model` (422 `provides-invalid`), Backup mit `provides`/`model` je Verbindung
- `PUT /api/v1/devices/:id` nimmt `provides` und `model` (nach einem neuen Test); passt die Funktion eines Geräts nicht mehr, antwortet der Core mit dem neuen Fehlercode 409 `capability-missing` (`details.assets`)
- Manifest: `devices[].replaces` legt frühere Typen zu einem zusammen. Der Core schreibt deren Verbindungen beim Installieren, beim Update und beim Start auf den neuen Typ um (Config-Werte und `provides` aus dem Eintrag); Geräte, Erlaubnis, Modus und Strategie-Ziele bleiben. `voltgate-addon validate` prüft die Einträge. Siehe „Gerätetypen zusammenlegen“ in der Addon-Doku
- `PLATFORM_API_VERSION` ist `1.0.0-beta.42`

## 0.9.0 (18.12.2026)

- Neu unter Haus › Standort: Adresse suchen und einen Treffer wählen. voltgate trägt Breite, Länge und die passende Zeitzone ein („Aus dem Standort vorgeschlagen“). Auf der Karte korrigierst du den Pin per Ziehen, Klick oder Pfeiltasten; „Koordinaten von Hand“ öffnet die Zahlenfelder. Breite und Länge speichern jetzt fünf Nachkommastellen (etwa 1 m), auch über „Aktuellen Standort verwenden“
- Die Karte „Wer nutzt den Standort?“ zeigt, welche Addons Breite und Länge lesen, und bietet Wetter aus dem Marketplace an, wenn noch keines installiert ist
- Neu: Wetter in der Übersicht. Mit dem Addon „Wetter (Open-Meteo)“ aus dem Marketplace steht hinter der Uhrzeit die aktuelle Wetterlage mit Temperatur, z. B. „Sonnig, 17 °C“, und die Quelle als Link. Das Wetter erscheint unter „Geräte“ als Dienst mit Wolke als Symbol
- Neue Karten in der Übersicht mit den Addons aus dem Marketplace: „PV-Prognose“ (Forecast.Solar 1.1.0) mit der Prognose für heute, der Erzeugung bisher samt Abweichung, einem Tagesdiagramm und der Prognose für morgen; „Strompreis · Tibber“ (Tibber 1.1.0) mit dem Preis jetzt, der günstigsten Stunde und einer Säule je Stunde. Beide rechnen in der Zeitzone deines Hauses
- Marketplace: Addons, die seit höchstens 30 Tagen im Katalog stehen, tragen das Badge „neu“. Ist der Standort gesetzt, empfiehlt der Marketplace oben ein passendes Addon, z. B. „Passt zu deinem Haus: Wetter (Open-Meteo) nutzt den Standort deines Hauses.“, mit „Ansehen“ für den Installationsdialog
- Release-Hinweise auch für Addons: Bei einem Update zeigen Addons › Installiert und die Seite des Addons „Release-Hinweise“, sofern der Katalog sie mitliefert
- Addons sehen Breite und Länge deines Hauses nur noch mit der Berechtigung „Standort des Hauses lesen“. Installationsdialog und Addon-Seite zeigen sie an; die Zeitzone bekommen weiterhin alle Addons
- Aktualisiere Forecast.Solar nach dem Update auf 1.1.0, sonst fehlt die PV-Prognose, wenn im Addon keine eigenen Koordinaten stehen
- Datenschutz: Für die Suche geht die Adresse an OpenStreetMap (Nominatim), die Kartenausschnitte lädt dein Browser von OpenStreetMap. Gespeichert werden nur Breite, Länge und Zeitzone, die Adresse nur als Notiz. In `/etc/voltgate/config.json` schaltest du Suche bzw. Karte mit `"geocodeUrl": ""` bzw. `"tileUrl": ""` ab oder stellst andere Dienste ein. Vor einem Downgrade auf 0.8.0 diese Felder wieder entfernen, sonst startet 0.8.0 nicht

### Für Addon-Autoren

- Neue Berechtigung `permissions.location: "read"`. Ohne sie liefert `ctx.location()` für `lat` und `lon` den Wert `null`, die Zeitzone immer. Es gibt keine Bestätigung beim Aktivieren. Worker-Harness, `createTestAddonContext` und `createTestDeviceContext` verhalten sich gleich; die beiden letzten nehmen dafür die Option `permissions`
- Im Katalog-Index stehen neue Berechtigungen unter `manifest.extraPermissions`; `manifest.permissions` behält nur `network`, `history` und `upload`, damit ältere Cores den Index lesen. Der Core bricht eine Installation mit `package-mismatch` ab, wenn die Berechtigungen im Paket vom Index abweichen
- Forecast.Solar ab 1.1.0 nutzt die neue Berechtigung
- Neue Core-Capability `weather@1` (`temperature`, `condition`, `cloudCover`, `isDay`, `source`, `sourceUrl`) für die ganze Anlage; die Wetterlagen stehen in `WEATHER_CONDITIONS` (`@voltgate/sdk/schema`). Der Simulator liefert `sim-weather`, `voltgate-addon dev` legt ihn in der Standardanlage an
- Dienste zeigen das Symbol ihrer Capability: Wetter `cloud`, PV-Prognose `cloudsun`
- Neue Routen `POST /api/v1/house/geocode` und `GET /api/v1/house/location-services` (beide Scope `admin`)
- Systemeinstellungen: `latitude` und `longitude` mit Raster `0.00001` statt `0.0001`
- `startVoltgateWithAddon` startet mit `offline: true`: kein Katalog, keine Releases, keine Adresssuche, keine Karte, damit Tests nicht am Internet hängen. `offline: false` nutzt die echten Dienste
- Katalog-Index: neue, optionale Felder `added` am Eintrag sowie `published` und `notes` je Release. `voltgate-addon pack` und `release` füllen `published` und `notes` aus dem Abschnitt der Version in `RELEASES.md` (höchstens 4000 Zeichen) und warnen, wenn er fehlt; `added` setzt `release` beim ersten Eintrag
- API: `MarketplaceEntry.isNew` und `AddonInfo.updateNotes` (Release-Hinweise zum verfügbaren Update oder `null`)
- `PLATFORM_API_VERSION` ist `1.0.0-beta.39`

## 0.8.0 (18.12.2026)

- Neu: mehrere Benutzer mit den Rollen Admin und User. Admins ändern alles wie bisher, User sehen alles und können ihr eigenes Passwort ändern; Einstellungen, Haus, Geräte, Addons und Benutzer ändern nur Admins
- Du meldest dich jetzt mit Anmeldename und Passwort an. Dein bisheriges Konto heißt nach dem Update `admin` („Admin“), dein Passwort bleibt. Name und Anmeldename änderst du unter „Benutzer“
- Neu unter „Verwaltung“: „Benutzer“. Dort legst du Benutzer mit Name, Anmeldename und Rolle an; voltgate erzeugt ein Startpasswort aus drei Wörtern und vier Ziffern und zeigt es genau einmal. Bei der ersten Anmeldung legt der Benutzer ein eigenes Passwort fest, vorher kann er nichts ändern. Du kannst Rollen wechseln, Passwörter zurücksetzen und Benutzer löschen; den letzten Admin und dich selbst löschst du nicht
- Wird ein Passwort zurückgesetzt oder ein Benutzer gelöscht, ist er sofort abgemeldet, auch in offenen Fenstern
- „Mein Konto“ zeigt Name, Anmeldename und Rolle. Auf dem Telefon sehen User statt „Mehr“ den Reiter „Konto“; Seiten von Addons stehen dort unter „Weitere Seiten“
- Neu: Freigaben. Unter „Benutzer“ gibst du einem User einzelne Geräte zum Schalten frei, auch einen ganzen Raum auf einmal. Der User schaltet freigegebene Geräte in der Liste, im Gerätedetail und in der Übersicht und setzt dort Strategie-Ziele; alle anderen Geräte sieht er mit Schloss. Geräte ohne „Schalten erlauben“ lassen sich nicht freigeben
- Neu: Favoriten. Mit dem Stern in der Geräteliste oder „Favorit“ im Gerätedetail legst du Geräte oben in der Übersicht ab; jeder Benutzer hat eigene Favoriten. Die Karte heißt jetzt „Favoriten & Aktiv“ und zeigt deine Favoriten, auch wenn sie gerade nicht laufen, darunter „Außerdem an“. Ohne Favoriten zeigt sie wie bisher die geregelten Verbraucher
- Ohne Anmeldung zeigt die Übersicht die Favoriten des ersten Admins, Schalter mit Schloss und oben die Pille „Nur lesen“
- User sehen in der Übersicht „Meine Geräte“ (freigegeben, mit Raum und Schalter) und „Andere Geräte“ (eigene Favoriten ohne Freigabe und laufende Geräte, nur lesen). Auf dem Telefon begrüßt die Übersicht sie mit „Hallo <Vorname>“
- Im Gerätedetail zeigt die Karte „Wer darf schalten“, welche Benutzer das Gerät schalten dürfen, mit Link zu „Benutzer“
- In der Seitenleiste stehen dein Name, deine Initialen und deine Rolle
- „Mein Konto“ zeigt deine Sitzungen mit Gerät, Browser und letzter Aktivität. Du meldest einzelne Geräte oder mit „Alle anderen abmelden“ alle außer diesem ab
- API-Tokens gehören zum Haus, nicht zu einem Benutzer: Die Liste zeigt, wer ein Token angelegt hat, und das Token bleibt gültig, wenn dieser Benutzer gelöscht wird
- `sudo voltgate reset-password [anmeldename]` setzt ein Startpasswort für einen Benutzer (ohne Angabe für den ältesten Admin) und gibt es aus; es löscht keine Benutzer mehr
- Nach vielen Fehlversuchen für einen Anmeldenamen sperrt voltgate die Anmeldung für diesen Namen eine Zeit lang, auch von verschiedenen Geräten aus
- Das Backup enthält jetzt auch Benutzer, Freigaben, Favoriten und API-Tokens. Beim Umzug auf ein neues Gerät gelten danach die bisherigen Passwörter und Tokens; nach dem Import startest du voltgate neu und meldest dich wieder an. Die Datei enthält Passwörter und Tokens als Hash: Bewahre sie sicher auf. Backups älterer Versionen lassen Benutzer und Tokens unverändert

### Für Addon-Autoren

- `POST /api/v1/auth/login` braucht `{login, password}`, `POST /api/v1/auth/setup` `{name, login, password}`. Skripte, die sich nur mit dem Passwort anmelden, brauchen den Anmeldenamen (nach dem Update `admin`). In `PUT /api/v1/auth/password` ist `current` nur nach einem Startpasswort entbehrlich
- `GET /api/v1/system/info` enthält in `session.user` den angemeldeten Benutzer (`id`, `name`, `login`, `role`, `passwordChange`) bzw. `null` für Tokens und ohne Anmeldung. `TokenInfo.createdBy` nennt den Urheber eines Tokens
- Neu: `/api/v1/users` (nur Admin) zum Anlegen, Ändern, Zurücksetzen und Löschen von Benutzern
- Solange ein Benutzer sein Startpasswort nicht geändert hat, enden schreibende Anfragen seiner Sitzung mit 403 `password-change-required`, auch an Addon-Routen
- Freigaben: `GET /api/v1/system/info` nennt in `session.switchable` die Geräte, die die Sitzung schalten darf (`"all"` oder eine Liste). `PUT /api/v1/users/:id/grants` setzt die Freigaben eines Users (nur Admin, 422 `grant-invalid` für Geräte, die sich nicht freigeben lassen), `UserInfo.grants` nennt sie. User-Sitzungen kommen an Modus, steuernden Befehlen und Strategie-Zielen freigegebener Geräte durch, sonst 403 `not-granted`. `control`-Routen von Addons bleiben für User gesperrt
- `ViewContext` hat `session()`, `canSwitch(assetId)` und `canSetTarget(nodeId)`; zeige Schalter und Formulare danach statt nach der Stufe. Selbst gebaute `ViewContext`-Objekte in Tests brauchen die drei Methoden (`createViewContext` hat sie, mit den Optionen `session` und `assets`). Dieselbe Regel gibt es als `canSwitch`, `canSetTarget` und `grantable` aus `@voltgate/sdk`
- Favoriten: `GET /api/v1/favorites` (`{assets, owner}`; ohne Sitzung die des ältesten Admins), `PUT`/`DELETE /api/v1/favorites/:assetId` (nur mit Sitzung), WS-Thema `favorites` mit `{user}` nach jeder Änderung
- Sitzungen: `GET /api/v1/auth/sessions` liefert die eigenen Sitzungen (`id`, `device`, `browser`, `created`, `lastSeen`, `current`), `DELETE /api/v1/auth/sessions/:id` bzw. `DELETE /api/v1/auth/sessions?others=true` meldet ab (nur mit Sitzung eines Benutzers, 404 `session-not-found`)
- Backup Version 3: `GET /api/v1/backup/config` enthält `users`, `grants`, `favorites` und `tokens` (Hashes, keine Sitzungen). Der Import einer Version 3 ersetzt Benutzer und Tokens und beendet alle Sitzungen (422 `backup-no-admin` ohne Admin, `backup-invalid` bei doppelten Anmeldenamen oder Tokens). `ConfigImportResult` nennt `users` und `tokens` (`null` bei Version 1 und 2)
- `@voltgate/ui`: neu `voltgate-star` (Stern für Favoriten), `voltgate-button` mit `pressed` (Umschalter)
- `@voltgate/ui`: `voltgate-strategy-target` mit `readonly` (nur Kurzinfo und Hinweis mit Schloss), neu `voltgate-checkbox` (auch „teilweise“)
- Testing: `startVoltgateWithAddon` liefert `loginName` (`admin`), `loginPage(page, url, login, password, hash)` meldet eine Seite an, `api(page).createUser({name, login, role})` legt einen Benutzer an und liefert sein Startpasswort, `setGrants(id, assets)` setzt Freigaben. `voltgate-addon dev` meldet sich mit `admin`/`voltgate-dev` an
- `PLATFORM_API_VERSION` ist `1.0.0-beta.35`

## 0.7.0 (18.12.2026)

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
