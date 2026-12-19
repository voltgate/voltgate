// GitHub CLI für `npm run ship`: Anmeldung, Releases und Workflow-Läufe; immer mit `--repo`
import { ExecError } from "./exec.mjs";

const RUN_LOOKUP_MS = 2 * 60_000;
const RUN_POLL_MS = 5_000;

/** Ist `gh` angemeldet? */
export const ghReady = (exec) => exec.ok("gh", ["auth", "status"]);

/** Namen der Dateien eines Releases; `null`, wenn es das Release nicht gibt */
export function releaseAssets(exec, repo, tag) {
  try {
    const args = ["release", "view", tag, "--repo", repo, "--json", "assets"];
    return JSON.parse(exec.capture("gh", args)).assets.map((asset) => asset.name);
  } catch (err) {
    if (err instanceof ExecError && /not found/i.test(err.stderr)) return null;
    throw err;
  }
}

/**
 * Legt ein Release an. `target` ist der Release-Commit; `verifyTag` verlangt einen schon gepushten Tag
 * (Core), ohne ihn legt GitHub den Tag auf `target` an (Addons). Hinweise kommen über stdin
 */
export function createRelease(exec, release) {
  const { repo, tag, title, notes, files, latest, target, verifyTag } = release;
  const args = ["release", "create", tag, ...files, "--repo", repo, "--title", title];
  args.push("--notes-file", "-", "--target", target, `--latest=${latest}`);
  if (verifyTag) args.push("--verify-tag");
  exec.capture("gh", args, { input: notes });
}

/** Lädt fehlende Dateien zu einem vorhandenen Release hoch */
export function uploadAssets(exec, repo, tag, files) {
  exec.capture("gh", ["release", "upload", tag, ...files, "--repo", repo]);
}

/** Lauf von `workflow` für den Commit `sha`; wartet bis zu 2 min, bis GitHub ihn anlegt */
export async function findRun(exec, deps, { repo, workflow, sha }) {
  const args = ["run", "list", "--repo", repo, "--workflow", workflow, "--commit", sha];
  const deadline = deps.now() + RUN_LOOKUP_MS;
  for (;;) {
    const runs = JSON.parse(exec.capture("gh", [...args, "--json", "databaseId,url,status"]));
    if (runs.length > 0) return { id: String(runs[0].databaseId), url: runs[0].url };
    if (deps.now() >= deadline) throw new Error(`Kein Lauf von ${workflow} für ${sha}`);
    await deps.sleep(RUN_POLL_MS);
  }
}

/** Wartet, bis der Lauf endet (ohne Zeitlimit, die Freigabe kann dauern); Fehler bei Misserfolg */
export function watchRun(exec, repo, id) {
  exec.run("gh", ["run", "watch", id, "--repo", repo, "--exit-status"]);
}
