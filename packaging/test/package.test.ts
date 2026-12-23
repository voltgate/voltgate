// Prüft die gebauten .deb: Metadaten, Inhalt und Größe, Maintainer-Skripte (shellcheck), Installation unter
// systemd (Type=notify, Health, Rechte, CLI-Wrapper), Watchdog nach SIGSTOP, Port 8080 bei belegtem
// Port 80 sowie remove und purge
import { execFileSync } from "node:child_process";
import { statSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ROOT,
  VERSION,
  debFile,
  docker,
  removeContainer,
  runScript,
  startContainer,
} from "./helpers.js";

const MAX_BYTES = 50 * 1024 * 1024;

/** Befehl in einem Debian-Container ohne systemd mit dist/releases unter /pkg */
function inDebian(script: string): string {
  const mount = ["-v", `${resolve(ROOT, "dist/releases")}:/pkg:ro`];
  return docker(["run", "--rm", ...mount, "debian:trixie-slim", "sh", "-c", script]);
}

/** Mitgelieferte Addons (BUNDLED.addons in packages/core/build.mjs) */
const BUNDLED_ADDONS = [
  "strategy-battery",
  "strategy-plan",
  "strategy-tariff",
  "view-history",
  "view-overview",
];

describe.each(["arm64", "amd64"])("Paket %s", (arch) => {
  const deb = `/pkg/${VERSION}/voltgate_${VERSION}_${arch}.deb`;

  it("ist höchstens 50 MB groß", () => {
    expect(statSync(debFile(arch)).size).toBeLessThanOrEqual(MAX_BYTES);
  });

  it("hat Name, Architektur, Version und keine Abhängigkeit auf nodejs", () => {
    const fields = inDebian(`dpkg-deb -f ${deb} Package Architecture Version Depends`);
    expect(fields).toContain("Package: voltgate");
    expect(fields).toContain(`Architecture: ${arch}`);
    expect(fields).toContain(`Version: ${VERSION}`);
    expect(fields).not.toMatch(/nodejs/);
  });

  it("enthält Node, Core, Updater, Units, Wrapper, Konfiguration und Lizenzen", () => {
    const listing = inDebian(`dpkg-deb -c ${deb}`);
    for (const path of [
      "./opt/voltgate/node/bin/node",
      "./opt/voltgate/app/main.mjs",
      "./opt/voltgate/app/public/index.html",
      "./opt/voltgate/app/vendor/",
      "./opt/voltgate/app/addons/bundled.json",
      "./opt/voltgate/updater/updater.mjs",
      "./usr/bin/voltgate",
      "./usr/lib/systemd/system/voltgate.service",
      "./usr/lib/systemd/system/voltgate-update.service",
      "./usr/lib/systemd/system/voltgate-update.path",
      "./etc/voltgate/config.json",
      "./usr/share/doc/voltgate/LICENSE",
      "./usr/share/doc/voltgate/THIRD_PARTY_NOTICES.md",
      "./usr/share/doc/voltgate/node-LICENSE",
    ]) {
      expect(listing).toContain(path);
    }
    expect(listing).toMatch(/-rwxr-xr-x root\/root .* \.\/usr\/bin\/voltgate/);
  });

  it("bringt nur Views und Strategien mit, keine Geräte-Addons und keinen Simulator", () => {
    const listing = inDebian(`dpkg-deb -c ${deb}`);
    const addons = new Set(
      [...listing.matchAll(/\.\/opt\/voltgate\/app\/addons\/([\w-]+)\//g)].map((m) => m[1]),
    );
    expect([...addons].sort()).toEqual(BUNDLED_ADDONS);
    expect(listing).not.toContain("app/dev-addons");
  });

  it("führt nur die Konfiguration als Conffile", () => {
    expect(inDebian(`dpkg-deb -I ${deb} conffiles`).trim()).toBe("/etc/voltgate/config.json");
  });
});

describe("Maintainer-Skripte und Wrapper", () => {
  it("bestehen shellcheck", () => {
    const files = ["scripts/preinstall.sh", "scripts/postinstall.sh", "scripts/preremove.sh"];
    const args = ["run", "--rm", "-v", `${resolve(ROOT, "packaging")}:/mnt:ro`];
    const all = [...files, "scripts/postremove.sh", "voltgate"].map((f) => `/mnt/${f}`);
    expect(() =>
      execFileSync("docker", [...args, "koalaman/shellcheck:stable", ...all], { stdio: "pipe" }),
    ).not.toThrow();
  });
});

describe(`Installation unter systemd (Trixie, ${VERSION})`, () => {
  let container = "";
  let result: Record<string, string>;

  beforeAll(() => {
    container = startContainer();
    result = runScript(container, INSTALL_SCRIPT);
  });

  afterAll(() => removeContainer(container));

  it("startet den Dienst als Type=notify und beantwortet /api/v1/system/health", () => {
    expect(result.boot).toBe("ok");
    expect(result.active).toBe("active");
    expect(result.type).toBe("Type=notify");
    expect(result.status).toBe("StatusText=voltgate läuft");
    expect(result.health).toBe("ok");
    expect(JSON.parse(result.healthFile)).toMatchObject({ version: VERSION, ok: true });
  });

  it("legt User, Verzeichnisse und Rechte an", () => {
    expect(result.user).toBe("voltgate");
    expect(result.datadir).toBe("voltgate:voltgate 750");
    expect(result.db).toBe("voltgate:voltgate");
    expect(result.statedir).toBe("root:root 755");
    expect(result.requestdir).toBe("root:voltgate 1730");
    expect(result.port).toBe("80");
    expect(result.watch).toBe("PathExists=/var/lib/voltgate-update/request/request.json");
  });

  it("bestehen die Units systemd-analyze verify", () => {
    expect(result.verify).toBe("0");
  });

  it("liest das Journal über die Gruppe systemd-journal; Präfix setzt die Priorität", () => {
    expect(result).toMatchObject({
      ...{ journalGroup: "yes", journalAvailable: "true", wrongLogin: "401" },
      ...{ journalStatus: "200", journalType: "application/gzip", journalLine: "yes" },
      ...{ journalWarn: "yes", journalInfo: "no" },
    });
  });

  it("setzt mit dem CLI-Wrapper als voltgate ein Startpasswort für den Admin", () => {
    expect(result.setup).toBe("200");
    expect(result.reset).toBe("0");
    expect(result.setupRequired).toBe("false");
    expect(result.startPassword).toBe("yes");
    expect(result.passwordChange).toBe("true");
    expect(result.dbAfterReset).toBe("voltgate:voltgate");
  });

  it("startet nach SIGSTOP über den Watchdog in höchstens 75 s neu", () => {
    expect(Number(result.watchdogSeconds)).toBeGreaterThan(0);
    expect(Number(result.watchdogSeconds)).toBeLessThanOrEqual(75);
    expect(result.watchdogHealth).toBe("ok");
  });

  it("behält bei remove Daten und Konfiguration, purge löscht sie", () => {
    expect(result.removeData).toBe("yes");
    expect(result.removeConfig).toBe("yes");
    expect(result.removeUnit).toBe("inactive");
    expect(result.purgeData).toBe("no");
    expect(result.purgeState).toBe("no");
    expect(result.purgeConfig).toBe("no");
  });
});

describe("Erstinstallation bei belegtem Port 80", () => {
  let container = "";
  let result: Record<string, string>;

  beforeAll(() => {
    container = startContainer();
    result = runScript(container, PORT_SCRIPT);
  });

  afterAll(() => removeContainer(container));

  it("setzt den Port auf 8080 und meldet das", () => {
    expect(result.port).toBe("8080");
    expect(result.notice).toBe("yes");
    expect(result.health).toBe("ok");
  });
});

const INSTALL_SCRIPT = `
boot_wait && echo "boot=ok"
apt-get install -y $DEB > /tmp/install.log 2>&1
wait_health && echo "health=ok" || echo "health=down"
echo "active=$(systemctl is-active voltgate.service)"
echo "type=$(systemctl show -p Type voltgate.service)"
echo "status=$(systemctl show -p StatusText voltgate.service)"
echo "healthFile=$(cat /var/lib/voltgate/update/health.json)"
echo "user=$(getent passwd voltgate | cut -d: -f1)"
echo "datadir=$(stat -c '%U:%G %a' /var/lib/voltgate)"
echo "db=$(stat -c '%U:%G' /var/lib/voltgate/voltgate.db)"
echo "statedir=$(stat -c '%U:%G %a' /var/lib/voltgate-update)"
echo "requestdir=$(stat -c '%U:%G %a' /var/lib/voltgate-update/request)"
echo "port=$($NODE -p 'require("/etc/voltgate/config.json").port')"
echo "watch=$(grep '^PathExists=' /usr/lib/systemd/system/voltgate-update.path)"
set +e
systemd-analyze verify /usr/lib/systemd/system/voltgate.service /usr/lib/systemd/system/voltgate-update.service /usr/lib/systemd/system/voltgate-update.path > /tmp/verify.log 2>&1
echo "verify=$?"
$NODE -e 'fetch("http://127.0.0.1/api/v1/auth/setup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Admin", login: "admin", password: "geheim123" }) }).then((r) => console.log("setup=" + r.status))'

# Journal (→ ADR-038): Gruppe systemd-journal, Download als Admin, Priorität aus dem Präfix
MAINPID=$(systemctl show -p MainPID --value voltgate.service)
JOURNAL_GID=$(getent group systemd-journal | cut -d: -f3)
if grep '^Groups:' /proc/$MAINPID/status | grep -qw "$JOURNAL_GID"; then echo "journalGroup=yes"; else echo "journalGroup=no"; fi
$NODE -e 'fetch("http://127.0.0.1/api/v1/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ login: "admin", password: "falsch123" }) }).then((r) => console.log("wrongLogin=" + r.status))'
$NODE -e 'const base = "http://127.0.0.1/api/v1"; (async () => { const login = await fetch(base + "/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ login: "admin", password: "geheim123" }) }); const cookie = String(login.headers.get("set-cookie")).split(";")[0]; const status = await (await fetch(base + "/system/log-level", { headers: { cookie } })).json(); console.log("journalAvailable=" + status.journal); const r = await fetch(base + "/system/journal?range=today", { headers: { cookie } }); console.log("journalStatus=" + r.status); console.log("journalType=" + r.headers.get("content-type")); require("node:fs").writeFileSync("/tmp/journal.log.gz", Buffer.from(await r.arrayBuffer())); })()'
if zcat /tmp/journal.log.gz | grep -q 'level=info msg="voltgate started"'; then echo "journalLine=yes"; else echo "journalLine=no"; fi
journalctl --sync
journalctl -u voltgate -p warning --no-pager -o cat > /tmp/warnings.log
if grep -q 'level=warn msg="login failed"' /tmp/warnings.log; then echo "journalWarn=yes"; else echo "journalWarn=no"; fi
if grep -q 'level=info' /tmp/warnings.log; then echo "journalInfo=yes"; else echo "journalInfo=no"; fi
voltgate reset-password > /tmp/reset.log 2>&1
echo "reset=$?"
set -e
echo "setupRequired=$($NODE -e 'fetch("http://127.0.0.1/api/v1/system/info").then((r) => r.json()).then((b) => console.log(b.setupRequired))')"
START_PASSWORD=$(sed -n 's/^Neues Startpasswort für admin: //p' /tmp/reset.log)
if [ -n "$START_PASSWORD" ]; then echo "startPassword=yes"; else echo "startPassword=no"; fi
export START_PASSWORD
echo "passwordChange=$($NODE -e 'const base = "http://127.0.0.1/api/v1"; fetch(base + "/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ login: "admin", password: process.env.START_PASSWORD }) }).then((r) => fetch(base + "/system/info", { headers: { cookie: String(r.headers.get("set-cookie")).split(";")[0] } })).then((r) => r.json()).then((b) => console.log(b.session.user?.passwordChange))')"
echo "dbAfterReset=$(stat -c '%U:%G' /var/lib/voltgate/voltgate.db)"

# Watchdog: Hauptprozess anhalten, auf neuen Prozess warten
OLD=$(systemctl show -p MainPID --value voltgate.service)
kill -STOP $OLD
START=$(date +%s)
for i in $(seq 1 100); do
  NEW=$(systemctl show -p MainPID --value voltgate.service)
  if [ "$NEW" != "$OLD" ] && [ "$NEW" != "0" ]; then break; fi
  sleep 1
done
echo "watchdogSeconds=$(( $(date +%s) - START ))"
wait_health && echo "watchdogHealth=ok" || echo "watchdogHealth=down"

dpkg -r voltgate > /dev/null
if [ -e /var/lib/voltgate/voltgate.db ]; then echo "removeData=yes"; else echo "removeData=no"; fi
if [ -e /etc/voltgate/config.json ]; then echo "removeConfig=yes"; else echo "removeConfig=no"; fi
echo "removeUnit=$(systemctl is-active voltgate.service || true)"
dpkg -P voltgate > /dev/null
if [ -e /var/lib/voltgate ]; then echo "purgeData=yes"; else echo "purgeData=no"; fi
if [ -e /var/lib/voltgate-update ]; then echo "purgeState=yes"; else echo "purgeState=no"; fi
if [ -e /etc/voltgate/config.json ]; then echo "purgeConfig=yes"; else echo "purgeConfig=no"; fi
`;

const PORT_SCRIPT = `
boot_wait
systemd-run --unit=port80 --quiet nc -lk 80
for i in $(seq 1 50); do [ -n "$(ss -ltnH 'sport = :80')" ] && break; sleep 0.1; done
apt-get install -y $DEB > /tmp/install.log 2>&1
echo "port=$($NODE -p 'require("/etc/voltgate/config.json").port')"
if grep -q "Port 80 ist belegt" /tmp/install.log; then echo "notice=yes"; else echo "notice=no"; fi
wait_health 8080 && echo "health=ok" || echo "health=down"
`;
