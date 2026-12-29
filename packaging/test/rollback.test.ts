// Rollback unter systemd: N+1 ändert beide Datenbanken und startet nie (kein health.json). Der Updater
// stoppt den Dienst, spielt die Snapshots zurück und installiert N aus dessen signiertem Release.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { VERSION, removeContainer, runScript, startContainer } from "./helpers.js";

const BROKEN = "9.9.1";

const SCRIPT = `
boot_wait
apt-get install -y $DEB > /tmp/install.log 2>&1
serve_releases
release ${BROKEN} broken
use_test_releases
api update ${BROKEN} > /tmp/post.out
ID=$(sed -n 's/^id=//p' /tmp/post.out)
echo "status=$(wait_status $ID | tr -d '\\n')"
echo "version=$(dpkg-query -W -f='\${Version}' voltgate)"
wait_health && echo "health=ok" || echo "health=down"
echo "active=$(systemctl is-active voltgate.service)"
echo "healthFile=$(cat /var/lib/voltgate/update/health.json)"
for db in voltgate.db history.db; do
  echo "owner.$db=$(stat -c '%U:%G' /var/lib/voltgate/$db)"
  echo "marker.$db=$($NODE -e '
    const { DatabaseSync } = require("node:sqlite");
    const db = new DatabaseSync(process.argv[1], { readOnly: true });
    console.log(db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name = ?").get("broken_marker").n);
  ' /var/lib/voltgate/$db)"
done
echo "cached=$(dpkg-deb -f /var/lib/voltgate-update/installed.deb Version)"
api platform | sed 's/^/after./'
echo "log=$(journalctl -u voltgate-update --no-pager -o cat | tail -n 30 | tr '\\n' ' ')"
`;

describe(`Rollback ${BROKEN} → ${VERSION} (Trixie, systemd)`, () => {
  let container = "";
  let result: Record<string, string>;

  beforeAll(() => {
    container = startContainer();
    result = runScript(container, SCRIPT);
  });

  afterAll(() => removeContainer(container));

  it("meldet rolled-back mit Grund", () => {
    const status = JSON.parse(result.status);
    expect(status, result.log).toMatchObject({ state: "rolled-back", version: BROKEN });
    const error = {
      code: "update-unhealthy",
      message: `${BROKEN} did not report healthy (health.json); rolled back to ${VERSION}`,
      details: { installed: VERSION },
    };
    expect(status).toMatchObject(error);
    expect(JSON.parse(result["after.platform"]).update).toMatchObject({
      state: "rolled-back",
      error,
    });
  });

  it("betreibt wieder N mit beiden alten Datenbanken, die voltgate gehören", () => {
    expect(result.version).toBe(VERSION);
    expect(result.health).toBe("ok");
    expect(result.active).toBe("active");
    expect(JSON.parse(result.healthFile)).toMatchObject({ version: VERSION, ok: true });
    for (const db of ["voltgate.db", "history.db"]) {
      expect(result[`marker.${db}`]).toBe("0");
      expect(result[`owner.${db}`]).toBe("voltgate:voltgate");
    }
    expect(result.cached).toBe(VERSION);
  });
});
