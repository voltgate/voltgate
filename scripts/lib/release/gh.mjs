// GitHub CLI für `npm run release`: Anmeldung, Releases und Workflow-Läufe; immer mit `--repo`
import { ExecError } from "./exec.mjs";

const RUN_LOOKUP_MS = 2 * 60_000;
const RUN_POLL_MS = 5_000;

/** Ist `gh` angemeldet? */
export const ghReady = (exec) => exec.ok("gh", ["auth", "status"]);

/**
 * Release zu `tag`, auch ein Entwurf mit diesem vorgesehenen Tag; `null`, wenn es keines gibt
 * @returns {{isDraft: boolean, assets: {name: string, digest?: string}[]} | null}
 */
export function releaseState(exec, repo, tag) {
  try {
    const args = ["release", "view", tag, "--repo", repo, "--json", "isDraft,assets"];
    const { isDraft, assets } = JSON.parse(exec.capture("gh", args));
    return { isDraft, assets: assets.map(({ name, digest }) => ({ name, digest })) };
  } catch (err) {
    if (err instanceof ExecError && /not found/i.test(err.stderr)) return null;
    throw err;
  }
}

/** Namen der Dateien eines Releases; `null`, wenn es das Release nicht gibt */
export const releaseAssets = (exec, repo, tag) =>
  releaseState(exec, repo, tag)?.assets.map((asset) => asset.name) ?? null;

/**
 * Legt ein Release an; Hinweise kommen über stdin. Mit `draft` entsteht ein Entwurf ohne Tag (Core), sonst
 * legt GitHub den Tag auf `target` an (Addons)
 */
export async function createRelease(exec, release) {
  const { repo, tag, title, notes, files, draft, latest, target } = release;
  const args = ["release", "create", tag, ...files, "--repo", repo, "--title", title];
  args.push("--notes-file", "-");
  args.push(...(draft ? ["--draft"] : ["--target", target, `--latest=${latest}`]));
  await exec.run("gh", args, { input: notes, label: `gh release create ${tag}` });
}

/**
 * Schaltet einen Entwurf als `latest` frei. gh prüft `--verify-tag` nur zusammen mit `--tag`; ohne die
 * Prüfung legte GitHub einen fehlenden Tag selbst an
 */
export async function publishDraft(exec, { repo, tag, title, notes, target }) {
  const args = ["release", "edit", tag, "--repo", repo, "--tag", tag, "--verify-tag"];
  args.push("--target", target, "--title", title, "--notes-file", "-", "--draft=false", "--latest");
  await exec.run("gh", args, { input: notes, label: `gh release edit ${tag}` });
}

/** Lädt Dateien zu einem vorhandenen Release hoch; `clobber` ersetzt gleichnamige */
export async function uploadAssets(exec, repo, tag, files, { clobber = false } = {}) {
  const args = ["release", "upload", tag, ...files, "--repo", repo];
  if (clobber) args.push("--clobber");
  await exec.run("gh", args, { label: `gh release upload ${tag}` });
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
export async function watchRun(exec, repo, id) {
  await exec.run("gh", ["run", "watch", id, "--repo", repo, "--exit-status"]);
}
