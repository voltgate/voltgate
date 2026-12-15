// Ersatz für main.mjs einer kaputten Version: ändert beide Datenbanken (wie eine Migration) und beendet
// sich vor READY=1, schreibt also nie health.json. Der Updater muss zurückrollen.
import { DatabaseSync } from "node:sqlite";

for (const name of ["voltgate.db", "history.db"]) {
  const db = new DatabaseSync(`/var/lib/voltgate/${name}`);
  db.exec("CREATE TABLE IF NOT EXISTS broken_marker (x)");
  db.close();
}
process.exit(1);
