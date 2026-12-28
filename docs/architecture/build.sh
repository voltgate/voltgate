#!/usr/bin/env bash
# Erzeugt voltgate-architektur.pdf im Stil von Storybook A „Klar“ (A4 quer, Vektorgrafik).
#   ./build.sh                 PDF neu erzeugen
#   KEEP_HTML=1 ./build.sh     HTML zusätzlich als architektur.html ablegen (nicht im Git; Seite 5: …#p5)
# Inhalte: src/architektur.py (eine Funktion je Seite), Zeichenfläche: src/diagram.py,
# Rahmen und Icons: ../storybooks/src/common.py. Sichtprüfung: ../storybooks/tools/pdf-preview.swift
set -euo pipefail
# Kein __pycache__ im Quellordner anlegen
export PYTHONDONTWRITEBYTECODE=1

DIR="$(cd "$(dirname "$0")" && pwd)"
CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
PDF="$DIR/voltgate-architektur.pdf"

if [[ ! -x "$CHROME" ]]; then
  echo "Google Chrome nicht gefunden: $CHROME (Pfad per CHROME=… setzen)" >&2
  exit 1
fi

if [[ "${KEEP_HTML:-0}" == "1" ]]; then
  HTML="$DIR/architektur.html"
else
  TMP="$(mktemp -d)"
  trap 'rm -rf "$TMP"' EXIT
  HTML="$TMP/architektur.html"
fi

python3 "$DIR/src/architektur.py" "$HTML"
"$CHROME" --headless=new --disable-gpu --no-pdf-header-footer --virtual-time-budget=5000 \
  --print-to-pdf="$PDF" "file://$HTML" 2>/dev/null
echo "✓ $(basename "$PDF")"
