# Architektur von voltgate

voltgate läuft als ein Node-Prozess (eigene Node-26-Runtime unter `/opt/voltgate/node`) und wird von systemd als Dienst `voltgate` gestartet. Addons laufen isoliert in Worker-Threads oder Prozessen. Der Core liest im Takt die Geräte, entscheidet und schaltet. Er speichert in zwei SQLite-Datenbanken und aktualisiert sich über einen Root-Updater selbst.

```
Browser / Home Assistant / Skripte
        │ HTTP :80  /api/v1 (REST, OpenAPI 3.2)  ·  /api/v1/ws (AsyncAPI 3)  ·  Shell (Lit)
        ▼
┌──────────────────────────────── voltgate (Node 26, systemd Type=notify) ───────────────────────────────┐
│ Fastify ─ Auth (Benutzer, Tokens) ─ i18n ─ Import Map ─ statische Addon-Assets                    │
│                                                                                                   │
│ Addon-Host ──MessagePort-RPC──► Worker: Geräte-Addons (Marketplace) │ strategy-* │ …              │
│   Watchdog, Backoff, resourceLimits             (optional runtime "process" → Sidecar über stdio) │
│                                                                                                   │
│ Geräte-Registry (Capabilities, Datenpunkte + Qualität, Befehle + Bestätigung)  ◄── Discovery (mDNS)│
│ Haus (Etagen, Räume, Stromkreise, Netz) + Geräte → Anlagenbaum (abgeleitet, nur lesbar)           │
│ Regelzyklus 10 s: Einlesen → Prozessabbild → Strategien → Verteilen → Sicherheit → Schreiben      │
│                   └─ Entscheidungs-Log (24 h RAM) · dry-run                                       │
│ Historie: RAM-Puffer → history.db (1 min / 15 min / Tag) · Sitzungen → voltgate.db                    │
│ Marketplace: Kataloge (signierter Index) → Installation (sha256, engines, Abhängigkeiten)         │
│ Plattform: Update-Anfrage → voltgate-update.path → Root-Updater (Signatur, Rollback)                  │
└───────────────────────────────────────────────────────────────────────────────────────────────────┘
        │ LAN/Cloud
        ▼
Geräte und Dienste der Addons, z. B. LG ESS (HTTPS), Tibber (GraphQL, Pulse Bridge), go-e, Shelly, Tapo
```

## Prozess

- `main.mjs` (`packages/core`) liest `/etc/voltgate/config.json` und öffnet `voltgate.db` und `history.db` unter `/var/lib/voltgate`. Danach installiert es die mitgelieferten Addons (`app/addons`, nur wenn sie fehlen oder neuer sind), startet die aktiven Addons, die Regelung und die Historie und hört auf `port` (Standard 80, bei belegtem Port 80 setzt die Erstinstallation 8080).
- Nach dem ersten Regelzyklus sendet der Core `READY=1` an systemd (`Type=notify`) und schreibt `/var/lib/voltgate/update/health.json` mit `{version, startedAt, ok}`. Ab dann folgt alle 20 s `WATCHDOG=1`. Node kann keine Unix-Datagram-Sockets, darum geht beides über `systemd-notify` und `NotifyAccess=all`.
- Bleibt `WATCHDOG=1` aus (`WatchdogSec=60`), etwa weil die Event-Loop hängt, beendet systemd den Prozess nach `TimeoutAbortSec=10s` und startet ihn neu (`Restart=on-failure`).
- Zeit und Timer laufen nur über die Uhr des Cores (`clock.ts`, mit Zeitraffer für Simulator und Tests). Watchdog und Herunterfahren nutzen eine eigene Echtzeit-Uhr.

## Anmeldung und Benutzer

- Benutzer haben Anmeldename (in Kleinbuchstaben gespeichert), Name, Rolle `admin` oder `user` und ein Passwort (`scrypt`). Das Setup beim ersten Start legt den ersten Admin an (vorbelegt `admin`/„Admin“); weitere Benutzer legt ein Admin unter **Benutzer** an (`/api/v1/users`).
- Eine Admin-Sitzung hat die Stufe `admin`, eine User-Sitzung `read`. Rolle und Pflicht zum Passwortwechsel liest `AuthService.resolve()` je Anfrage aus `voltgate.db`, ein Rollenwechsel wirkt deshalb sofort. API-Tokens sind Programme des Hauses: Ihr Scope gilt unabhängig vom Benutzer, der sie angelegt hat.
- Neue Benutzer und `voltgate reset-password [anmeldename]` (ohne Angabe der älteste Admin) bekommen ein Startpasswort aus drei Wörtern und vier Ziffern. Bis zum eigenen Passwort lehnt `checkScope` jede schreibende Anfrage mit 403 `password-change-required` ab, außer `PUT /api/v1/auth/password`.
- Zurücksetzen, Löschen und Passwortwechsel beenden die Sitzungen des Benutzers; `SessionStore.onEnded` meldet sie, und `SocketRegistry` (`server/ws-sockets.ts`) schließt deren WebSockets mit Code 4401. Die Shell lädt danach ihren Zustand neu. Ebenso schließen Sockets eines API-Tokens, sobald es widerrufen ist (`TokenStore.onRevoked`), und Sockets ohne Anmeldung, sobald das Lesen ohne Anmeldung aus ist (`AuthService.onPublicReadOff`), auch nach dem Import eines Backups.
- Die Sperre nach Fehlversuchen zählt je Client (ab 5) und je Anmeldename (ab 20, auch für unbekannte Namen). Jede Prüfung eines Passworts belegt vorher je Schlüssel einen Platz (`LoginRateLimiter.reserve`): so viele, wie bis zur Sperre noch Fehlversuche frei sind, nach der ersten Sperre einen. Ohne freien Platz gibt es 429 mit `retryAfter` 1; parallele Anfragen prüfen damit nie mehr Passwörter als nacheinander gestellte. Das gilt auch für das bisherige Passwort beim Passwortwechsel.
- Sitzungen merken sich beim Login Gerät und Browser aus dem User-Agent (`parseUserAgent`, der rohe Wert wird nicht gespeichert) und die letzte Aktivität (`last_seen`, höchstens alle 5 min geschrieben). Unter **Mein Konto** sieht jeder Benutzer seine Sitzungen (`/api/v1/auth/sessions`, nach außen nur eine Kurzkennung aus dem sha256) und meldet einzelne oder alle anderen ab; der Passwortwechsel übernimmt Gerät und Browser in die neue Sitzung.
- Das Backup der Konfiguration (Version 3, `backup/users-export.ts`) enthält Benutzer mit scrypt-Hash, Freigaben und Favoriten (Anmeldename → Gerät) und Tokens mit sha256, keine Sitzungen und kein `last_login`. Der Import ersetzt Benutzer und Tokens in derselben Transaktion wie das Haus und beendet alle Sitzungen; ohne Admin lehnt schon die Vorschau ab (422 `backup-no-admin`). Backups der Version 1 und 2 lassen Benutzer und Tokens unverändert und behalten Freigaben und Favoriten für Geräte, die es nach dem Import noch gibt.

**Zeitpunkt der Prüfung (→ ADR-020):** `protectRoute` hängt `checkScope` als letzten `onRequest`-Hook an jede Route mit Stufe, Host- und Origin-Prüfung laufen davor. 401 und 403 kommen damit, bevor der Core einen Body liest, ein ZIP annimmt oder Parameter prüft. Nur an Routen mit `grant` wartet die Prüfung für eine User-Sitzung bis nach der Validierung (`preHandler`), weil die Freigabe vom Gerät im Pfad oder Body abhängt. Bei Addon-Routen löst `routes-proxy.ts` die Route und ihre Stufe ebenfalls in `onRequest` auf. Das WebSocket-Upgrade prüft erst die Stufe, dann die Origin. `packages/core/test/scopes.test.ts` prüft jede Route der Spezifikation ohne Anmeldung, mit Tokens und als User; eine neue Route ohne Stufe oder mit `grant` muss dort eingetragen werden.

**Erlaubte Hostnamen (→ ADR-020):** `server/plugins/host.ts` prüft den Host-Header jeder Anfrage, vor der Anmeldung und auch für Shell, geteilte Module, Addon-Dateien und das WebSocket-Upgrade. Sonst könnte eine fremde Seite ihren Namen auf die LAN-Adresse zeigen lassen (DNS-Rebinding) und aus dem Browser eines Bewohners lesen, das Setup ausführen oder Passwörter raten; Origin und Host stimmen dabei überein.

| Erlaubt | Beispiel |
|---|---|
| IP-Adressen (IPv4, IPv6) | `192.168.1.5`, `[fe80::1]` |
| `localhost` und Namen ohne Punkt | `voltgate` |
| Hostname des Systems | Ausgabe von `hostname` |
| Endungen `.local`, `.lan`, `.home.arpa`, `.internal`, `.localdomain`, `.fritz.box` | `voltgate.local`, `pi.fritz.box` |
| Eigene Domains aus **Einstellungen → Eigene Domain** (`security.allowedHosts` in `voltgate.db`) und aus `allowedHosts` in `config.json`, jeweils genau dieser Name ohne Schema und Port | `voltgate.example.org` |

Alles andere ergibt 421 `host-not-allowed`, für Browser als reinen Text; das Log nennt jeden Namen einmal (`host rejected`, höchstens 50). `X-Forwarded-Host` zählt nicht: Reicht ein Reverse Proxy den Namen des Clients als `Host` weiter, gehört er zu den eigenen Domains. `AllowedHosts` (`settings/allowed-hosts.ts`) liest die Einstellung bei jeder Anfrage unter einem fremden Namen neu; Änderungen und der Import eines Backups gelten deshalb sofort. Ändern darf sie nur ein Admin (`PUT /api/v1/settings/security`), und nur unter einem schon erlaubten Namen: Eine fremde Domain kann sich nicht selbst freischalten. Ein Core vor 0.26 kennt `allowedHosts` in `config.json` nicht und startet damit nicht; die Einstellung ignoriert er.

## Worker und Addons

- Jedes aktive Addon läuft in einem eigenen Worker-Thread (`resourceLimits`) oder als Prozess (`runtime: "process"`). Es spricht mit dem Core per RPC über einen MessagePort bzw. über stdio.
- Ein Watchdog erkennt hängende oder abgestürzte Addons und startet sie mit wachsender Wartezeit neu. Der Rest des Cores läuft weiter. Geräte eines hängenden Addons werden `unreachable` und bekommen keine Befehle.
- Ereignisse: Der Core sendet seine Ereignisse (`session.started`/`session.ended`, `consumer.started`/`consumer.finished`, `device.unreachable`, `control.paused`, `update.available`, `addon.failed`) über den `EventBus` (`core/src/events/`). Addons abonnieren sie mit `events.subscribe` (Name, `präfix.*` oder `*`) und bekommen sie als RPC-Ereignis `event`. Eigene Ereignisse sendet ein Addon mit `events.emit` unter `<addon-id>.<name>`. Weitere Core-Methoden für Addons sind `core.location`, `history.query` (nur 15 min/Tag, höchstens 31 Tage) und `i18n.translate`.
- Läufe der Verbraucher: Eine Sitzung endet erst mit dem Ausschalten bzw. Abstecken; Verlauf, CSV und Kosten hängen daran. Wann ein Gerät _fertig_ ist, erkennt deshalb `RunMonitor` (`events/run-monitor.ts`) getrennt davon: Er liest nach jedem Regelzyklus die Datenpunkte aller Verbraucher, auch der nur gemessenen, und führt sie durch den reinen `RunTracker` (`events/run-tracker.ts`). Die Art folgt aus den Capabilities der Verbindung:

  | Art | Läuft | `consumer.started` | `consumer.finished` |
  | --- | --- | --- | --- |
  | Mit `meter.power@1` | Leistung über der Schwelle (10 W) | nach 1 min über der Schwelle, Beginn = erster Wert darüber | Wartezeit (5 min) lang höchstens die Schwelle, Ende = letzter Wert darüber |
  | Wallbox (`charger@1`) | `status = charging` | nach 1 min, einmal je Anstecken | Wartezeit (5 min) lang `complete` und `enabled`, einmal je Anstecken |
  | Nur `switch@1` | eingeschaltet | sofort | sofort beim Ausschalten |

  Ein Lauf endet nie, weil Daten fehlen: Ohne Qualität `good` (Wallbox auch bei `error`) bleibt er stehen, und die Wartezeit beginnt danach neu. Dasselbe gilt, solange voltgate das Gerät im Modus Smart selbst ausgeschaltet hat, höchstens 12 h. Der go-e meldet `complete` auch kurz beim Phasenwechsel und bei gesperrter Wallbox, deshalb zählt es nur freigegeben und über die ganze Wartezeit. Abstecken vor dem Ende verwirft den Lauf ohne Ereignis. Der Stand liegt als `events.consumerRuns` in `settings` (bei jedem Phasenwechsel, während eines Laufs alle 5 min und beim Beenden; nicht im Backup) und gilt nach einem Neustart, wenn er höchstens 12 h alt ist; eine fertige Wallbox bleibt bis zum Abstecken fertig. Schwelle und Wartezeit sind Vorgaben und je Gerät änderbar.

- Benachrichtigungen je Gerät (→ ADR-040): `NotificationService` (`notifications/service.ts`) hält je Gerät und Meldung die Regel `off`, `once` oder `always`, dazu Schwelle und Wartezeit der Erkennung (Tabelle `asset_notifications`, fehlende Einträge = Vorgabe). Der `EventBus` fragt vor dem Verteilen `decide(event, assets)` und schreibt das Ergebnis als `notify` ins Ereignis:

  | Ereignis | Regel | Vorgabe | Ändern |
  | --- | --- | --- | --- |
  | `consumer.started` | `started` | `off` | jeder angemeldete Benutzer |
  | `consumer.finished` | `finished` | `off` | jeder angemeldete Benutzer |
  | `device.unreachable` | `unreachable` | `always` | Admin |
  | `strategy-plan.plan.missed` | `planMissed` | `always` | Admin |

  Bei mehreren Geräten an einer Verbindung genügt eines, das die Meldung will. `session.*` bekommt immer `notify = false`, Ereignisse ohne Regel kein `notify`. `once` steht danach auf `off`, aber nur, wenn ein laufendes Addon über den RPC `notifications.status` mindestens einen Kanal gemeldet hat; die Angabe entfällt, sobald das Addon nicht mehr läuft. Scheitert die Entscheidung, loggt der Bus `notification decision failed` und setzt `notify = true`. Das WS-Thema `notifications` nennt nur das Gerät, dessen Regeln, Lauf oder Zustellung sich geändert haben (`null` = alle); den Stand liefert `GET /api/v1/assets/:id/notifications`. Regeln stehen im Backup der Konfiguration (`notifications`), ohne das Feld gelten die Vorgaben.
- Views der Addons lädt die Shell über eine Import Map (`/vendor/<core-version>/`). So teilen sich alle Views lit, `@voltgate/ui` und `@voltgate/sdk/view`.

## Marketplace

- Kataloge sind signierte Indizes (`index.json` + `index.json.minisig`, minisign Ed25519). Der offizielle Katalog (`voltgate`) kommt aus `catalogUrl`/`catalogKey` in `config.json` bzw. `CATALOG_URL`/`OFFICIAL_CATALOG_KEY`; fremde Kataloge (`third-party`) fügt der Admin mit URL und Public Key hinzu (Tabelle `catalogs`). Der Core lädt die Indizes beim Start und stündlich (Cache 10 min) und verwirft einen Index mit falscher Signatur oder ungültigem Inhalt; der Fehler steht am Katalog als `{code, message, details}` (`error` in `GET /api/v1/catalogs`, z. B. `catalog-invalid` oder `download-failed`), ebenso in `errors` von `GET /api/v1/marketplace/device-types`. Die Shell zeigt dazu `core.error.<code>` und unter „Technische Details“ `code · message` (`technical-details.ts`). Lässt sich ein fremder Katalog beim Hinzufügen nicht laden oder prüfen, antwortet die API mit demselben Fehler und trägt ihn nicht ein.
- Installation nach Plan (`core/src/catalog/`): Abhängigkeiten werden per Tiefensuche aufgelöst (Kanal `beta` nur für das gewählte Addon), dann werden alle Pakete geladen und geprüft (sha256, id/Version, `engines.voltgate`) und erst danach installiert und aktiviert. Scheitert ein Schritt, werden frisch installierte Addons wieder entfernt. Downgrades und Updates, die installierte Addons brechen würden, lehnt der Core ab.
- Der Katalog selbst liegt im Repo `voltgate-catalog` (YAML je Addon, `check.mjs`, `build-index.mjs`, GitHub Pages). Die Einträge der offiziellen Addons erzeugt `voltgate-addon release` (`releaseAddons` aus `@voltgate/cli`) in den beiden Repos, die Addons enthalten (siehe „Repositories“).
- Den Manifest-Auszug im Index bildet `catalogExcerpt(manifest, files)` (`@voltgate/sdk/internal`), genutzt vom Katalog-Repo und vom Fake-Katalog der Tests: Felder für Suche und Plan, dazu `devices` (Gerätetypen ohne Config), `discovery.mdns` (nur Typen nach dem alten Muster, das Cores bis 0.10 verlangen) und `discovery.extraMdns` (die übrigen, z. B. mit Unterstrich oder Großbuchstaben) und je Sprache die Texte des Addons und seiner Gerätetypen (`texts.<lang>.devices`). Diese Felder sind optional, und alle Objekte des Index erlauben zusätzliche Felder; so lesen ältere Cores neue Indizes und neue Cores alte.
- `GET /api/v1/marketplace/device-types` (`core/src/catalog/device-types.ts`) liefert die Gerätetypen nicht installierter, kompatibler Addons (Kanal `stable`, bei gleicher Id der offizielle Katalog) für den Dialog „Gerät hinzufügen“, dazu die Fehler nicht erreichbarer Kataloge. Ein Katalog ohne Public Key gilt als nicht eingerichtet und erscheint dort nicht. Die Route ist von `GET /api/v1/device-types` (installierte Addons) getrennt, damit ein langsamer Katalog die Geräteseite nicht aufhält. Die Shell installiert über `marketplace-install.ts`, das auch die Marketplace-Seite nutzt.
- Discovery mit Vorschlägen (`core/src/devices/discovery.ts`, reine Teile in `discovery-suggestions.ts`): Eine mDNS-Suche fragt alle Service-Typen auf einmal ab: die der laufenden Addons, die installierter, inaktiver Addons und die der Katalog-Angebote (`MarketplaceService.discoveryOffers()`, nur aus dem Cache, ohne Netzabruf). Typen werden ohne Rücksicht auf Groß- und Kleinschreibung verglichen (alle kleingeschrieben). Treffer für einen Typ, den ein laufendes Addon bedient, gehen an dessen `discover.identify`; der Eintrag trägt dann `service` (Typ und Name des Dienstes). Für die übrigen Treffer entsteht je passendem Addon ein Vorschlag (`suggestions`: `install` bzw. `enable`). `discover.identify` läuft also erst nach Installation bzw. Aktivierung. Der Core sucht neu, wenn sich die laufenden Addons mit Discovery ändern (`AddonManager.onChanged`) oder die Kataloge andere mDNS-Typen anbieten (`MarketplaceService.onIndexesLoaded`); während einer Suche folgt höchstens eine weitere, und `POST /api/v1/discovery/scan` wartet auf sie. Die Shell sucht nach „Addon installieren“ bzw. „Addon aktivieren“ neu und übernimmt den Eintrag mit demselben Addon und Dienst in Schritt 2 von „Gerät hinzufügen“. Erst der letzte Schritt legt Verbindung und Geräte zusammen an (`POST /api/v1/assets` mit neuer Verbindung). `discover.scan` bekommt auch im Zeitraffer mindestens 10 s echte Zeit. Die Discovery ist nur für Admins (REST und WS-Thema `discovery`), weil Funde Vorbelegungen der Verbindung enthalten können.

## Anlagenmodell

- Eine **Verbindung** (`devices`, `/api/v1/devices`) ist eine Instanz eines Gerätetyps eines Addons und liefert Datenpunkte. Sie trägt die beim Test erkannten Capabilities (`provides`) und das Modell (`model`), beide `NULL` = unbekannt. Wirksam sind die erkannten ∩ die des Typs, ohne Erkennung die des Typs (`effectiveProvides` in `core/src/devices/device-types.ts`); Baum, Belegung, Freigaben, Datenpunkte, Befehle und `device.configure` nutzen nur diesen Wert. An ihr hängen ein oder mehrere **Geräte** (`assets`, `/api/v1/assets`) mit Funktion (Netz, Erzeuger, Speicher, Verbraucher, Messpunkt, Dienst), Raum, Stromkreis und „Schalten erlauben“. Jede Capability einer Verbindung gehört höchstens einem Gerät (`reservedCapabilities` in `@voltgate/sdk/internal`).
- Das **Haus** (`/api/v1/house`) hat Etagen, Räume, Stromkreise (mit Eltern, Grenzen und einem Messpunkt als Zähler) und Netzgrenzen.
- `site/derive.ts` leitet daraus rein den Anlagenbaum (`SiteNode[]`) ab: Netz-Gerät bzw. der Knoten `grid` als Wurzel mit den Netzgrenzen, darunter Stromkreise und Geräte; Dienste und Zähler sind keine eigenen Knoten. Ein Verbraucher ohne Erlaubnis erscheint mit `meter.power@1` (Art `meter`). `SiteService` rechnet neu, wenn sich Haus, Geräte oder Addons ändern, und veröffentlicht `site`. Regelung, Energiefluss und Historie arbeiten auf diesem Baum wie früher auf dem gespeicherten.
- Steuernde Befehle (`switch@1`, `charger@1`, `charger.phases@1`, `battery.control@1`) prüft `AssetService.guardCommand` vor dem Senden, für API und Regelung gleich (409 `switching-not-allowed`).

## Regelzyklus

`CycleRunner.run` (`control/cycle-runner.ts`) läuft alle `cycleInterval` Sekunden (Standard 10, `CycleTimer`):

1. `readInputs` liest die Datenpunkte mit Qualität und Alterung.
2. `buildImage` baut das Prozessabbild aus dem abgeleiteten Anlagenbaum (siehe „Anlagenmodell“), Netz, PV, Batterie und Verbrauchern.
3. `collectDirectives` (`control/strategies.ts`) ruft `strategy.evaluate` aller aktiven Strategien parallel mit einem schreibgeschützten Abbild auf (Timeout 2 s). Im Abbild (`strategy-image.ts`) kommt der Tarif vom ersten Gerät ohne Qualität `error` (sonst `null`), die Prognose aus allen Geräten ohne `error`; erreichbare Wallboxen tragen `ImageConsumer.charger` aus `chargerBounds` (`allocator.ts`: Phasen, `needOf`, `maxCurrentOf`), also dieselben Grenzen wie in der Verteilung. Gültige Vorgaben werden pro Ziel und Gruppe (Verbraucher bzw. Speicher) nach der Reihenfolge `control.strategyOrder` arbitriert. Fällt eine Strategie aus, fehlen nur ihre Vorgaben.
4. `allocate` verteilt den Überschuss nach Priorität, unter den Grenzen der Stromkreise und Phasen. Vorgaben (`force-on`, `force-off`, `min-power`) gelten nur im Modus Smart. Die Modi An und Aus gehen immer vor. Lädt ein Speicher aus dem Netz, prüft `allocate` Verbraucher, die an sind, gegen den Spielraum ohne das Netzladen (`withoutCharge`), alles Neue (einschalten, mehr Strom für eine Wallbox) gegen die wirkliche Last (`rooms.ts`); siehe „Netzladen und Grenzen“.
5. `applySafety` prüft Netzausfall, Startphase und nicht erreichbare Geräte; im sicheren Zustand entscheidet `safeDecisions` (`safe-state.ts`) je Verbraucher, weiter unter den Grenzen der Stromkreise. Danach entscheidet `battery.ts` den Modus der Speicher, die Ziel einer Strategie sind (Vorgabe; ohne Vorgabe bleibt der Modus 60 s, danach `normal`), und der Speicher, die gerade halten: `battery-hold.ts` prüft für jeden Speicher mit „Halten, solange läuft“, ob ein Verbraucher der Liste läuft (`runState` in `consumer-running.ts`), samt 60 s Nachlauf; dann wird aus `normal` ein `hold`, `charge` und `hold` einer Strategie bleiben (→ ADR-039). Hält der Speicher nicht und ist „Reserve aus dem Netz halten“ (`keepReserve`) an, prüft `battery-reserve.ts` seinen Ladestand: Ab `REFILL_GAP_SOC` unter der Reserve wird aus `normal` ein `charge` (`core.reason.batteryReserveRefill`), bis die Reserve erreicht ist, höchstens bis zur gemeldeten Grenze `battery@1/reserveSoc`; ohne Ladestand oder Grenze mit `good` lädt er nicht nach. Ist das Netzladen wegen einer Grenze gesperrt oder fehlt für den Beginn der Platz (`chargeBlocks`), zählt jedes `charge` (Vorgabe, Haltezeit ohne Vorgabe, Nachladen) wie `normal`, auch fürs Halten. Welche Speicher nachladen (`refilling`) und bei welchen `charge` daher stammt (`refillCharge`), liegt nur in `StorageControl`. Ein Verbraucher ohne Messwert und Ladestatus zählt höchstens `HOLD_MAX_MS` nach dem Einschalten (`ConsumerState.since`) als laufend; danach endet das Halten mit `core.reason.batteryHoldExpired`, und der Speicher bleibt geführt, solange der Verbraucher an ist. Einen anderen Modus als den zuletzt gesendeten bekommt ein Speicher frühestens nach `BATTERY_SWITCH_INTERVAL_MS` (`modeLocked`); bis dahin zeigt die Entscheidung den geltenden Modus mit `core.reason.batteryModeHeld`. `charge` endet sofort, und derselbe Modus wird nach einem Fehler im nächsten Zyklus wiederholt. Der Zeitpunkt (`lastModeChange`) liegt nur im Speicher von `StorageControl`; im Schattenbetrieb beginnt er mit der Entscheidung bzw. der geloggten Rückkehr. Der Zeitpunkt „lief zuletzt“ liegt ebenfalls nur dort.
6. `write` schaltet, außer bei dry-run und Handschaltung, und Verbraucher nur mit „Schalten erlauben“ (Speicher immer). Befehle gelten erst als ausgeführt, wenn das Gerät den neuen Zustand meldet. In der Startphase (`StartupGate` in `startup.ts`) schaltet die Regelung keinen Verbraucher: Sie endet nach 2 Zyklen mit gutem Netzwert, frühestens `STARTUP_MIN_MS` nach dem ersten Zyklus, und beginnt nach dem Ende des Schattenbetriebs neu (`ControlService.saveSettings` → `CycleRunner.restartStartup`, Log `startup phase restarted`). Der sichere Zustand gilt auch in ihr. `dryRun` wird dafür neu gelesen: Wer den Schattenbetrieb während eines Zyklus einschaltet, bekommt aus diesem Zyklus keine Befehle mehr.

Jede Entscheidung landet mit Begründung im Entscheidungs-Log (24 h im RAM).

**Bausteine:** `ControlService` (`control/service.ts`) ist die Fassade für Routen, Ausblick, Historie und Ereignisse. Jeder Zustand hat genau einen Besitzer:

| Klasse | Zuständig für |
|---|---|
| `ControlService` | Takt, Beenden, Einstellungen, Schattenbetrieb; legt die übrigen an und gibt Aufrufe weiter |
| `CycleRunner` (`cycle-runner.ts`) | Reihenfolge eines Zyklus, letzter Zyklus (Abbild, Entscheidungen, Vorgaben, Pause), Startphase, WS-Thema `control`, `onCycle` |
| `ConsumerStates` (`consumer-states.ts`) | Zustand und Schutzzeiten der Verbraucher, gelernte Leistung, Sperre der Phasen, Laufzustand |
| `StorageControl` (`storage-control.ts`) | Modus der Speicher, Mindestabstand, Halten, Nachladen der Reserve, Netzladen an den Grenzen (`charge-limit.ts`, Zustand in `ChargeLocks`), Beginn und Ende des Netzladens im Log (`GridChargeLog`), Rückkehr auf `normal`, auch im Schattenbetrieb und beim Beenden |
| `ConsumerService` (`consumer-service.ts`) | Status, Einschaltschwelle, Vorschau „als ob erlaubt“, Modus, Parameter, Reihenfolge, WS-Thema `consumers` |

Die Reihenfolge in `CycleRunner.run` und `apply` gehört zum Verhalten: Handschaltungen beenden, lesen, beobachten, Vorgaben, entscheiden, anwenden (Verbraucher, Grenzen, Speicher, Pause, dann Vorschau oder Befehle), protokollieren, Schutzzeiten speichern, Listener rufen.

**Schutzzeiten und Handschaltung:** Vorgaben der Strategien beachten `minRuntime` und `minOffTime` wie der Smart-Pfad (`runtimeHold`/`offTimeHold` in `allocator.ts`), beide mindestens `MIN_SWITCH_INTERVAL_MS` (60 s), auch bei kleineren Einstellungen; ebenso die Verzögerung automatischer Phasenwechsel (`phaseInput`, nur `phaseSwitch` = `auto`). Die Modi An/Aus, der sichere Zustand, die Grenzen der Stromkreise, fest eingestellte Phasen und Rückschaltungen bei „ignorieren“ gehen darüber hinweg. Schaltet die Regelung einen laufenden Verbraucher wegen einer Stromkreisgrenze aus (`limitedOff`), merkt sie sich `limitOffAt` und schaltet ihn frühestens nach `LIMIT_OFF_MS` (5 min) bzw. `minOffTime`, wenn das länger ist, wieder ein (`limitHold`, `core.reason.circuitLimitHold`), auch im Modus An und bei Vorgaben. Geprüft wird erst die Grenze, dann die Sperre, und die Sperre nur für Verbraucher, die aus sind: Am Gerät von Hand Eingeschaltetes bleibt an, solange die Grenze passt. Zustand an/aus, `since`, `lastOff`, `lastPhaseSwitch` und `limitOffAt` jedes schaltbaren Verbrauchers (ohne Art `meter`) stehen in `settings` (`control.consumerTimes`, `ControlStore.consumerTimes`); `ConsumerStates.persist` schreibt am Ende eines Zyklus nur bei einer Änderung. Beim Start übernimmt `restoredState` (`consumer-state.ts`) die Zeiten, jede höchstens bis jetzt (Uhr nach einem Neustart früher als beim Speichern); meldet das Gerät einen anderen Zustand, gilt der Wechsel ab dieser Meldung. Ohne Eintrag gilt der Verbraucher als aus seit dem Start (`lastOff` = Startzeit), auch im Schattenbetrieb und wenn das Gerät im ersten Zyklus nicht erreichbar ist. Entfernte Verbraucher löscht `ControlStore.forget`; das Backup nimmt den Schlüssel mit den übrigen `control.*`-Einträgen mit, nach einem Import liegen die Zeiten in der Vergangenheit. Der Ablauf einer Handschaltung („Modus mit Ablauf“, `expireAt`) rechnet in der Zeitzone des Hauses (`nextExpiry` mit `atLocalTime`, → ADR-017). Bei der Handschaltung „ignorieren“ schaltet die Regelung höchstens einmal in 10 min zurück (`REVERT_INTERVAL_MS`, persistiert), danach gilt „Modus mit Ablauf“ (`core.reason.manualRevertLimit`, Warnung `manual revert limit`). Nicht erreichbare Verbraucher (Zustand ohne Qualität `good`, etwa ein Gerät im Schutzzustand mit Status `error`) schaltet sie nie zurück. Eine Rückschaltung auf „an“ überschreibt weder eine Grenze oder deren Sperre noch eine fehlende Messung und entfällt dann (`applyReverts`).

**Last eines Verbrauchers (→ ADR-015, ADR-016):** `AllocConsumer.load` ist die aktuelle Last in W und gilt gleich für die Last des Kreises, den Abzug im Spielraum, die Prüfung der Grenze und den Überschuss (`reclaimed`). Sie zählt nur, wenn das Gerät selbst „an“ meldet, nicht bei simuliertem Zustand im Schattenbetrieb (`loadNow` in `cycle.ts`): guter Messwert (auch 0 W), sonst bis `LAST_POWER_MS` der letzte, danach der Bedarf `limitNeedOf` (höherer Wert aus Nennleistung und gelernter Leistung), bei Wallboxen der eingestellte Strom. Am Netzanschluss ohne Phasenströme (`currents`) zählt der Strom ungünstig (`phaseSplit` in `circuits.ts`): eine dreiphasig ladende Wallbox und ein dreiphasiger Speicher, der lädt, auf drei Phasen, zusammen höchstens der gemessene Netzbezug, alles Übrige auf einer Phase. Vom Speicher zählt dabei nur die Ladeleistung, die weder PV noch ein entladender Speicher deckt (`threePhaseStoragePower`); fehlt einer dieser Werte, zählt er auf einer Phase. Seine Phasen kommen aus dem Feld am Speicher, sonst aus `battery@1/phases`, sonst gilt eine (`storagePhases`); mit Phasenströmen gilt die höchste Phase. In Kreisen ohne eigenen Zähler ersetzt dieselbe Schätzung die fehlende Messung (`loadEstimates`, Parameter `estimates` in `circuits.ts`), ebenso in der Anzeige der Auslastung. Ein laufendes Gerät prüft die Regelung mit seiner Last, eines, das aus ist, mit `limitNeedOf`; ein Standby-Messwert zählt nicht als Bedarf. Ist der Bedarf nicht bekannt (keine Nennleistung, unter `LEARN_MIN_POWER` nichts gelernt), bleibt es aus, solange die Grenze schon ohne das Gerät überschritten ist (`overLimit`). Eine erreichbare Wallbox ohne Auto oder mit vollem Auto (Status `idle` bzw. `complete`) belegt nichts, auch wenn sie freigegeben ist (`isRestingCharger` in `decidedLoad`); ihre gemessene Last wird dafür nicht abgezogen (`cycleHeadrooms`), ohne Leistungsmessung zählt sie 0 W (`isResting` in `circuits.ts`). Will ein Auto laden, gilt ab dem nächsten Zyklus wieder ihr Strom. Die Einschaltschwelle bei Überschuss rechnet weiter mit `needOf` (Nennleistung vor gelernter Leistung). Eine neu eingetragene Nennleistung setzt die gelernte zurück.

**Aktualität der Eingänge (→ ADR-015):** Der Netzwert gilt nur mit Qualität `good` und höchstens 30 s alt (`GRID_MAX_AGE_MS` in `safety.ts`), auch wenn ein Gerätetyp ein größeres `staleAfter` hat; danach Banner `gridStale` und nach `holdAfterStale` der sichere Zustand. Der Speicher zählt in der Verteilung nur mit Werten `good`; ohne sie gilt bis 60 s (`LAST_POWER_MS`) der letzte Wert, wobei nur Entladung zählt (`max(power, 0)`). Danach ist der Speicher „ohne Messung“ (`batteryOf` in `cycle.ts`, `AllocInput.batteryUnmeasured`). Ein Stromkreis ist „ohne Messung“, wenn ein Zähler, aus dem seine Last entsteht, keinen Wert mit `good` hat, auch wenn noch keiner da ist (`Load`/`Headroom.unmeasured`, `Cap.unmeasured` für jeden Knoten auf dem Pfad in `circuits.ts`). Gilt einer der beiden Fälle, wird nach `unreachable` und vor Modus und Vorgabe nichts eingeschaltet (`core.reason.circuitUnmeasured` bzw. `batteryUnmeasured`): Aus bleibt aus, An bleibt an, eine Wallbox senkt ihren Strom höchstens, aber nicht unter `minCurrent`. Die Grenzen der gemessenen Kreise auf dem Pfad gelten dabei weiter (`Cap.measured`): Laufendes darüber geht aus, eine Wallbox pausiert. Ebenso im sicheren Zustand (`safeDecisions`): Er schaltet mit `on` nur ein, wenn alle Kreise auf dem Pfad gemessen sind, der Bedarf passt und keine Sperre läuft; der Strom einer laufenden Wallbox steigt nicht. Ohne guten Netzwert gilt ein Netzanschluss mit Grenze selbst als „ohne Messung“ (`cycleHeadrooms`). Die Anzeige der Eingänge (`cycleInputs`) zeigt die Werte unabhängig von der Qualität.

**Wallbox (→ ADR-015):** Ein Phasenwechsel läuft im Hintergrund als Folge von Schritten (`stepsFor` in `write.ts`): `enable false` (nur wenn freigegeben), Warten auf stromlos (jede Sekunde `isIdleCharger` aus `devices/commands.ts`: Status mit Qualität `good` und ≠ `charging`, `meter.power@1` mit Qualität `good` und unter 100 W, ohne Leistungsmessung nur der Status; nach einem `enable false` zählen nur Werte, die danach gemeldet wurden; höchstens `PHASE_IDLE_TIMEOUT_MS`, im Zeitraffer über `realFloor`), `setPhases`, dann `PHASE_SETTLE_MS` Pause. Strom und Freigabe gehören nicht dazu, sie setzt ein folgender Zyklus über die normale Verteilung. Wird die Wallbox nicht stromlos, entfallen die übrigen Schritte (Warnung `phase switch aborted`), und `ConsumerState.phaseBlockedUntil` sperrt weitere Wechsel für `PHASE_BLOCK_MS`. `DeviceManager.command` lehnt `setPhases` unter Last und ohne gültigen Status mit 409 `charger-busy` ab, für API und Regelung gleich. Mit `phaseSwitch` = `auto` geht es von einer auf drei Phasen erst, wenn der Überschuss `PHASE_UP_MARGIN_W` über der Mindestleistung von drei Phasen liegt (bei 6 A: 4640 W); zurück auf eine Phase geht es, sobald er unter der Mindestleistung liegt (4140 W), beides nach `phaseSwitchDelay`. Der Ladestrom einer laufenden Wallbox steigt im Smart-Pfad und im Überschussanteil von `min-power` höchstens alle `CURRENT_RAISE_MS` (`currentRaisedAt`) und sinkt höchstens alle `CURRENT_LOWER_MS` (`currentLoweredAt`, `limitCurrentChange` in `allocator.ts`). Liegt der bisherige Strom über dem Spielraum eines Kreises oder der Höchstleistung, sinkt er sofort auf diese Grenze. Ausgenommen sind das Einschalten, `force-on` und der Modus An. Liegt die Höchstleistung (`maxPower`) unter der kleinsten Ladeleistung mit den aktuellen Phasen (`minCurrent × 230 V × Phasen`), lädt die Wallbox nicht (`chargerBlocked`, `core.reason.chargerBelowMinimum`), in jedem Modus und mit jeder Vorgabe. Reicht sie nur für eine Phase, wechselt eine umschaltbare Wallbox im Modus Smart mit `phaseSwitch` = `auto` nach `phaseSwitchDelay` auf eine Phase, unabhängig vom Überschuss (`PhaseInput.maxPhases`). Strategien sehen für eine blockierte Wallbox `maxPower` 0. Der sichere Zustand einer Wallbox ist `off` oder `hold`, ein früher gespeichertes `on` gilt als `off` (`effectiveSettings`).

**Rückkehr der Speicher (→ ADR-015):** Außerhalb des Schattenbetriebs setzt `write` in jedem Zyklus, auch in der Startphase, jeden Speicher mit `battery.control@1` auf `normal`, den keine aktive Strategie führt, der nicht gerade hält (samt Nachlauf) oder seine Reserve nachlädt und der einen Modus ≠ `normal` mit Qualität `good` meldet (`normalizeCandidates` in `battery.ts`), frühestens `BATTERY_SWITCH_INTERVAL_MS` nach dem letzten Wechsel, aus `charge` sofort. Ohne diesen Abstand gehen Speicher im sicheren Zustand, ohne Netzanschluss, beim Wechsel in den Schattenbetrieb und beim Beenden auf `normal`. Im sicheren Zustand und ohne Netzanschluss im Baum gilt das für alle Speicher (`SafetyResult.normalizeAll`). Gilt die Verteilung gerade nicht (Netzwert fehlt kürzer als `holdAfterStale`, Startphase), behalten geführte Speicher ihren Modus; endet dabei das Nachladen der Reserve, gilt der Speicher als nicht geführt und geht sofort auf `normal`, auch mit Strategie-Ziel. Nach einem fehlgeschlagenen oder unbestätigten Befehl folgt der nächste Versuch frühestens nach 60 s; geloggt wird nur beim Senden (`battery set to normal` mit `cause`). Beim Wechsel `dryRun` false → true geht jeder Speicher einmal auf `normal`, mit frischem Abbild; läuft für ihn noch ein Befehl, folgt das im nächsten Zyklus.

**Beenden:** `stopCore` ruft nach dem HTTP-Server (`forceCloseConnections: true`, damit ein offener Browser das Schließen nicht aufhält; das erfasst nur HTTP, keine Sockets nach dem Upgrade), den Ereignisquellen, Marketplace und Discovery `ControlService.shutdown()` auf, vor Historie, Anlage und Addons. `shutdown()` hält den Takt an, wartet bis 15 s auf laufende Befehle und setzt danach außerhalb des Schattenbetriebs alle Speicher mit Modus ≠ `normal` auf `normal` (Bestätigung bis 15 s). Wallboxen und Schalter bekommen keinen Befehl. Fehler werden geloggt (`control shutdown unconfirmed`). `main.ts` beendet den Prozess spätestens nach 40 s (`SHUTDOWN_TIMEOUT_MS`), unter `TimeoutStopSec` von systemd. WebSockets schließen beim Herunterfahren mit 1001 (`shutdown`); wer den Close-Frame nach 1 s (`WS_CLOSE_GRACE_MS`, Echtzeit) nicht beantwortet, etwa ein Handy im Standby, wird getrennt (`closeSocketsOnShutdown` in `server/shutdown.ts`). Sonst hielte `ws` den Socket bis zu 30 s offen, und `app.close()` wartete so lange. Sockets beendeter Sitzungen schließen weiter mit 4401. `stopCore` wartet höchstens 3 s Echtzeit auf den HTTP-Server (`HTTP_CLOSE_LIMIT_MS`, `closeHttp`). Nach dem Limit bzw. bei einem Fehler loggt es `warn "http close slow"` bzw. `"http close failed"` und macht mit `ControlService.shutdown()` weiter; `app.close()` läuft dann im Hintergrund weiter. Mit Worker-Addons ergibt das höchstens 3 + 15 + 15 + 5 = 38 s (HTTP, laufende Befehle, Bestätigung der Speicher, RPC `stop`), unter `SHUTDOWN_TIMEOUT_MS`.

**Netzladen und Grenzen (→ ADR-015):** Netzladen endet an einer Grenze vor den Verbrauchern. „Lädt aus dem Netz“ heißt: gemeldeter Modus `charge` und mehr als `CHARGING_MIN_W` Ladeleistung, beides `good`. Es zählen nur der Netzanschluss und Stromkreise mit eigenem Zähler (`meteredPath`); ohne Zähler steckt der Speicher nicht in der gerechneten Last.

- **Sperre:** Ist die wirkliche Last eines solchen Knotens über der Grenze oder weist `allocate` einen Verbraucher im Modus An ab, der ohne das Netzladen sofort anginge (`LimitViolation.yields`), lädt der Speicher `CHARGE_LIMIT_MS` lang nicht aus dem Netz (`core.reason.batteryChargeLimited`, einmal je Beginn `warn "grid charging limited"`). Passt der Verbraucher auch ohne Netzladen nicht, lädt der Speicher weiter.
- **Entlastung:** Laufende Verbraucher zählen gegen die Last ohne das Netzladen, solange es läuft und nach seinem Ende, bis alle Zähler auf dem Pfad nach dem Abfall der Batterieleistung neu gemessen haben, ab Beginn der Sperre bzw. ab dem Ende höchstens `CHARGE_RELIEF_MS`. Wirkt `normal` am Gerät nicht, zählt danach wieder die wirkliche Last, und eine neue Entlastung gibt es erst, wenn der Speicher aufgehört hat zu laden. PV-Überschuss, der den Speicher auch ohne Netzladen lädt, ist kein Spielraum.
- **Beginn:** Wechselt ein Speicher auf `charge`, muss seine Ladeleistung unter jede Grenze passen, gerechnet mit dem Spielraum **nach** der Verteilung (`AllocResult.headrooms`). Es gilt das Größere aus dem Feld „Ladeleistung aus dem Netz“ und der höchsten gemessenen Leistung im Modus `charge`; eine laufende Entladung kommt dazu, laufendes PV-Laden zählt schon. Mehrere Speicher kommen nacheinander dran. Sonst bleibt er auf `normal` (`core.reason.batteryChargeNoRoom`), auch ohne gültige Messung des Knotens oder des Speichers.

Sperre und Entlastung entstehen nur mit gutem Netzwert (`GridWatch`) nach der Startphase und liegen nur im Speicher (`ChargeLocks` in `charge-locks.ts`); nach einem Neustart greift die Prüfung vor dem Beginn. `applySafety` bekommt immer den Spielraum mit der wirklichen Last.

**Feste Schutzgrenzen** (keine Einstellungen, → ADR-015):

| Konstante | Modul | Wert | Bedeutung |
|---|---|---|---|
| `GRID_MAX_AGE_MS` | `control/safety.ts` | 30 s | Höchstalter des Netzwerts, auch mit Qualität `good` |
| `STARTUP_MIN_MS` | `control/startup.ts` | 10 s | Mindestdauer der Startphase nach dem Start und nach dem Schattenbetrieb, zusätzlich zu 2 Zyklen mit gutem Netzwert |
| `LAST_POWER_MS` | `control/cycle.ts` | 60 s | Ersatzwert für Leistung und Speicher ohne Wert mit `good` |
| `BATTERY_GRACE_MS` | `control/battery.ts` | 60 s | Ein geführter Speicher ohne Vorgabe bleibt so lange im Modus; Ausnahme: `charge` aus dem Nachladen der Reserve |
| `BATTERY_SWITCH_INTERVAL_MS` | `control/battery.ts` | 60 s | Mindestabstand zwischen zwei verschiedenen Modi eines Speichers; Ausnahmen siehe „Rückkehr der Speicher“ |
| `HOLD_AFTER_MS` | `control/battery-hold.ts` | 60 s | So lange hält ein Speicher nach dem Stopp des letzten Verbrauchers aus „Halten, solange läuft“ |
| `REFILL_GAP_SOC` | `control/battery-reserve.ts` | 2 Prozentpunkte | So weit unter der Reserve beginnt das Nachladen aus dem Netz („Reserve aus dem Netz halten“) |
| `HOLD_MAX_MS` | `control/consumer-running.ts` | 12 h | So lange nach dem Einschalten zählt ein Verbraucher ohne Messwert höchstens als laufend (Halten am Speicher) |
| `RUNNING_POWER_W` | `control/consumer-running.ts` | 100 W | Darüber läuft ein Verbraucher ohne Ladestatus (Halten am Speicher) |
| `RUN_MIN_MS` | `events/run-tracker.ts` | 1 min | So lange muss ein Verbraucher arbeiten, bevor er als „gestartet“ gilt (nur Ereignisse) |
| `RUN_PAUSE_MAX_MS` | `events/run-tracker.ts` | 12 h | Danach entfällt ein Lauf, den voltgate im Modus Smart angehalten hat, ohne `consumer.finished` |
| `RUN_STATE_MAX_AGE_MS` | `events/run-tracker.ts` | 12 h | Höchstalter gespeicherter Läufe nach einem Neustart |
| `NORMALIZE_RETRY_MS` | `control/write.ts` | 60 s | Abstand zwischen zwei Versuchen, einen Speicher auf `normal` zu setzen, nach einem Fehler |
| `HOLD_AFTER_MODE_MS` | `control/write.ts` | 2 s | Gegenläufige Entscheidungen nach Modus oder Handschaltung verworfen |
| `REVERT_INTERVAL_MS` | `control/manual-override.ts` | 10 min | Höchstens eine Rückschaltung („ignorieren“) je Verbraucher, danach „Modus mit Ablauf“; die Zeit steht in `settings` (`control.manualReverts`) |
| `PHASE_IDLE_TIMEOUT_MS` | `control/write.ts` | 30 s | Höchstens so lange wartet ein Phasenwechsel auf eine stromlose Wallbox |
| `PHASE_SETTLE_MS` | `control/write.ts` | 10 s | Pause nach `setPhases`, bevor ein Zyklus die Wallbox wieder freigibt |
| `PHASE_BLOCK_MS` | `control/write.ts` | 5 min | Sperre der Phasen nach einem abgebrochenen Wechsel |
| `IDLE_POWER_W` | `devices/commands.ts` | 100 W | Darunter gilt eine Wallbox als stromlos |
| `CURRENT_RAISE_MS` | `control/allocator.ts` | 30 s | Mindestabstand zwischen zwei Erhöhungen des Ladestroms |
| `CURRENT_LOWER_MS` | `control/allocator.ts` | 10 s | Mindestabstand zwischen zwei Senkungen des Ladestroms (1 s Toleranz); an einer Grenze sofort |
| `PHASE_UP_MARGIN_W` | `control/phases.ts` | 500 W | Überschuss über der Mindestleistung von drei Phasen für den Wechsel von einer auf drei Phasen |
| `MIN_SWITCH_INTERVAL_MS` | `control/allocator.ts` | 60 s | Untergrenze für `minRuntime`, `minOffTime` und `phaseSwitchDelay` (automatische Phasenwechsel) in Entscheidungen der Regelung |
| `CHARGE_LIMIT_MS` | `control/charge-limit.ts` | 5 min | So lange lädt ein Speicher nach einer Überlastung nicht aus dem Netz |
| `CHARGE_RELIEF_MS` | `control/charge-limit.ts` | 60 s | So lange zählt nach dem Ende des Netzladens für laufende Verbraucher höchstens noch die Last ohne den Speicher |
| `CHARGING_MIN_W` | `control/charge-limit.ts` | 100 W | Ab dieser Leistung lädt ein Speicher im Modus `charge` aus dem Netz |
| `LIMIT_OFF_MS` | `control/allocator.ts` | 5 min | So lange bleibt ein Verbraucher nach einer Abschaltung an einer Stromkreisgrenze mindestens aus, in jedem Modus; ein längeres `minOffTime` geht vor |
| `COMMAND_TIMEOUT_MS` | `devices/commands.ts` | 15 s | Bestätigung eines Befehls, auch beim Beenden |
| `HTTP_CLOSE_LIMIT_MS` | `server/shutdown.ts` | 3 s | Längste Wartezeit auf den HTTP-Server beim Beenden, damit die Speicher auf `normal` gehen |
| `SHUTDOWN_TIMEOUT_MS` | `main.ts` | 40 s | Harte Grenze für das Herunterfahren |

## Ausblick

`GET /api/v1/assets/:id/outlook` (Scope `read`) erklärt für das Popup in „Favoriten & Aktiv“, wie sich ein Verbraucher bzw. Speicher im Modus Smart verhält (`OutlookService` in `control/outlook.ts`, Schema `AssetOutlook`):

- Erlaubnis aus `AssetService.switching`: `allowed`, `not-allowed` (Verbraucher ohne „Schalten erlauben“) bzw. `unsupported` (ohne Schalter oder Wallbox, Speicher ohne `battery.control@1`). Ohne Erlaubnis fehlen Schwelle und Strategien.
- Verbraucher: Modus, Handschaltung und Begründung des letzten Zyklus aus `ControlService.consumers()`, die Einschaltschwelle aus `ControlService.threshold` mit derselben Formel wie die Verteilung (`outlookThreshold`/`switchOnThresholdOf` in `allocator.ts`: `needOf × sunShare`, Wallbox mit `max(minCurrent × 230 V × Phasen, minPower)`), dazu die Herkunft des Bedarfs (`charger`, `nominal`, `learned`). Dieselbe Schwelle steht als `threshold` in `ConsumerStatus` (`GET /api/v1/consumers`, WS-Thema `consumers`) für die Karte „Regelung“, `null` für nur gemessene Verbraucher.
- Speicher: Modus und Begründung aus der letzten `BatteryDecision` (`ControlService.batteryDecision`), ohne führende Strategie `null` (Normalbetrieb).
- Strategien mit aktivem Ziel auf dem Gerät in der Reihenfolge `control.strategyOrder`, je mit ihren geplanten Zeiten aus `StrategyService.outlook` (→ ADR-037): RPC `strategy.outlook` an alle parallel, nur auf Abruf und nie im Regelzyklus, mit dem Abbild des letzten Zyklus und Timeout 2 s (`realFloor`). `control/strategy-outlook.ts` prüft das Ergebnis gegen `StrategyOutlook` (Hinweis im Namensraum des Addons), schneidet die Slots auf `[jetzt, jetzt + 24 h]`, sortiert sie und legt gleichartige aneinanderstoßende zusammen. Zustände: `ok`; `none` vor dem ersten Zyklus und bei `unknown-method` (Strategie ohne `outlook` oder ältere Runtime, ohne Log); `failed` bei Timeout, Fehler, ungültigem Ergebnis oder gestopptem Addon, mit Warn-Log `strategy outlook failed` höchstens einmal je Strategie und Minute. `OutlookService` hält das Ergebnis 30 s je Gerät vor (`OUTLOOK_CACHE_MS`, über die Uhr). Geänderte Ziele verwerfen es für ihr Gerät, eine neue Reihenfolge für alle (`StrategyService.onChanged` → `OutlookService.forget`); Antworten, die dabei noch unterwegs sind, kommen nicht mehr in den Cache. Das Popup lädt jede Minute neu.

Der Core sagt den PV-Überschuss nicht voraus: Ohne Priorität der Verbraucher und Verhalten des Speichers wäre eine Schätzung oft falsch. Die Antwort ist eine Erklärung, keine Zusage; die Regelung entscheidet jeden Zyklus neu. Andere Funktionen ergeben 422 `outlook-unsupported`.

## Logging und Diagnose

Core, Addons (über `ctx.logger`, beim Core mit `addon=<id>`) und Updater schreiben logfmt nach stdout/stderr; unter systemd landet alles im Journal (→ ADR-022, ADR-038). Die Level bedeuten:

| Level | Inhalt |
| --- | --- |
| `error` | eine Operation ist fehlgeschlagen und braucht Aufmerksamkeit |
| `warn` | unerwarteter, aber abgefangener Zustand (Befehl fehlgeschlagen, Pause, Grenze überschritten) |
| `info` | fachliche Ereignisse und Wechsel: jeder Befehl an ein Gerät, Schalten, Speichermodus, Einstellungen |
| `debug` | Details für die Fehlersuche, z. B. Anfragen an die API |

**Fehlergrenze der Listener:** Dienste melden Änderungen über `listenersOf` bzw. `callListener` (`packages/core/src/listeners.ts`, Klasse `Listeners` aus `@voltgate/sdk/internal`): Scheitert ein Listener, laufen die übrigen und der Aufrufer weiter, und im Log steht `error "<name> listener failed"`, nie mit Nutzdaten, Hashes oder Token-IDs.

**Level zur Laufzeit:** Admins stellen den Level unter **Einstellungen → System → Log-Level** um (`GET`/`PUT /api/v1/system/log-level`, Scope `admin`): „Info“, „Debug für 24 h“, „Debug für 7 Tage“ oder „Debug dauerhaft“. `LogLevelService` (`settings/log-level.ts`) speichert die Wahl als `diagnostics.logLevel` (nicht im Backup, sie gehört zur Anlage) mit dem Ende `until`, setzt den Level des Core-Loggers samt aller `child` und des Fastify-Loggers und schickt ihn per RPC-Ereignis `log.level` an alle laufenden Addons. Ein abgelaufenes Debug fällt über einen Timer der Uhr bzw. beim nächsten Start auf `info` zurück (`log level expired`); jede Änderung steht als `log level changed` mit `by` im Log. `logLevel` aus `config.json` ist die Untergrenze: Steht dort `debug`, bleibt es dabei (`forced`), die Auswahl in der UI ist dann gesperrt. Der Ring für den Dialog „Logs“ (2000 Zeilen) nimmt nur Zeilen ab `info` auf, damit `debug` ihn nicht in Minuten überschreibt; `debug` steht nur im Journal.

**Befehle:** Jeder Befehl an eine Verbindung läuft über `DeviceManager.command(id, body, origin)` mit dem Ursprung `source` (`control`, `api`, `shutdown`) und bei der API dem Urheber `by` (Anmeldename bzw. `token:<id>`). Geloggt werden `debug "command sent"` beim Beginn, `info "command confirmed"` mit `ms` und `warn "command failed"` mit `code` und `error`, auch wenn der Befehl schon vor dem Senden abgewiesen wird (deaktiviert, keine Erlaubnis, Kennung, Wallbox nicht stromlos). Argumente stehen als einzelne Felder nur mit geprüften Namen (`commandFields` in `devices/command-log.ts`); alle übrigen zusammen als JSON in `args`, damit Argumentnamen aus der API keine Logzeilen fälschen.

```
level=info msg="command confirmed" device=wallbox capability=charger@1 name=setCurrent current=16 ms=840 source=control
level=info msg="command confirmed" device=plug-1 capability=switch@1 name=set on=true ms=310 source=api by=anna
level=warn msg="command failed" device=plug-1 capability=switch@1 name=set on=true source=control code=command-unconfirmed error="…"
```

**Schattenbetrieb:** `CommandPreview` (`control/preview.ts`) bildet in jedem Zyklus die Befehle, die außerhalb des Schattenbetriebs gesendet würden, und vergleicht dafür das Ziel mit dem **gemeldeten** Gerätezustand (der Zustand der Regelung folgt im Schattenbetrieb den eigenen Entscheidungen): Schalter über `switch@1.on`, Wallboxen über `stepsFor` (Strom, Freigabe, Phasen, ohne Wartezeiten), geführte Speicher über den gemeldeten `mode`, nicht geführte über `normalizeCandidates`. Gesperrte Verbraucher (Modus, Handschaltung) bleiben außen vor; ohne Verteilung (Halten, Startphase) zählen nur geänderte Entscheidungen. Eine Zeile `info "command skipped"` mit `dryRun=true` entsteht nur, wenn sich die Befehlsfolge eines Geräts gegenüber dem letzten Zyklus ändert; regelt das bisherige System gleich, entsteht keine.

```
level=info msg="command skipped" consumer=wallbox device=wallbox capability=charger@1 name=setCurrent current=10 source=control dryRun=true
level=info msg="command skipped" storage=ess device=ess capability=battery.control@1 name=setMode mode=hold source=control dryRun=true
```

**Regelzyklus bei `debug`:** Nach dem Eintrag ins Entscheidungs-Log schreibt `CycleLog` (`control/cycle-log.ts`) je Zyklus eine Zeile `cycle`: Eingangswerte, Verbrauch `consumption` (Netz + PV + Batterie; fehlt, wenn einem vorhandenen Gerät der Wert fehlt), gemeldeter Modus je Speicher `storage.<id>`, Abstand zur Nulleinspeisung `gridReserve` [W] (Einstellung „Reserve“ der Regelung, nicht die des Speichers), `dryRun` und bei einer Pause `pause` und `pause.<param>`. Angewandte Vorgaben (`directive`), Entscheidungen je Verbraucher (`decision`) und je geführtem Speicher (`battery decision`) stehen nur da, wenn sich Vorgabe, Aktion, Wert, Phasen, Modus oder Begründung ändern oder die Regelung etwas schaltet (`changed=true`); `until` und Zahlen in Begründungen („noch 290 s“) zählen nicht. Fällt eine Sache weg, steht `directive ended`, `decision ended` bzw. `battery decision ended` da. Beim ersten Zyklus, nach dem Umschalten auf „Debug“ und danach alle `FULL_STATE_MS` (15 min) kommt der volle Stand, markiert mit `full=true` an der Zeile `cycle`; dort kann eine Auswertung beginnen. Alle Zeilen tragen `cycle=<n>`, für jede Sache gilt die letzte Zeile davor. Begründungen stehen als `reason` und `reason.<param>`, fehlende Werte ohne Feld. Bei `info` entfällt das ganz. Das Entscheidungs-Log in der Oberfläche enthält weiter jeden Zyklus.

```
level=debug msg=cycle cycle=8123 grid=-2350 pv=4100 battery=-800 soc=62 priorityUntilSoc=80 consumption=950 storage.ess=normal gridReserve=100 available=2250 dryRun=true full=true
level=debug msg=directive cycle=8123 addon=strategy-tariff strategy=tariff target=boiler kind=force-on until=2026-12-30T10:15:00.000Z reason=…
level=debug msg=decision cycle=8123 consumer=wallbox action=on value=10 phases=1 changed=false reason=core.reason.surplus
level=debug msg=decision cycle=8123 consumer=plug-1 action=off changed=false reason=core.reason.insufficientSurplus reason.need=1380
level=debug msg="battery decision" cycle=8123 storage=ess mode=normal changed=false reason=core.reason.batteryNormal
```

**Journal:** Unter systemd setzt der Core vor jede Zeile auf stdout/stderr das Präfix `<n>` mit der syslog-Priorität (`debug` 7, `info` 6, `warn` 4, `error` 3; `journalPrefix` in `@voltgate/sdk/internal`), der Updater ebenso. journald übernimmt sie als Priorität und entfernt das Präfix, darum filtert `journalctl -u voltgate -p warning` nach Level. Ob die Ausgabe ins Journal geht, prüft `journalStreamOf` (`@voltgate/sdk/internal/node`): `JOURNAL_STREAM=<dev>:<ino>` muss zu fd 1 oder 2 passen, weil Kindprozesse die Variable erben. Ring und Tests bekommen kein Präfix. Admins laden das Journal unter **Einstellungen → System → Logs** herunter (`GET /api/v1/system/journal?range=today|24h|7d`, Scope `admin`, `voltgate-journal-<tag>.log.gz`): `JournalExport` (`platform/journal.ts`) startet `journalctl -u voltgate -u voltgate-update --since=@<s> -o short-iso --no-pager --quiet` mit festen Argumenten (aus der Anfrage nur der geprüfte Bereich als Zahl) und streamt gzip ab der ersten Ausgabe; scheitert journalctl davor oder läuft der Core nicht unter systemd, antwortet die Route 503 `journal-unavailable`, bricht der Client ab, endet journalctl. Lesen darf der Dienst über `SupplementaryGroups=systemd-journal` in `voltgate.service`. Der Download enthält auch die `debug`-Zeilen, die der Ring nicht hat.

**Meldungen nur beim Wechsel:** Zustände stehen beim Beginn und beim Ende im Log, nicht je Zyklus bzw. Meldung: `control paused`/`resumed`, `circuit limit exceeded` (`warn`, Schlüssel Verbraucher und Knoten, nur in Zyklen mit aktiver Verteilung, `LimitWatch` in `control/limit-watch.ts`; mit Grenzwert, Last in W und A und der Grundlage `basis`: `currents` = gemessene Phasenströme, `assumed` = aus der Leistung geschätzt mit `threePhaseW`/`singlePhaseW`, `devices` = Summe der Geräte) und `circuit limit ok` (`info`), `grid charging limited` (`warn`, einmal je Sperre, gleiche Felder, bei einem blockierten Verbraucher auch `consumer`), `grid charging started` (Ladestand, Grund der Entscheidung oder `external`) und `grid charging finished` (`cause`, `seconds`, `batteryWh`, `gridWh`, `pvWh`; beide `info`, `control/grid-charge-log.ts`), `datapoint invalid` (`warn`, je Verbindung, Capability und Schlüssel) und `datapoint valid again` (`info`), `datapoint stale`, Gerätestatus.

## Speicher

- `voltgate.db`: Einstellungen (auch die Netzgrenzen `house.grid`), Benutzer, Tokens, Addons (KV, Secrets verschlüsselt mit `secret.key`), Verbindungen (`devices`), Geräte (`assets`) mit ihren Benachrichtigungen (`asset_notifications`), Etagen, Räume, Stromkreise, Sitzungen. Die Tabelle `site` mit dem Baum bis 0.6 bleibt nach der Migration 007 unverändert liegen.
- `history.db`: Messreihen mit 1 min, 15 min und Tag. Nach jedem Zyklus kommt ein Sample in einen 24-h-Ringpuffer im RAM. Der Writer schreibt alle `historyFlushInterval` in einer Transaktion, um die SD-Karte zu schonen. Summen (`grid.power`, `pv.power`, `battery.power`, `battery.soc`) entstehen nur, wenn alle Teile die Qualität `good` haben (`history/sample.ts`, Regel in `live-totals.ts` im SDK, siehe [capabilities.md](capabilities.md#qualität)). `home.power` entsteht nur, wenn Netz, PV und Batterie so gültig sind; ein Wechselrichter, der unter 50 W offline geht, zählt als 0 W, damit die Nächte im Verbrauchsprofil bleiben. Reihen von einzelnen Verbrauchern hängen nicht davon ab.
- Beide Datenbanken laufen im WAL-Modus. Migrationen sind nummeriert; eine Migration kann nach ihrem SQL in derselben Transaktion `up(db)` ausführen und Hinweise fürs Log liefern (007 wandelt so den alten Baum um). `up` nutzt nur eigenes SQL und feste Werte, nie Repositories oder Schemas des laufenden Codes (ESLint, → ADR-019); der Import eines Backups der Version 1 schreibt dagegen über die Repositories ins aktuelle Schema (`backup/site-v1.ts`). Eine Datenbank mit einem neueren Schema als dem höchsten bekannten bricht den Start ab („Datenbank stammt von einer neueren Version“).

## Repositories

```
voltgate/            Core, SDK, CLI, UI, Shell, Updater, Paket
│ └─ addons/         view-*, strategy-* (im .deb), simulator, hello-worker (nur Entwicklung und Tests)
voltgate-addons/     Geräte- und Dienst-Addons (shelly, tapo, goe, lg-ess, tibber, forecast-solar,
│                    notify, evcc-import) mit eigenen Versionen, Tags <id>-v<version> und RELEASES.md
│ └─ vendor/         Tarballs von @voltgate/sdk, @voltgate/cli, @voltgate/ui (npm run sdk:pack, bis npm)
voltgate-catalog/    addons/<id>.yaml ◄── voltgate-addon release (aus beiden Repos), signierter Index
```

- Das Core-Repo hängt nie am Addons-Repo. `voltgate-addons` baut und testet gegen die gepackten Pakete; eine API-Änderung für ein Geräte-Addon heißt: im Core-Repo ändern und packen, dann im Addons-Repo mit `npm run sdk:pack` übernehmen.
- Releases der App (Tag `<version>` ohne `v`, derselbe Tag wie der Release-Commit; Asset `release.json` für das Self-Update über `/releases/latest/download`) und Releases der Addons (`<id>-v<version>`, immer mit `--latest=false`) liegen in verschiedenen Repos bzw. stören sich nicht.
- `npm run release -- core` baut die Pakete unsigniert und lädt die `.deb` als Entwurf hoch; `release.json` signiert es erst nach der Rückfrage. Freigeschaltet wird der Entwurf, wenn der Tag gepusht ist und die SHA-256 auf GitHub den lokalen Dateien entsprechen, `releases/latest` zeigt also nie auf ein halbes Release (→ ADR-026).
- `voltgate-addon validate` prüft, dass die `PLATFORM_API_VERSION` des SDK in `engines.voltgate` liegt; so fällt ein Addon auf, das gegen eine nicht passende Plattform gebaut wird.

## Paket

`npm run package` (`scripts/package.mjs`) baut für `arm64` und `amd64`:

```
/opt/voltgate/node/bin/node        Node 26 (gepinnt in packaging/node-version.json, OpenPGP-geprüft)
/opt/voltgate/app/                 main.mjs, public/ (Shell), vendor/, addons/ (Views und Strategien)
/opt/voltgate/updater/updater.mjs  Root-Updater
/usr/bin/voltgate                  CLI (voltgate reset-password [anmeldename], läuft als voltgate)
/usr/lib/systemd/system/       voltgate.service, voltgate-update.path, voltgate-update.service
/etc/voltgate/config.json          Konfiguration (conffile, bleibt bei Updates)
/var/lib/voltgate/                 Daten (voltgate:voltgate 0750), update/ mit health.json und DB-Snapshots
/var/lib/voltgate-update/          Status des Updaters (root), request/ (root:voltgate 1730), installed.deb
```

Das Paket ist herstellerneutral: `app/addons` enthält die zwei Views (aktiv) und die drei Strategien (inaktiv), festgelegt in `BUNDLED` in `packages/core/build.mjs`. `view-overview` und `view-history` sind Pflicht (`REQUIRED_ADDONS` in `@voltgate/sdk/internal`): Der Core aktiviert sie beim Start, falls sie deaktiviert sind, und lehnt Deaktivieren und Entfernen mit 409 `addon-required` ab. Die Shell zeigt sie unter den festen Routen `#/overview` und `#/history`. Die mitgelieferten Addons tragen die Version des Cores (`build.mjs` setzt sie ins Manifest); `installBundled` (`addons/bundled.ts`) installiert ein Addon mit Quelle `bundled` bei jeder abweichenden Version neu, eines aus Katalog, Upload oder Ordner nur bei einer neueren (→ ADR-010). Geräte-Addons kommen aus dem Marketplace. Eine Installation, die Geräte-Addons noch aus einem älteren Paket hat (Quelle `bundled`), behält sie bei Updates mit ihrem Zustand und bekommt neue Versionen aus dem Katalog. Der Simulator wird nur für Entwicklung und Tests nach `packages/core/dist/dev-addons` gebaut (Core-Argument `--bundled-addons-dir`) und nicht ins Paket kopiert.

`voltgate.service` läuft als `voltgate:voltgate` in einer Sandbox (`ProtectSystem=strict`, `NoNewPrivileges` usw., geprüft von `packaging/test`) und ist zusätzlich Mitglied der Gruppe `systemd-journal`, nur um das Journal für den Download zu lesen (→ ADR-024, ADR-038). Schreibrechte bekommt er dadurch keine.

Dazu kommen `release.json` mit `{version, api, publishedAt, notes, assets: [{name, arch, sha256, size}]}` und `release.json.minisig`.

## Dienste außerhalb des Hauses

Der Core und die Shell fragen nur diese Dienste außerhalb des LAN; jeder lässt sich in `/etc/voltgate/config.json` umstellen (→ ADR-034). Die Addons nennen ihre eigenen Hosts in `permissions.network`.

| Dienst | Feld in `config.json` | Standard | Wer fragt | Was das Netz verlässt |
| --- | --- | --- | --- | --- |
| Offizieller Katalog | `catalogUrl`, `catalogKey` | `CATALOG_URL`, `OFFICIAL_CATALOG_KEY` | Core, beim Start und stündlich | nur der Abruf von `index.json`, `.minisig` und Addon-ZIPs |
| Releases | `releaseUrl`, `releaseKey` | `RELEASE_URL`, `OFFICIAL_RELEASE_KEY` | Core (Prüfung), Root-Updater (Download) | nur der Abruf von `release.json`, `.minisig` und Paketen |
| Adresssuche | `geocodeUrl` (leer = aus) | `https://nominatim.openstreetmap.org` | Core, nur nach „Suchen“ unter Haus › Standort | der Suchtext, die Sprache und `User-Agent: voltgate/<version>`; Cache 24 h, höchstens 1 Anfrage je Sekunde |
| Kartenkacheln | `tileUrl` (leer = keine Karte, braucht `{z}`, `{x}`, `{y}`) | `https://tile.openstreetmap.org/{z}/{x}/{y}.png` | Browser auf Haus › Standort | Kachelnummern um den Standort und die Herkunft der Shell als Referer (`referrerpolicy="origin"`) |

- Gespeichert werden Breite, Länge und Zeitzone; die Adresse nur als Notiz für Admins (`GET /api/v1/settings/system`, Scope `admin`). Addons erhalten Breite und Länge nur mit `permissions.location: "read"` (→ ADR-008).
- Die Zeitzone schlägt die Shell aus dem Ländercode des Treffers und `zone.tab` vor (`packages/shell/src/pages/house/zones.ts`, `node scripts/gen-zones.mjs /usr/share/zoneinfo`), ohne weiteren Dienst.
- `GET /api/v1/house/location-services` sagt der Shell, ob Suche und Karte eingerichtet sind. Ohne Internet bleiben „Koordinaten von Hand“; die Karte meldet „Karte nicht erreichbar“.
- Ein Core ≤ 0.8.0 kennt `geocodeUrl` und `tileUrl` nicht und startet mit ihnen nicht.

## Update und Rollback

```
Shell ── POST /api/v1/platform/update {version} ──► Core (voltgate)
  Core: release.json + .minisig prüfen (OFFICIAL_RELEASE_KEY bzw. releaseKey), request.json ablegen
                                       │ /var/lib/voltgate-update/request/request.json
                                       ▼
voltgate-update.path ──► voltgate-update.service (root): updater.mjs
  1. Anforderung lesen (Verzeichnis root, Sticky-Bit, ohne Symlinks) und löschen
  2. release.json + .minisig erneut prüfen, Version = Anforderung, neuer als installiert
  3. .deb für `dpkg --print-architecture` laden, Größe und sha256 aus release.json prüfen
  4. dpkg-deb -f (Name, Version), apt-get install -s (ändert nichts außer voltgate)
  5. Rollback vorbereiten: installed.deb (Cache) oder Release der installierten Version laden;
     VACUUM INTO von voltgate.db und history.db nach /var/lib/voltgate/update/<db>.pre-<version> (als voltgate)
  6. apt-get install (--force-confold) → postinstall startet voltgate neu
  7. bis 120 s auf health.json mit neuer Version, ok und Start nach der Installation warten
     ├─ gesund: neues .deb → installed.deb, ältere Snapshots löschen, Status done
     └─ sonst:  voltgate stoppen, Snapshots zurückspielen (als voltgate, -wal/-shm löschen),
                altes .deb mit --allow-downgrades installieren, Status rolled-back mit Grund
```

- Scheitert die Prüfung des neuesten Release, steht der Grund in `checkError` von `GET /api/v1/platform` als `{code, message, details}`, wie bei den Katalogen.
- Den Fortschritt zeigt die Shell aus `status.json` an (`downloading`, `installing`, `verifying`, `done`, `failed`, `rolled-back`).
- `status.json` enthält `id`, `state`, `version` und `at`, bei `failed` und `rolled-back` dazu `code`, `message` (englische Ursache) und `details`, z. B. `update-unhealthy` mit `installed`. Die Codes des Updaters stehen in `packages/updater/src/errors.ts`; Fehler ohne eigenen Code gelten als `update-failed`. Die API liefert den Grund als `update.error` (`{code, message, details}` oder `null`). Alte und neue Versionen lesen die Datei der jeweils anderen: Fehlt `code` (Updater bis 0.26), meldet der Core `update-failed` mit der alten `message`; ein Core bis 0.26 zeigt nur `message`.
- Snapshot, Restore und Aufräumen laufen als Unterprozess mit uid/gid des Eigentümers von `/var/lib/voltgate`. So gehören alle Dateien `voltgate`, und root folgt keinem Symlink in einem Verzeichnis, das der Dienst-User kontrolliert. Der Updater nutzt dafür eine Kopie von sich selbst in `/var/lib/voltgate-update`. Damit funktioniert der Rollback auch dann, wenn apt das Paket schon durch eine kaputte Version ersetzt hat.
- Release-Signaturen haben das minisign-Format `ED` (Ed25519 über BLAKE2b-512). Der Verifier steht in `packages/sdk/src/internal/minisign.ts`, die Kryptografie mit `node:crypto` in `internal/node/`. Das Legacy-Format `Ed` und fremde Key-IDs werden abgelehnt.
- Release-Quelle ist `releaseUrl` aus `config.json`, sonst `RELEASE_URL`. Die Assets einer Version liegen unter `…/<version>` bzw. `…/releases/download/<version>` (`releaseBaseFor` in `@voltgate/sdk/internal`). Lokal liefert `scripts/serve-release.mjs` die Releases aus `dist/releases/<version>` aus.
