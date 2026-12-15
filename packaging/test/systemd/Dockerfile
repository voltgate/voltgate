# Debian Trixie mit systemd als PID 1 für die Paket-Tests (Units, Updater und Watchdog unter echtem systemd).
# iproute2 (ss) für die Port-Prüfung in postinstall.sh, netcat-openbsd belegt im Test Port 80,
# libatomic1 ist eine Abhängigkeit des Pakets (die Tests installieren ohne Netz).
FROM debian:trixie-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends systemd systemd-sysv dbus iproute2 netcat-openbsd libatomic1 \
  && rm -rf /var/lib/apt/lists/*

STOPSIGNAL SIGRTMIN+3
CMD ["/lib/systemd/systemd"]
