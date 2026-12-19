// Katalog für `npm run ship`: Push, Freigabe des Workflows (Umgebung `signing`), signierten Index prüfen
import { CATALOG_URL, GITHUB_OWNER, PACKAGE_NAME } from "@voltgate/sdk/internal";
import { verifyMinisignNode } from "@voltgate/sdk/internal/node";
import { findRun, watchRun } from "./gh.mjs";
import { commitTime, head, isPushed, push } from "./git.mjs";
import { download } from "./verify.mjs";

export const CATALOG_REPO = `${GITHUB_OWNER}/${PACKAGE_NAME}-catalog`;
const WORKFLOW = "catalog.yml";
const INDEX_POLL_MS = 20_000;
const INDEX_WAIT_MS = 10 * 60_000;

/**
 * Lädt Index und Signatur (mit Cache-Buster gegen den Cache von Pages) und prüft: Signatur, `generated`
 * nicht vor `since`, je erwartetem Addon Version und sha256 in einem Kanal. Liefert den Grund, warum er
 * noch nicht passt, oder `null`
 */
export async function indexMismatch(deps, since, expect) {
  const bust = `?t=${deps.now()}`;
  const data = await download(deps, `${CATALOG_URL}${bust}`);
  const sig = Buffer.from(await download(deps, `${CATALOG_URL}.minisig${bust}`)).toString("utf8");
  verifyMinisignNode(data, sig, deps.keys.catalog);
  const index = JSON.parse(Buffer.from(data).toString("utf8"));
  if (new Date(index.generated) < since)
    return `Index vom ${index.generated} ist älter als der Push`;
  const missing = expect.filter((e) => !hasRelease(index, e));
  return missing.length
    ? `fehlt im Index: ${missing.map((e) => `${e.id} ${e.version}`).join(", ")}`
    : null;
}

/** Steht `{id, version, sha256}` in einem Kanal des Eintrags? */
function hasRelease(index, { id, version, sha256 }) {
  const entry = index.entries.find((e) => e.id === id);
  return Object.values(entry?.channels ?? {}).some(
    (c) => c.version === version && c.sha256 === sha256,
  );
}

/** Fragt alle 20 s, bis der Index passt; nach 10 min Fehler mit dem letzten Grund */
export async function waitForIndex(deps, since, expect) {
  const deadline = deps.now() + INDEX_WAIT_MS;
  for (;;) {
    const reason = await indexMismatch(deps, since, expect).catch((err) => err.message);
    if (reason === null) return;
    if (deps.now() >= deadline) throw new Error(`Index nach 10 min nicht aktuell: ${reason}`);
    await deps.sleep(INDEX_POLL_MS);
  }
}

/**
 * Pusht den Katalog (falls nötig), wartet auf die Freigabe von `signing` und prüft den Index.
 * Mit `wait: false` endet es nach dem Push; ein späteres `--continue` wartet dann
 */
export async function publishCatalog(deps, dir, { expect = [], wait = true }) {
  const { exec, log } = deps;
  if (!isPushed(exec, dir)) push(exec, dir);
  log(`✓ push ${CATALOG_REPO}`);
  if (!wait) return log("– Warten auf den Index (--no-wait); später --continue");
  const run = await findRun(exec, deps, {
    repo: CATALOG_REPO,
    workflow: WORKFLOW,
    sha: head(exec, dir),
  });
  log(`! Freigabe für signing nötig: ${run.url}`);
  watchRun(exec, CATALOG_REPO, run.id);
  await waitForIndex(deps, commitTime(exec, dir), expect);
  log("✓ Index signiert und aktuell");
}
