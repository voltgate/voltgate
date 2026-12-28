# voltgate

Energiemanagement für den Raspberry Pi: PV-Anlage, Hausbatterie, Wallbox und schaltbare Steckdosen.
voltgate verteilt den PV-Überschuss über eine gemeinsame Prioritätsliste und lässt sich über Addons
erweitern (Geräte, Funktionen, Ansichten, Sprachen).

> Status: in Entwicklung (Plattform-API `1.0.0-beta`). Noch nicht für den Einsatz gedacht.

## Entwickeln

Voraussetzung: Node.js 26.

```sh
npm install
npm run dev        # Core auf Port 7090, Shell unter http://localhost:5173
npm test           # Unit-Tests
npm run lint       # ESLint, Prettier, TypeScript, API-Snapshots
npm run e2e        # Playwright gegen den gebauten Core
```

## Installieren (Debian-Paket)

`npm run package` baut `dist/releases/<version>/voltgate_<version>_{arm64,amd64}.deb` mit eigener
Node-Laufzeit (braucht Docker). Auf dem Raspberry Pi (Raspberry Pi OS Trixie):

```sh
sudo apt install ./voltgate_<version>_arm64.deb
systemctl status voltgate            # Dienst; ist Port 80 belegt, läuft voltgate auf 8080
sudo voltgate reset-password [name]  # Startpasswort für einen Benutzer (ohne Name: ältester Admin)
```

Nach dem ersten Anmelden unter **Haus → Standort** Zeitzone, Breite und Länge eintragen: Die Zeitzone
bestimmt die Tagesgrenzen von Historie, Tarifen und Plänen, Breite und Länge nutzen PV-Prognose und
Sonnenzeiten.

Für die Adresssuche fragt voltgate Nominatim (OpenStreetMap), die Karte lädt der Browser von
`tile.openstreetmap.org`; gespeichert werden nur Breite, Länge und Zeitzone. Beides lässt sich in
`/etc/voltgate/config.json` umstellen oder abschalten (`"geocodeUrl": ""`, `"tileUrl": ""`); welche
Dienste außerhalb des Hauses voltgate nutzt, steht in [docs/architecture.md](docs/architecture.md).

voltgate antwortet nur unter Namen, die im Heimnetz üblich sind: IP-Adressen, `localhost`, der Hostname
des Systems, Namen ohne Punkt (`http://voltgate`) und die Endungen `.local`, `.lan`, `.home.arpa`,
`.internal`, `.localdomain` und `.fritz.box`. Eine eigene Domain, auch hinter einem Reverse Proxy, trägst
du unter **Einstellungen → Eigene Domain** ein; öffne voltgate dafür über die IP-Adresse. Sie gilt sofort.
Geht das nicht, steht der Name (ohne `https://` und Port) alternativ in `/etc/voltgate/config.json`, danach
voltgate neu starten (`sudo systemctl restart voltgate`):

```json
{ "port": 80, "allowedHosts": ["voltgate.example.org"] }
```

Andere Namen lehnt voltgate mit 421 ab, zum Schutz vor DNS-Rebinding. Vor einem Downgrade auf eine
Version vor 0.26 das Feld in `config.json` wieder entfernen, sonst startet voltgate nicht; die Einträge aus den
Einstellungen stören nicht.

Updates installiert voltgate aus der Oberfläche (Einstellungen → Update), geprüft per
Signatur und mit automatischem Rollback. Ablauf und Aufbau: [docs/architecture.md](docs/architecture.md).

## Lizenz

Apache-2.0, siehe [LICENSE](LICENSE). Die Vorlagen von `create-addon` stehen zusätzlich unter MIT-0.
Fremdkomponenten: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Beiträge (Lizenz, DCO, Übernahme
von Addon-Code in den Core): [CONTRIBUTING.md](CONTRIBUTING.md).
