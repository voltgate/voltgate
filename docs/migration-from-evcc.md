# Umstieg von evcc auf voltgate

Diese Anleitung beschreibt den Wechsel von evcc (und evcc-addons) zu voltgate auf demselben
Raspberry Pi. Beide laufen zuerst nebeneinander: evcc regelt weiter, voltgate entscheidet nur und
protokolliert (Schattenbetrieb, `dryRun`). Erst wenn die Entscheidungen von voltgate passen, übernimmt voltgate
die Regelung. Ein Rückweg zu evcc ist bis zum Schluss möglich.

Das Addon **Umstieg von evcc** (`evcc-import`, **Verwaltung → Addons → Marketplace**) führt durch diese
Schritte: Es zeigt, was erledigt ist, nennt die Befehle für Paket, Docker und Home Assistant und
übernimmt die Historie. Die Nummern hier sind dieselben wie im Addon.

## Checkliste

1. **voltgate einrichten.** Ist Port 80 belegt (evcc-addons), läuft voltgate automatisch
   auf Port 8080. Haus und Geräte einrichten, der Schattenbetrieb (`dryRun=true`) ist Standard.
2. **Tibber Pulse umstellen:** Im Schattenbetrieb läuft der Pulse (`tibber-pulse`) über die Bridge statt über die Cloud.
3. **Entscheidungen vergleichen.** Mindestens 7 Tage beobachten und das Entscheidungs-Log von voltgate
   mit evcc vergleichen. Abweichungen begründen oder beheben.
4. **Historie übernehmen** (freiwillig) aus einer Sicherung von evcc.
5. **evcc sichern und stoppen**, auch evcc-addons. Vorher die Konfiguration (YAML) und die Datenbank sichern.
6. **Schattenbetrieb beenden** (`dryRun=false`). Ab jetzt regelt voltgate.
7. **Port 80 übernehmen** (freiwillig) und voltgate neu starten.
8. **24 Stunden beobachten**, mit eingeschalteten Benachrichtigungen.
9. **evcc entfernen**, frühestens nach 4 Wochen.

Bei Problemen geht es bis Schritt 9 jederzeit [zurück zu evcc](#zurück-zu-evcc).

Die Schritte im Einzelnen:

## 1. voltgate einrichten

```sh
sudo apt install ./voltgate_<version>_arm64.deb
systemctl status voltgate
```

Bei der Erstinstallation prüft das Paket, ob Port 80 belegt ist. Läuft dort evcc-addons, setzt es
`"port": 8080` in `/etc/voltgate/config.json`, und voltgate ist unter `http://<pi>:8080` erreichbar. evcc
selbst bleibt auf Port 7070.

Rufst du evcc heute über eine eigene Domain oder einen Reverse Proxy auf, öffne voltgate zuerst
über die IP-Adresse und trag die Domain unter **Einstellungen → Eigene Domain** ein. Sie gilt sofort.
IP-Adresse, `voltgate.local` und Namen deines Routers (`.fritz.box`, `.lan`) gehen ohne Eintrag; andere
Namen lehnt voltgate mit „nicht freigegeben“ ab.

Danach in voltgate:

- Beim ersten Aufruf den Admin mit Name, Anmeldename (vorbelegt `admin`) und Passwort anlegen. Weitere
  Benutzer legst du unter **Verwaltung → Benutzer** an.
- Unter **Verwaltung → Haus → Standort** Name, Breite und Länge sowie die Zeitzone eintragen. Die
  Zeitzone bestimmt Tage, Tarife und Pläne wie in evcc; Breite und Länge brauchen die PV-Prognose und
  die Sonnenzeiten. Die Adresse ist optional und nur zur Anzeige.
- Unter **Verwaltung → Haus → Elektrik** am Netzanschluss die Vergütung für Einspeisung eintragen
  (in evcc der Tarif `feedin`). Die Übersicht zeigt sie beim Einspeisen; die Regelung nutzt sie nicht.
- Geräte-Addons installieren. Das Paket bringt nur die Ansichten und Strategien mit; Treiber wie
  `goe`, `lg-ess`, `shelly`, `tapo` und `tibber` kommen aus dem Marketplace. Am einfachsten über
  **Geräte**: „Gerät hinzufügen“ zeigt die Gerätetypen aus dem Katalog in der Gruppe
  „Im Marketplace“ und installiert das Addon bei der Auswahl. Shellys und das LG ESS erscheinen unter
  „Gefunden im Netzwerk“ mit dem Vorschlag „Addon installieren“. Solange der offizielle Katalog noch
  nicht online ist, die ZIPs aus dem Repository `voltgate-addons` (`npm run pack` erzeugt sie
  unter `dist/addons/`) unter **Verwaltung → Addons** mit „Addon hochladen“ hochladen.
- Unter **Geräte** jede Verbindung einordnen: Netzanschluss, PV, Speicher, Wallbox, Steckdosen
  und Haus, je mit Raum und Funktion; „Schalten erlauben“ nur für Geräte, die voltgate schalten
  soll. Die Namen der Verbraucher so wählen wie die Ladepunkte in evcc, dann schlägt der Import
  später die richtige Zuordnung vor. Priorität, Regelparameter und Strategien stehen auf der Seite
  des Geräts.
- Strategien wie in evcc einrichten (z. B. `strategy-tariff`, `strategy-battery` mit „Netzladen nach Preis“, „Schalten nach Ladestand“ und „Netzladen nach Prognose“,
  `strategy-plan`; mitgeliefert, unter **Verwaltung → Addons → Strategien** aktivieren) und `notify` für
  Benachrichtigungen (Marketplace). „Batterie-Entladung sperren“ (`batteryDischargeControl`) aus evcc
  ist hier „Halten, solange läuft“ in der Karte **Regelung** des Speichers: die Wallbox anhaken.
- Unter **Einstellungen → Regelung** bleibt „Schattenbetrieb (nur lesend)“ eingeschaltet. voltgate liest dann
  alle Werte, entscheidet und protokolliert, sendet aber keine Befehle. Die Übersicht zeigt
  solange die Pille „Schattenbetrieb“ und in der Unterzeile „Schattenbetrieb seit N Tagen“, die Seitenleiste
  ein Auge neben dem Hausnamen.

## 2. Tibber Pulse umstellen

Die Tibber-Pulse-Cloud erlaubt je Token nur eine begrenzte Zahl gleichzeitiger Verbindungen, und
evcc ist bereits verbunden. Für den Schattenbetrieb darum beim Gerätetyp „Tibber Pulse“
(`tibber-pulse`) unter „Verbindung“ die Bridge wählen: Sie liest die Pulse-Bridge direkt im lokalen
Netz. Nach der Umstellung kann sie bleiben.

## 3. Entscheidungen vergleichen

Mindestens 7 Tage lang.

Unter **Einstellungen → Entscheidungen → Alle anzeigen** steht für jeden Verbraucher, was voltgate tun
würde und warum. Mit evcc vergleichen:

- Lade-Start und -Stopp der Wallbox bei PV-Überschuss, Phasenwechsel, Mindeststrom
- Steckdosen (Reihenfolge nach Priorität, Ein- und Ausschalten)
- Batterie (Halten während des Ladens, Netzladen bei günstigem Strompreis)

Für den Vergleich Zeile für Zeile unter **Einstellungen → System → Log-Level** „Debug für 7 Tage“
wählen. Das Log zeigt dann je Regelzyklus Messwerte, Vorgaben der Strategien und die Entscheidung je
Gerät samt Begründung. Schon ohne Debug steht jeder Befehl, den voltgate senden würde, als
`command skipped` im Log, und zwar nur, wenn er vom Zustand abweicht, den das Gerät gerade meldet:
Regelt evcc gleich, entsteht keine Zeile. Geräte-Addons, die vor dem Umstellen schon liefen, einmal
unter **Verwaltung → Addons** aus- und wieder einschalten, damit auch sie Debug-Zeilen schreiben.
Debug-Zeilen stehen nur im Journal (`journalctl -u voltgate`), nicht im Dialog „Logs“.

Weicht voltgate ab, die Ursache klären: Priorität, Regelparameter des Verbrauchers, Grenzen der
Anlage oder Strategie. Die Grenzen von Netzanschluss und Stromkreisen stehen unter
**Verwaltung → Haus → Elektrik**, dort samt Auslastung je Phase und dem Hinweis „voll“, wenn eine
Grenze gegriffen hat. Abweichungen, die gewollt sind (z. B. eine andere Priorität), notieren.

## 4. Historie übernehmen (freiwillig)

Das Addon `evcc-import` übernimmt den Verlauf aus der `evcc.db`. Es ist nicht mitgeliefert:
unter **Verwaltung → Addons → Marketplace** installieren oder als ZIP (`evcc-import-<version>.zip`, erzeugt mit
`npm run pack` im Repository `voltgate-addons`) unter **Verwaltung → Addons** mit „Addon
hochladen“ laden. Beim Aktivieren fragt voltgate nach zwei Berechtigungen: Historie schreiben und Dateien
hochladen.

1. In evcc die Konfiguration öffnen und unter **Sichern & Wiederherstellen** mit „Sicherung
   herunterladen“ die Datenbank holen, ohne Verschlüsselung. evcc darf dabei weiterlaufen. Eine
   verschlüsselte Sicherung (`.age`, ab evcc 0.322) kann voltgate nicht lesen.
2. In voltgate die Seite **Umstieg von evcc** öffnen, Schritt 4 wählen und die Datei hochladen (bis 2 GB).
3. Die Zuordnung prüfen. Netz, PV, Speicher und Haus gehen auf die Messreihen der Anlage; mehrere
   PV-Anlagen fließen zusammen in „PV“. Ladepunkte und Verbraucher aus evcc werden nach Namen
   einem Verbraucher der Anlage zugeordnet. „Nicht übernehmen“ lässt eine Quelle weg.
4. **Vorschau**: Zeitraum, je Messreihe die Zahl der Viertelstunden und Tage und die Energie sowie
   die Zahl der Ladevorgänge.
5. **Importieren**. Der Fortschritt steht auf der Seite, am Ende ein Bericht. Danach zeigt die
   Ansicht **Historie** die übernommenen Tage und Ladevorgänge.

Die Sicherung enthält auch Zugangsdaten deiner Geräte. voltgate liest nur Verlauf und Ladevorgänge und
löscht die hochgeladene Datei nach dem Import. Scheitert der Import, bleibt sie für einen neuen Versuch.

Per Terminal geht es auch, aber nur, wenn evcc gestoppt ist: Solange evcc läuft, stehen die neuesten
Einträge noch nicht in der `evcc.db`, und die Kopie ist unvollständig.

```sh
scp pi:/var/lib/evcc/evcc.db .
```

Bei Docker liegt die Datei im Datenverzeichnis des Containers.

Was übernommen wird:

| evcc                                | voltgate                                                                         |
| ----------------------------------- | -------------------------------------------------------------------------------- |
| `meters` (Viertelstunden je Zähler) | 15-Minuten-Energie der Messreihen (`grid`, `pv`, `battery`, `home`, Verbraucher) |
| `meters_daily`                      | Tagesenergie (Bezug und Abgabe; Kosten nur beim Netz)                            |
| `sessions`                          | Ladevorgänge des zugeordneten Verbrauchers (Energie, Solaranteil, Kosten)        |

Hinweise:

- Werte, die voltgate schon hat, bleiben unverändert; doppelte Zeilen werden übersprungen. Du kannst den
  Import darum wiederholen, z. B. kurz vor der Umstellung mit einer frischen Sicherung. Er ergänzt, was
  fehlt, korrigiert aber nichts, was schon übernommen ist.
- Prüf deshalb die Zuordnung vor dem ersten Import. Mit einer anderen Zuordnung bleiben beim zweiten Mal
  die Ladevorgänge beim ersten Verbraucher, und der Verlauf steht bei beiden.
- Tage, die voltgate nur teilweise aufgezeichnet hat (z. B. der Tag der Installation), ergänzt der Import mit
  den Viertelstunden aus evcc auf den ganzen Tag. Die Kosten rechnet voltgate im selben Verhältnis hoch.
- Ein Ladevorgang, der bei der Sicherung noch läuft, wird ausgelassen und im Bericht genannt. Die nächste
  Sicherung nach seinem Ende bringt ihn vollständig.
- Hast du evcc zwischendurch neu aufgesetzt, importiere nur aus einer der beiden Datenbanken: Beide zählen
  die Ladevorgänge ab 1, gleiche Nummern gelten als schon vorhanden.
- Ladevorgänge, die voltgate im Schattenbetrieb schon selbst aufgezeichnet hat (mindestens die Hälfte
  ihrer Dauer), lässt der Import aus. Der Bericht zählt sie unter „schon vorhanden“.
- Beim Speicher dreht voltgate das Vorzeichen: positiv heißt Entladen.
- Ältere Ladevorgänge ohne Ende (z. B. nach einem Absturz von evcc) übernimmt voltgate mit dem Ende aus der
  Ladedauer; ohne beides werden sie übersprungen und im Bericht gezählt.
- Fahrzeuge, Kilometerstand und Ladestand speichert voltgate nicht.
- Unterstützt ist das Schema von evcc 0.321. Fehlen Tabellen oder Spalten, lehnt die Seite die
  Datei mit einer Meldung ab, die die fehlenden Spalten nennt.

## 5. evcc sichern und stoppen

Die Datenbank sicherst du in evcc unter **Sichern & Wiederherstellen**, solange evcc noch läuft (siehe
Schritt 4). Danach auf dem Gerät, auf dem evcc läuft, die Konfiguration sichern und evcc samt Autostart
stoppen. Am besten lädt dabei gerade kein Auto.

**Paket (apt)**, die letzte Zeile nur mit evcc-addons:

```sh
sudo cp /etc/evcc.yaml ~/evcc.yaml.bak
sudo systemctl disable --now evcc
sudo systemctl disable --now evcc-addons
```

**Docker:** Heißt dein Container anders, `evcc` durch seinen Namen ersetzen (`docker ps`). Ohne
`evcc.yaml` im Container entfällt die erste Zeile.

```sh
docker cp evcc:/etc/evcc.yaml ./evcc.yaml.bak
docker update --restart=no evcc && docker stop evcc
```

**Home Assistant:** Die `evcc.yaml` sichern, falls du eine benutzt. Dann das Add-on evcc öffnen, „Stoppen“
wählen und „Beim Booten starten“ und „Watchdog“ ausschalten.

Ab jetzt regelt niemand die Anlage, bis Schritt 6 erledigt ist. Die Wallbox und die Steckdosen
bleiben im letzten Zustand.

## 6. Schattenbetrieb beenden

Erst umstellen, wenn evcc gestoppt ist: Zwei Systeme dürfen nie dieselben Geräte steuern. Das Addon
„Umstieg von evcc“ gibt den Knopf „Schattenbetrieb beenden“ darum erst frei, wenn du Schritt 5 bestätigt
hast.

Vorher unter **Einstellungen → System → Log-Level** erneut „Debug für 7 Tage“ wählen, damit die
ersten Tage mit voltgate am Steuer vollständig im Log stehen. Danach fällt der Level von selbst auf
„Info“ zurück. Jeder gesendete Befehl steht als `command confirmed` bzw. `command failed` im Log.

Ohne das Addon unter **Einstellungen → Regelung** den Schalter „Schattenbetrieb (nur lesend)“ ausschalten und bestätigen. Danach beginnt eine kurze Startphase
von zwei Regelzyklen, mindestens 10 Sekunden. Erst dann sendet voltgate Befehle an die Geräte. In der Übersicht steht dann „Regelung aktiv“, der Hinweis auf den Schattenbetrieb und das Auge in der Seitenleiste verschwinden.

## 7. Port 80 übernehmen (freiwillig)

Für die Regelung ist der Port egal. Mit Port 80 brauchst du keine Portnummer in der Adresse.

In `/etc/voltgate/config.json` den Port ändern (übrige Einträge stehen lassen) und voltgate neu starten:

```json
{ "port": 80 }
```

```sh
sudo systemctl restart voltgate
```

voltgate ist danach unter `http://<pi>` erreichbar. Lesezeichen und Apps, die auf evcc-addons
zeigten, auf die neue Adresse umstellen.

## 8. 24 Stunden beobachten

Das Addon „Benachrichtigungen“ (`notify`) aus dem Marketplace installieren, aktivieren und unter **Geräte → Gerät hinzufügen** (Hersteller
„Benachrichtigungen“) mindestens einen Kanal (ntfy, Telegram oder Webhook) anlegen. „Nicht erreichbar“ ist ab Werk
für jedes Gerät an (Karte „Benachrichtigungen“ am Gerät), „Regelung pausiert“ und „Addon ausgefallen“ stehen auf der
Seite des Addons und sind ebenfalls an. Dann am ersten sonnigen Tag prüfen:

- Wallbox und Steckdosen laden nach PV-Überschuss in der festgelegten Priorität.
- Die Batterie hält während des Ladens, wenn das so eingestellt ist.
- Die Strompreis-Strategie schaltet zur günstigen Viertelstunde.
- Fällt ein Zähler aus (z. B. Pulse-Bridge ohne Strom), geht die Regelung nach 60 Sekunden in den
  sicheren Zustand, eine Benachrichtigung kommt an, und nach der Rückkehr regelt voltgate wieder.

Das Log zeigt, was voltgate tatsächlich gesendet hat. Auf dem Pi:

```sh
journalctl -u voltgate -p warning --since today
journalctl -u voltgate --since today | grep 'msg="command '
```

Die erste Zeile zeigt nur Warnungen und Fehler, die zweite jeden Befehl an ein Gerät
(`command confirmed`, `command failed`). Ohne Zugang per SSH lädst du dasselbe unter
**Einstellungen → System → Logs → Journal herunterladen** als Datei, auch mit den Debug-Zeilen.

## 9. evcc entfernen

Erst nach 4 Wochen ohne Rückweg. Die Sicherungen aus Schritt 5 aufbewahren.

- **Paket:** `sudo apt remove evcc`
- **Docker:** `docker rm evcc`
- **Home Assistant:** Add-on evcc öffnen und „Deinstallieren“ wählen

Danach kannst du auch das Addon „Umstieg von evcc“ entfernen. Der übernommene Verlauf bleibt.

## Zurück zu evcc

Passt etwas nicht, geht es jederzeit zurück, solange evcc noch installiert ist. Im Addon „Umstieg von
evcc“ führt „Zurück zu evcc“ durch dieselben Schritte. Die Reihenfolge ist wichtig: Erst hört voltgate auf
zu schalten, dann startet evcc.

1. In voltgate unter **Einstellungen → Regelung** den Schattenbetrieb einschalten (`dryRun=true`).
2. evcc starten, samt Autostart. Es ist danach wieder unter Port 7070 erreichbar.

   Paket:

   ```sh
   sudo systemctl enable --now evcc
   ```

   Docker:

   ```sh
   docker update --restart=unless-stopped evcc && docker start evcc
   ```

   Home Assistant: das Add-on evcc starten und „Beim Booten starten“ wieder einschalten.

3. Nur mit evcc-addons: Es braucht Port 80. Läuft voltgate dort, zuerst in `/etc/voltgate/config.json` wieder
   `"port": 8080` setzen und voltgate neu starten, danach evcc-addons starten:

   ```sh
   sudo systemctl restart voltgate
   sudo systemctl enable --now evcc-addons
   ```

voltgate läuft danach wieder im Schattenbetrieb weiter, und der Umstieg kann später erneut beginnen.
