// Upgrade von Hand mit apt (N → N+1): Konfiguration mit eigener Änderung bleibt, Daten (Admin) bleiben,
// der Dienst läuft danach mit der neuen Version. Der Vorgänger bringt wie bis 0.2.0 ein Geräte-Addon mit
// (hier der Simulator, aktiv über bundled.json); es bleibt nach dem Update installiert und aktiv.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { VERSION, removeContainer, runScript, startContainer } from "./helpers.js";

const NEXT = "9.9.2";

const SCRIPT = `
boot_wait
rm -rf /tmp/old && dpkg-deb -R $DEB /tmp/old
cp -r /repo/packages/core/dist/dev-addons/simulator /tmp/old/opt/voltgate/app/addons/
/tmp/old/opt/voltgate/node/bin/node -e '
  const fs = require("fs");
  const state = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
  fs.writeFileSync(process.argv[1], JSON.stringify({ enabled: [...state.enabled, "simulator"] }));
' /tmp/old/opt/voltgate/app/addons/bundled.json
dpkg-deb -Zgzip -z1 -b /tmp/old /tmp/old.deb > /dev/null
apt-get install -y /tmp/old.deb > /tmp/install.log 2>&1
wait_health
api platform > /dev/null
api addons | sed 's/^addons=/before=/'
$NODE -e '
  const fs = require("fs");
  const config = JSON.parse(fs.readFileSync("/etc/voltgate/config.json", "utf8"));
  config.logLevel = "debug";
  fs.writeFileSync("/etc/voltgate/config.json", JSON.stringify(config, null, 2) + "\\n");
'
release ${NEXT}
apt-get install -y -o Dpkg::Options::=--force-confold $REL/v${NEXT}/voltgate_${NEXT}_$ARCH.deb > /tmp/upgrade.log 2>&1
echo "upgrade=$?"
wait_health && echo "health=ok" || echo "health=down"
echo "version=$(dpkg-query -W -f='\${Version}' voltgate)"
echo "healthFile=$(cat /var/lib/voltgate/update/health.json)"
echo "logLevel=$($NODE -p 'require("/etc/voltgate/config.json").logLevel')"
echo "setupRequired=$($NODE -e 'fetch("http://127.0.0.1/api/v1/system/info").then((r) => r.json()).then((b) => console.log(b.setupRequired))')"
echo "datadir=$(stat -c '%U:%G %a' /var/lib/voltgate)"
echo "packaged=$(ls /opt/voltgate/app/addons | tr '\\n' ' ')"
api addons
`;

describe(`Upgrade ${VERSION} → ${NEXT} mit apt (Trixie, systemd)`, () => {
  let container = "";
  let result: Record<string, string>;

  beforeAll(() => {
    container = startContainer();
    result = runScript(container, SCRIPT);
  });

  afterAll(() => removeContainer(container));

  it("startet die neue Version mit unveränderter Konfiguration und Daten", () => {
    expect(result.upgrade).toBe("0");
    expect(result.health).toBe("ok");
    expect(result.version).toBe(NEXT);
    expect(JSON.parse(result.healthFile)).toMatchObject({ version: NEXT, ok: true });
    expect(result.logLevel).toBe("debug");
    expect(result.setupRequired).toBe("false");
    expect(result.datadir).toBe("voltgate:voltgate 750");
  });

  it("behält ein früher mitgeliefertes Geräte-Addon installiert und aktiv", () => {
    const simulator = { id: "simulator", source: "bundled", enabled: true };
    expect(JSON.parse(result.before)).toContainEqual(simulator);
    expect(result.packaged).not.toContain("simulator");
    expect(JSON.parse(result.addons)).toContainEqual(simulator);
  });
});
