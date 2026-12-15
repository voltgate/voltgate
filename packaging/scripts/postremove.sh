#!/bin/sh
# remove behält Daten und Konfiguration; purge löscht Datenbanken, Addons, Snapshots und den Updater-Status
set -e

if [ "$1" = "purge" ]; then
  rm -rf /var/lib/voltgate
  rm -rf /var/lib/voltgate-update
fi

if [ -d /run/systemd/system ]; then
  systemctl daemon-reload || true
fi
