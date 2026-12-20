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
- Zurücksetzen, Löschen und Passwortwechsel beenden die Sitzungen des Benutzers; `SessionStore.onEnded` meldet sie, und `server/ws.ts` schließt deren WebSockets mit Code 4401. Die Shell lädt danach ihren Zustand neu.
- Die Sperre nach Fehlversuchen zählt je Client (ab 5) und je Anmeldename (ab 20, auch für unbekannte Namen).
- Sitzungen merken sich beim Login Gerät und Browser aus dem User-Agent (`parseUserAgent`, der rohe Wert wird nicht gespeichert) und die letzte Aktivität (`last_seen`, höchstens alle 5 min geschrieben). Unter **Mein Konto** sieht jeder Benutzer seine Sitzungen (`/api/v1/auth/sessions`, nach außen nur eine Kurzkennung aus dem sha256) und meldet einzelne oder alle anderen ab; der Passwortwechsel übernimmt Gerät und Browser in die neue Sitzung.
- Das Backup der Konfiguration (Version 3, `backup/users-export.ts`) enthält Benutzer mit scrypt-Hash, Freigaben und Favoriten (Anmeldename → Gerät) und Tokens mit sha256, keine Sitzungen und kein `last_login`. Der Import ersetzt Benutzer und Tokens in derselben Transaktion wie das Haus und beendet alle Sitzungen; ohne Admin lehnt schon die Vorschau ab (422 `backup-no-admin`). Backups der Version 1 und 2 lassen Benutzer und Tokens unverändert und behalten Freigaben und Favoriten für Geräte, die es nach dem Import noch gibt.

## Worker und Addons

- Jedes aktive Addon läuft in einem eigenen Worker-Thread (`resourceLimits`) oder als Prozess (`runtime: "process"`). Es spricht mit dem Core per RPC über einen MessagePort bzw. über stdio.
- Ein Watchdog erkennt hängende oder abgestürzte Addons und startet sie mit wachsender Wartezeit neu. Der Rest des Cores läuft weiter. Geräte eines hängenden Addons werden `unreachable` und bekommen keine Befehle.
- Ereignisse: Der Core sendet seine Ereignisse (`session.started`/`session.ended`, `device.unreachable`, `control.paused`, `update.available`, `addon.failed`) über den `EventBus` (`core/src/events/`). Addons abonnieren sie mit `events.subscribe` (Name, `präfix.*` oder `*`) und bekommen sie als RPC-Ereignis `event`. Eigene Ereignisse sendet ein Addon mit `events.emit` unter `<addon-id>.<name>`. Weitere Core-Methoden für Addons sind `core.location`, `history.query` (nur 15 min/Tag, höchstens 31 Tage) und `i18n.translate`.
- Views der Addons lädt die Shell über eine Import Map (`/vendor/<core-version>/`). So teilen sich alle Views lit, `@voltgate/ui` und `@voltgate/sdk/view`.

## Marketplace

- Kataloge sind signierte Indizes (`index.json` + `index.json.minisig`, minisign Ed25519). Der offizielle Katalog (`voltgate`) kommt aus `catalogUrl`/`catalogKey` in `config.json` bzw. `CATALOG_URL`/`OFFICIAL_CATALOG_KEY`; fremde Kataloge (`third-party`) fügt der Admin mit URL und Public Key hinzu (Tabelle `catalogs`). Der Core lädt die Indizes beim Start und stündlich (Cache 10 min) und verwirft einen Index mit falscher Signatur oder ungültigem Inhalt; der Fehler steht am Katalog.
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

`control/cycle.ts` läuft alle `cycleInterval` Sekunden (Standard 10):

1. `readInputs` liest die Datenpunkte mit Qualität und Alterung.
2. `buildImage` baut das Prozessabbild aus dem abgeleiteten Anlagenbaum (siehe „Anlagenmodell“), Netz, PV, Batterie und Verbrauchern.
3. `collectDirectives` (`control/strategies.ts`) ruft `strategy.evaluate` aller aktiven Strategien parallel mit einem schreibgeschützten Abbild auf (Timeout 2 s). Gültige Vorgaben werden pro Ziel und Gruppe (Verbraucher bzw. Speicher) nach der Reihenfolge `control.strategyOrder` arbitriert. Fällt eine Strategie aus, fehlen nur ihre Vorgaben.
4. `allocate` verteilt den Überschuss nach Priorität, unter den Grenzen der Stromkreise und Phasen. Vorgaben (`force-on`, `force-off`, `min-power`) gelten nur im Modus Smart. Die Modi An und Aus gehen immer vor.
5. `applySafety` prüft Netzausfall, Startphase und nicht erreichbare Geräte. Danach entscheidet `battery.ts` den Modus der Speicher, die Ziel einer Strategie sind (Vorgabe oder `normal`).
6. `write` schaltet, außer bei dry-run und Handschaltung, und Verbraucher nur mit „Schalten erlauben“ (Speicher immer). Befehle gelten erst als ausgeführt, wenn das Gerät den neuen Zustand meldet.

Jede Entscheidung landet mit Begründung im Entscheidungs-Log (24 h im RAM).

## Speicher

- `voltgate.db`: Einstellungen (auch die Netzgrenzen `house.grid`), Benutzer, Tokens, Addons (KV, Secrets verschlüsselt mit `secret.key`), Verbindungen (`devices`), Geräte (`assets`), Etagen, Räume, Stromkreise, Sitzungen. Die Tabelle `site` mit dem Baum bis 0.6 bleibt nach der Migration 007 unverändert liegen.
- `history.db`: Messreihen mit 1 min, 15 min und Tag. Nach jedem Zyklus kommt ein Sample in einen 24-h-Ringpuffer im RAM. Der Writer schreibt alle `historyFlushInterval` in einer Transaktion, um die SD-Karte zu schonen.
- Beide Datenbanken laufen im WAL-Modus. Migrationen sind nummeriert; eine Migration kann nach ihrem SQL in derselben Transaktion `up(db)` ausführen und Hinweise fürs Log liefern (007 wandelt so den alten Baum um). Eine Datenbank mit einem neueren Schema als dem höchsten bekannten bricht den Start ab („Datenbank stammt von einer neueren Version“).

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
- `voltgate-addon validate` prüft, dass die `PLATFORM_API_VERSION` des SDK in `engines.voltgate` liegt; so fällt ein Addon auf, das gegen eine nicht passende Plattform gebaut wird.

## Paket

`npm run package` (`scripts/release.mjs`) baut für `arm64` und `amd64`:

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

- Den Fortschritt zeigt die Shell aus `status.json` an (`downloading`, `installing`, `verifying`, `done`, `failed`, `rolled-back`).
- Snapshot, Restore und Aufräumen laufen als Unterprozess mit uid/gid des Eigentümers von `/var/lib/voltgate`. So gehören alle Dateien `voltgate`, und root folgt keinem Symlink in einem Verzeichnis, das der Dienst-User kontrolliert. Der Updater nutzt dafür eine Kopie von sich selbst in `/var/lib/voltgate-update`. Damit funktioniert der Rollback auch dann, wenn apt das Paket schon durch eine kaputte Version ersetzt hat.
- Release-Signaturen haben das minisign-Format `ED` (Ed25519 über BLAKE2b-512). Der Verifier steht in `packages/sdk/src/internal/minisign.ts`, die Kryptografie mit `node:crypto` in `internal/node/`. Das Legacy-Format `Ed` und fremde Key-IDs werden abgelehnt.
- Release-Quelle ist `releaseUrl` aus `config.json`, sonst `RELEASE_URL`. Die Assets einer Version liegen unter `…/<version>` bzw. `…/releases/download/<version>` (`releaseBaseFor` in `@voltgate/sdk/internal`). Lokal liefert `scripts/serve-release.mjs` die Releases aus `dist/releases/<version>` aus.
