# Releases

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
