// GitHub-Release des Core: `.deb` vor der Rückfrage als Entwurf, danach release.json, Signatur und
// Freischalten (→ ADR-026). Ein veröffentlichtes Release wird nur noch geprüft, nie geändert
import { join } from "node:path";
import { GITHUB_OWNER, PACKAGE_NAME } from "@voltgate/sdk/internal";
import { createRelease, publishDraft, releaseState, uploadAssets } from "./gh.mjs";
import { coreReleaseBody } from "./release-text.mjs";
import {
  assertDigests,
  digestMismatch,
  packageFiles,
  releaseFiles,
  SIGNED_FILES,
  verifyLatest,
} from "./verify.mjs";

export const CORE_REPO = `${GITHUB_OWNER}/${PACKAGE_NAME}`;

const stateOf = (ctx, { exec }) => releaseState(exec, CORE_REPO, ctx.version);
const paths = (ctx, names) => names.map((name) => join(ctx.releaseDir, name));

/** Titel und Hinweise des Releases */
const textOf = (ctx, { keys }) => ({
  title: `${PACKAGE_NAME} ${ctx.version}`,
  notes: coreReleaseBody(ctx.notes, ctx.version, keys.release),
});

/** Prüft die SHA-256 von `names` auf GitHub gegen die lokalen Dateien */
export function assertUploaded(ctx, deps, names) {
  const state = stateOf(ctx, deps);
  if (!state) throw new Error(`Das Release ${ctx.version} fehlt auf GitHub`);
  assertDigests(state.assets, ctx.releaseDir, names);
}

/** Entwurf mit beiden `.deb`: legt ihn an oder ersetzt fehlende und abweichende Dateien */
export async function ensureDraft(ctx, deps) {
  const names = packageFiles(ctx.releaseDir);
  const state = stateOf(ctx, deps);
  ctx.published = state?.isDraft === false;
  const uploaded = !ctx.published && (await uploadPackages(ctx, deps, state, names));
  assertUploaded(ctx, deps, names);
  const reason = ctx.published ? "schon veröffentlicht" : "schon hochgeladen";
  if (!uploaded) deps.list.skip("draft", `${reason}, SHA-256 gleich`);
}

/** Lädt hoch, was fehlt oder abweicht; `false`, wenn nichts zu tun war */
async function uploadPackages(ctx, deps, state, names) {
  if (state === null) {
    const release = { repo: CORE_REPO, tag: ctx.version, ...textOf(ctx, deps) };
    await createRelease(deps.exec, { ...release, files: paths(ctx, names), draft: true });
    return true;
  }
  const stale = names.filter((name) => digestMismatch(state.assets, ctx.releaseDir, name));
  if (stale.length) await upload(ctx, deps, stale);
  return stale.length > 0;
}

const upload = (ctx, { exec }, names) =>
  uploadAssets(exec, CORE_REPO, ctx.version, paths(ctx, names), { clobber: true });

/**
 * Lädt release.json und Signatur hoch, prüft alle Dateien und schaltet den Entwurf frei. Danach muss
 * `latest/download` (Self-Update) genau dieses Release liefern
 */
export async function publishRelease(ctx, deps, target) {
  const names = releaseFiles(ctx.releaseDir);
  const draft = stateOf(ctx, deps)?.isDraft !== false;
  if (draft) await upload(ctx, deps, SIGNED_FILES);
  assertUploaded(ctx, deps, names);
  if (draft) {
    const release = { repo: CORE_REPO, tag: ctx.version, target, ...textOf(ctx, deps) };
    await publishDraft(deps.exec, release);
  }
  await verifyLatest(deps, ctx.releaseDir);
}
