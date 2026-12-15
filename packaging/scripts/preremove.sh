#!/bin/sh
# Beim Entfernen (nicht beim Update) den Dienst und die Path-Unit des Updaters stoppen und deaktivieren
set -e

if [ "$1" = "remove" ] && [ -d /run/systemd/system ]; then
  systemctl disable --now voltgate.service || true
  systemctl disable --now voltgate-update.path || true
fi
