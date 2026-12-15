# Architektur von voltgate

voltgate läuft als ein Node-Prozess (eigene Node-26-Runtime unter `/opt/voltgate/node`) und wird von systemd als Dienst `voltgate` gestartet. Addons laufen isoliert in Worker-Threads oder Prozessen. Der Core liest im Takt die Geräte, entscheidet und schaltet. Er speichert in zwei SQLite-Datenbanken und aktualisiert sich über einen Root-Updater selbst.

```
Browser / Home Assistant / Skripte
        │ HTTP :80  /api/v1 (REST, OpenAPI 3.2)  ·  /api/v1/ws (AsyncAPI 3)  ·  Shell (Lit)
        ▼
┌──────────────────────────────── voltgate (Node 26, systemd Type=notify) ───────────────────────────────┐
│ Fastify ─ Auth (Admin, Tokens) ─ i18n ─ Import Map ─ statische Addon-Assets                       │
│                                                                                                   │
│ Addon-Host ──MessagePort-RPC──► Worker: lg-ess │ tibber │ goe │ shelly │ tapo │ strategy-* │ …    │
│   Watchdog, Backoff, resourceLimits             (optional runtime "process" → Sidecar über stdio) │
│                                                                                                   │
│ Geräte-Registry (Capabilities, Datenpunkte + Qualität, Befehle + Bestätigung)  ◄── Discovery (mDNS)│
│ Anlagenbaum (grid → producer/storage/consumer/measurement/circuit)                                │
│ Regelzyklus 10 s: Einlesen → Prozessabbild → Strategien → Verteilen → Sicherheit → Schreiben      │
│                   └─ Entscheidungs-Log (24 h RAM) · dry-run                                       │
│ Historie: RAM-Puffer → history.db (1 min / 15 min / Tag) · Sitzungen → voltgate.db                    │
│ Marketplace: Kataloge (signierter Index) → Installation (sha256, engines, Abhängigkeiten)         │
│ Plattform: Update-Anfrage → voltgate-update.path → Root-Updater (Signatur, Rollback)                  │
└───────────────────────────────────────────────────────────────────────────────────────────────────┘
        │ LAN/Cloud
        ▼
LG ESS (HTTPS) · Tibber Pulse Bridge (HTTP, SML) · Tibber GraphQL · go-e (HTTP v2) · Shelly · Tapo (KLAP/TPAP)
```

## Prozess

- `main.mjs` (`packages/core`) liest `/etc/voltgate/config.json` und öffnet `voltgate.db` und `history.db` unter `/var/lib/voltgate`. Danach installiert es die mitgelieferten Addons (`app/addons`), startet die aktiven Addons, die Regelung und die Historie und hört auf `port` (Standard 80, bei belegtem Port 80 setzt die Erstinstallation 8080).
- Nach dem ersten Regelzyklus sendet der Core `READY=1` an systemd (`Type=notify`) und schreibt `/var/lib/voltgate/update/health.json` mit `{version, startedAt, ok}`. Ab dann folgt alle 20 s `WATCHDOG=1`. Node kann keine Unix-Datagram-Sockets, darum geht beides über `systemd-notify` und `NotifyAccess=all`.
- Bleibt `WATCHDOG=1` aus (`WatchdogSec=60`), etwa weil die Event-Loop hängt, beendet systemd den Prozess nach `TimeoutAbortSec=10s` und startet ihn neu (`Restart=on-failure`).
- Zeit und Timer laufen nur über die Uhr des Cores (`clock.ts`, mit Zeitraffer für Simulator und Tests). Watchdog und Herunterfahren nutzen eine eigene Echtzeit-Uhr.

## Worker und Addons

- Jedes aktive Addon läuft in einem eigenen Worker-Thread (`resourceLimits`) oder als Prozess (`runtime: "process"`). Es spricht mit dem Core per RPC über einen MessagePort bzw. über stdio.
- Ein Watchdog erkennt hängende oder abgestürzte Addons und startet sie mit wachsender Wartezeit neu. Der Rest des Cores läuft weiter. Geräte eines hängenden Addons werden `unreachable` und bekommen keine Befehle.
- Ereignisse: Der Core sendet seine Ereignisse (`session.started`/`session.ended`, `device.unreachable`, `control.paused`, `update.available`, `addon.failed`) über den `EventBus` (`core/src/events/`). Addons abonnieren sie mit `events.subscribe` (Name, `präfix.*` oder `*`) und bekommen sie als RPC-Ereignis `event`. Eigene Ereignisse sendet ein Addon mit `events.emit` unter `<addon-id>.<name>`. Weitere Core-Methoden für Addons sind `core.location`, `history.query` (nur 15 min/Tag, höchstens 31 Tage) und `i18n.translate`.
- Views der Addons lädt die Shell über eine Import Map (`/vendor/<core-version>/`). So teilen sich alle Views lit, `@voltgate/ui` und `@voltgate/sdk/view`.

## Marketplace

- Kataloge sind signierte Indizes (`index.json` + `index.json.minisig`, minisign Ed25519). Der offizielle Katalog (`voltgate`) kommt aus `catalogUrl`/`catalogKey` in `config.json` bzw. `CATALOG_URL`/`OFFICIAL_CATALOG_KEY`; fremde Kataloge (`third-party`) fügt der Admin mit URL und Public Key hinzu (Tabelle `catalogs`). Der Core lädt die Indizes beim Start und stündlich (Cache 10 min) und verwirft einen Index mit falscher Signatur oder ungültigem Inhalt; der Fehler steht am Katalog.
- Installation nach Plan (`core/src/catalog/`): Abhängigkeiten werden per Tiefensuche aufgelöst (Kanal `beta` nur für das gewählte Addon), dann werden alle Pakete geladen und geprüft (sha256, id/Version, `engines.voltgate`) und erst danach installiert und aktiviert. Scheitert ein Schritt, werden frisch installierte Addons wieder entfernt. Downgrades und Updates, die installierte Addons brechen würden, lehnt der Core ab.
- Der Katalog selbst liegt im Repo `voltgate-catalog` (YAML je Addon, `check.mjs`, `build-index.mjs`, GitHub Pages); `scripts/release-addons.mjs` erzeugt dort die Einträge der offiziellen Addons.

## Regelzyklus

`control/cycle.ts` läuft alle `cycleInterval` Sekunden (Standard 10):

1. `readInputs` liest die Datenpunkte mit Qualität und Alterung.
2. `buildImage` baut das Prozessabbild aus Anlagenbaum, Netz, PV, Batterie und Verbrauchern.
3. `collectDirectives` (`control/strategies.ts`) ruft `strategy.evaluate` aller aktiven Strategien parallel mit einem schreibgeschützten Abbild auf (Timeout 2 s). Gültige Vorgaben werden pro Ziel und Gruppe (Verbraucher bzw. Speicher) nach der Reihenfolge `control.strategyOrder` arbitriert. Fällt eine Strategie aus, fehlen nur ihre Vorgaben.
4. `allocate` verteilt den Überschuss nach Priorität, unter den Grenzen der Stromkreise und Phasen. Vorgaben (`force-on`, `force-off`, `min-power`) gelten nur im Modus Smart. Die Modi An und Aus gehen immer vor.
5. `applySafety` prüft Netzausfall, Startphase und nicht erreichbare Geräte. Danach entscheidet `battery.ts` den Modus der Speicher, die Ziel einer Strategie sind (Vorgabe oder `normal`).
6. `write` schaltet, außer bei dry-run und Handschaltung. Befehle gelten erst als ausgeführt, wenn das Gerät den neuen Zustand meldet.

Jede Entscheidung landet mit Begründung im Entscheidungs-Log (24 h im RAM).

## Speicher

- `voltgate.db`: Einstellungen, Admin, Tokens, Addons (KV, Secrets verschlüsselt mit `secret.key`), Geräte, Anlagenbaum, Sitzungen.
- `history.db`: Messreihen mit 1 min, 15 min und Tag. Nach jedem Zyklus kommt ein Sample in einen 24-h-Ringpuffer im RAM. Der Writer schreibt alle `historyFlushInterval` in einer Transaktion, um die SD-Karte zu schonen.
- Beide Datenbanken laufen im WAL-Modus. Migrationen sind nummeriert. Eine Datenbank mit einem neueren Schema als dem höchsten bekannten bricht den Start ab („Datenbank stammt von einer neueren Version“).

## Paket

`npm run package` (`scripts/release.mjs`) baut für `arm64` und `amd64`:

```
/opt/voltgate/node/bin/node        Node 26 (gepinnt in packaging/node-version.json, OpenPGP-geprüft)
/opt/voltgate/app/                 main.mjs, public/ (Shell), vendor/, addons/ (mitgeliefert)
/opt/voltgate/updater/updater.mjs  Root-Updater
/usr/bin/voltgate                  CLI (voltgate reset-password, läuft als voltgate)
/usr/lib/systemd/system/       voltgate.service, voltgate-update.path, voltgate-update.service
/etc/voltgate/config.json          Konfiguration (conffile, bleibt bei Updates)
/var/lib/voltgate/                 Daten (voltgate:voltgate 0750), update/ mit health.json und DB-Snapshots
/var/lib/voltgate-update/          Status des Updaters (root), request/ (root:voltgate 1730), installed.deb
```

Dazu kommen `release.json` mit `{version, api, publishedAt, notes, assets: [{name, arch, sha256, size}]}` und `release.json.minisig`.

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
- Release-Quelle ist `releaseUrl` aus `config.json`, sonst `RELEASE_URL`. Die Assets einer Version liegen unter `…/v<version>` bzw. `…/releases/download/v<version>`. Lokal liefert `scripts/serve-release.mjs` die Releases aus `dist/releases` aus.
