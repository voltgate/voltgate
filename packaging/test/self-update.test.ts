// Self-Update N → N+1 unter systemd: Anforderung über die API, Path-Unit, Root-Updater, signiertes
// release.json von serve-release.mjs (Test-Schlüssel), Warten auf health.json der neuen Version
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { VERSION, removeContainer, runScript, startContainer } from "./helpers.js";

const NEXT = "9.9.0";

const SCRIPT = `
boot_wait
apt-get install -y $DEB > /tmp/install.log 2>&1
serve_releases
release ${NEXT}
use_test_releases
api platform | sed 's/^/before./'
api update ${NEXT} > /tmp/post.out
sed 's/^/request./' /tmp/post.out
ID=$(sed -n 's/^id=//p' /tmp/post.out)
echo "status=$(wait_status $ID | tr -d '\\n')"
echo "version=$(dpkg-query -W -f='\${Version}' voltgate)"
wait_health && echo "health=ok" || echo "health=down"
echo "healthFile=$(cat /var/lib/voltgate/update/health.json)"
echo "cached=$(dpkg-deb -f /var/lib/voltgate-update/installed.deb Version)"
echo "snapshots=$(ls /var/lib/voltgate/update | grep pre- | tr '\\n' ' ')"
echo "snapshotOwner=$(stat -c '%U:%G' /var/lib/voltgate/update/voltgate.db.pre-${NEXT})"
echo "requestdir=$(stat -c '%U:%G %a' /var/lib/voltgate-update/request)"
echo "logLevel=$($NODE -p 'require("/etc/voltgate/config.json").logLevel')"
api platform | sed 's/^/after./'
echo "log=$(journalctl -u voltgate-update --no-pager -o cat | tail -n 30 | tr '\\n' ' ')"
`;

describe(`Self-Update ${VERSION} → ${NEXT} (Trixie, systemd)`, () => {
  let container = "";
  let result: Record<string, string>;

  beforeAll(() => {
    container = startContainer();
    result = runScript(container, SCRIPT);
  });

  afterAll(() => removeContainer(container));

  it("bietet die neue Version mit Release-Hinweisen an", () => {
    expect(JSON.parse(result["before.platform"])).toMatchObject({
      current: VERSION,
      latest: { version: NEXT, notes: `- Testversion ${NEXT}` },
      updateAvailable: true,
      canInstall: true,
      checkError: null,
    });
    expect(result["request.post"]).toBe("202");
  });

  it("installiert über Path-Unit und Updater und meldet done", () => {
    expect(JSON.parse(result.status), result.log).toMatchObject({ state: "done", version: NEXT });
    expect(result.version).toBe(NEXT);
    expect(result.health).toBe("ok");
    expect(JSON.parse(result.healthFile)).toMatchObject({ version: NEXT, ok: true });
    expect(JSON.parse(result["after.platform"])).toMatchObject({
      current: NEXT,
      updateAvailable: false,
      update: { state: "done", version: NEXT },
    });
  });

  it("cacht das neue Paket und behält Snapshots und Konfiguration", () => {
    expect(result.cached).toBe(NEXT);
    expect(result.snapshots.trim().split(" ").sort()).toEqual([
      `history.db.pre-${NEXT}`,
      `voltgate.db.pre-${NEXT}`,
    ]);
    expect(result.snapshotOwner).toBe("voltgate:voltgate");
    expect(result.requestdir).toBe("root:voltgate 1730");
    expect(result.logLevel).toBe("debug");
  });
});
