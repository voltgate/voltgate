#!/bin/sh
# Legt den System-User voltgate an, falls er noch nicht existiert
set -e

if ! getent passwd voltgate >/dev/null; then
  useradd --system --user-group --no-create-home --home-dir /var/lib/voltgate --shell /usr/sbin/nologin voltgate
fi
