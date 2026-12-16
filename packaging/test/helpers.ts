// Gemeinsames der Paket-Tests: Docker-Aufrufe, Container mit systemd als PID 1 und Shell-Funktionen.
// Die Tests laufen gegen dist/releases/v<version>/voltgate_<version>_<arch>.deb (npm run package) und
// erzeugen daraus Folgeversionen (repackt, signiert mit dem Test-Schlüssel).
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export const ROOT = resolve(import.meta.dirname, "../..");
export const VERSION = (
  JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8")) as { version: string }
).version;
export const IMAGE = "voltgate-systemd-test";
/** Architektur des Docker-Hosts (Tests laufen nativ) */
export const ARCH = process.arch === "arm64" ? "arm64" : "amd64";
export const RELEASE_DIR = resolve(ROOT, `dist/releases/v${VERSION}`);
export const debFile = (arch = ARCH) => resolve(RELEASE_DIR, `voltgate_${VERSION}_${arch}.deb`);

export function docker(args: string[], timeout = 900_000): string {
  try {
    return execFileSync("docker", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 64 * 1024 * 1024,
      timeout,
    });
  } catch (err) {
    const { stdout, stderr } = err as { stdout?: string; stderr?: string };
    throw new Error(`docker ${args[0]} fehlgeschlagen:\n${stdout ?? ""}\n${stderr ?? ""}`, {
      cause: err,
    });
  }
}

/** Startet das Image mit systemd als PID 1; das Repo liegt schreibgeschützt unter /repo */
export function startContainer(): string {
  docker(["build", "-q", "-t", IMAGE, resolve(ROOT, "packaging/test/systemd")]);
  const flags = ["--privileged", "--cgroupns=private", "--tmpfs", "/run", "--tmpfs", "/run/lock"];
  return docker(["run", "-d", ...flags, "-v", `${ROOT}:/repo:ro`, IMAGE]).trim();
}

export function removeContainer(container: string): void {
  if (container) docker(["rm", "-f", container]);
}

/** Führt PRELUDE + `script` im Container aus und liefert die Zeilen `<schlüssel>=<wert>` */
export function runScript(container: string, script: string): Record<string, string> {
  const output = docker(["exec", container, "bash", "-c", `${PRELUDE}\n${script}`]);
  const result: Record<string, string> = {};
  for (const line of output.split("\n")) {
    const match = /^([\w.]+)=(.*)$/.exec(line);
    if (match) result[match[1]] = match[2];
  }
  return result;
}

/** Shell-Funktionen für alle Szenarien */
export const PRELUDE = `
set -e
NODE=/opt/voltgate/node/bin/node
CONFIG=/etc/voltgate/config.json
REL=/srv/rel
ARCH=$(dpkg --print-architecture)
DEB=/repo/dist/releases/v${VERSION}/voltgate_${VERSION}_$ARCH.deb

# Direkt nach docker run ist der Bus von systemd noch nicht erreichbar
boot_wait() {
  for i in $(seq 1 100); do
    case "$(systemctl is-system-running --wait 2>/dev/null || true)" in running|degraded) return 0 ;; esac
    sleep 0.2
  done
  return 1
}

# GET /api/v1/system/health auf Port $1 (Standard 80), bis zu 60 s
wait_health() {
  for i in $(seq 1 300); do
    $NODE -e 'fetch("http://127.0.0.1:" + process.argv[1] + "/api/v1/system/health").then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))' "\${1:-80}" && return 0
    sleep 0.2
  done
  return 1
}

# Aktuelles Paket als Version $1 nach $REL/v$1 (mit "broken": main.mjs startet nie), signiertes release.json
release() {
  rm -rf /tmp/re && dpkg-deb -R $DEB /tmp/re
  sed -i "s/^Version: .*/Version: $1/" /tmp/re/DEBIAN/control
  # Version des Cores aus esbuild (var VERSION… = true ? "<version>" : "dev"; der Name kann ein Suffix haben)
  sed -i 's/= true ? "[^"]*" : "dev"/= true ? "'"$1"'" : "dev"/' /tmp/re/opt/voltgate/app/main.mjs
  grep -q '= true ? "'"$1"'" : "dev"' /tmp/re/opt/voltgate/app/main.mjs
  if [ "$2" = broken ]; then cp /repo/packaging/test/broken-main.mjs /tmp/re/opt/voltgate/app/main.mjs; fi
  mkdir -p $REL/v$1
  dpkg-deb -Zgzip -z1 -b /tmp/re $REL/v$1/voltgate_$1_$ARCH.deb > /dev/null
  $NODE /repo/packaging/test/make-release.mjs $REL/v$1 $1 $ARCH
}

# Paket dieser Version als signiertes Release (für den Rollback) und Release-Server auf Port 8090
serve_releases() {
  mkdir -p $REL/v${VERSION}
  cp $DEB $REL/v${VERSION}/
  $NODE /repo/packaging/test/make-release.mjs $REL/v${VERSION} ${VERSION} $ARCH
  systemd-run --unit=release-server --quiet $NODE /repo/scripts/serve-release.mjs --port 8090 --dir $REL
  for i in $(seq 1 50); do
    $NODE -e 'fetch("http://127.0.0.1:8090/latest/release.json").then((r) => process.exit(r.status < 500 ? 0 : 1), () => process.exit(1))' && break
    sleep 0.2
  done
}

# releaseUrl und Test-Schlüssel in config.json, Dienst neu starten
use_test_releases() {
  $NODE -e '
    const fs = require("fs");
    const config = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    config.releaseUrl = "http://127.0.0.1:8090/latest";
    config.releaseKey = fs.readFileSync("/repo/packaging/test/fixtures/test-release.pub", "utf8").split("\\n")[1];
    config.logLevel = "debug";
    fs.writeFileSync(process.argv[1], JSON.stringify(config, null, 2) + "\\n");
  ' $CONFIG
  systemctl restart voltgate.service
  wait_health
}

# Wartet bis status.json für id $1 done, failed oder rolled-back meldet (höchstens 6 min)
wait_status() {
  for i in $(seq 1 360); do
    $NODE -e '
      const s = JSON.parse(require("fs").readFileSync("/var/lib/voltgate-update/status.json", "utf8"));
      process.exit(s.id === process.argv[1] && ["done", "failed", "rolled-back"].includes(s.state) ? 0 : 1);
    ' "$1" 2>/dev/null && break
    sleep 1
  done
  cat /var/lib/voltgate-update/status.json 2>/dev/null || echo none
}

api() {
  $NODE /repo/packaging/test/api.mjs "$@"
}
`;
