#!/bin/sh
# Daten- und Anforderungsverzeichnis anlegen, bei der Erstinstallation den Port prüfen, den Dienst (neu)
# starten und die Path-Unit des Updaters aktivieren, sofern systemd läuft
set -e

CONFIG=/etc/voltgate/config.json
NODE=/opt/voltgate/node/bin/node

install -d -o voltgate -g voltgate -m 0750 /var/lib/voltgate
# Status und Anforderung des Root-Updaters. Das oberste Verzeichnis bleibt root:root, sonst ändert systemd
# (StateDirectory=) beim Start des Updaters die Eigentümer rekursiv. In request/ darf der Dienst nur
# Dateien anlegen (Gruppe -wx, Sticky-Bit), das Verzeichnis aber nicht ersetzen.
install -d -o root -g root -m 0755 /var/lib/voltgate-update
install -d -o root -g voltgate -m 1730 /var/lib/voltgate-update/request

# Erstinstallation ($2 leer): Ist Port 80 belegt (z. B. durch evcc-addons), läuft voltgate auf 8080
if [ -z "$2" ] && command -v ss >/dev/null && [ -n "$(ss -ltnH 'sport = :80')" ]; then
  "$NODE" -e '
    const fs = require("fs");
    const config = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    config.port = 8080;
    fs.writeFileSync(process.argv[1], JSON.stringify(config, null, 2) + "\n");
  ' "$CONFIG"
  echo "Port 80 ist belegt: voltgate läuft auf Port 8080 (port in $CONFIG)"
fi

if [ -d /run/systemd/system ]; then
  systemctl daemon-reload
  systemctl enable voltgate.service
  if ! systemctl restart voltgate.service; then
    echo "voltgate konnte nicht gestartet werden, siehe: journalctl -u voltgate" >&2
  fi
  # restart, damit eine laufende Path-Unit den Pfad dieser Version überwacht; ein Neustart der Path-Unit
  # beendet einen gerade laufenden Updater nicht
  if ! systemctl enable voltgate-update.path || ! systemctl restart voltgate-update.path; then
    echo "Updates aus der Oberfläche nicht aktiviert, siehe: journalctl -u voltgate-update.path" >&2
  fi
fi
