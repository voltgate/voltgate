// Liest und löscht die Anforderung des Dienstes (request.json). Das Verzeichnis gehört root (Modus 1730):
// Der Dienst-User darf darin nur Dateien anlegen, es aber nicht ersetzen. Das prüft der Updater vor dem
// Lesen und vor dem Löschen; die Datei selbst liest er ohne Symlinks zu folgen und ohne an einer FIFO zu
// blockieren. Übernommen aus evcc-addons updater/request.ts.
import { errorMessage, parseUpdateRequest, type UpdateRequest } from "@voltgate/sdk/internal";
import { readSmallFile } from "@voltgate/sdk/internal/node";
import type { Stats } from "node:fs";
import { lstat, realpath, unlink } from "node:fs/promises";
import { dirname } from "node:path";

export type TakenRequest = { request: UpdateRequest } | { invalid: string } | null;

const MAX_BYTES = 1024;
const STICKY = 0o1000;
const OTHERS_WRITE = 0o002;

/**
 * null: keine Anforderung. In einem vertrauenswürdigen Verzeichnis wird die Datei in jedem Fall gelöscht
 * (auch Symlink, FIFO, Übergröße, ungültiger Inhalt), damit die Path-Unit nicht erneut auslöst. In einem
 * nicht vertrauenswürdigen Verzeichnis löscht root nichts. Meldungen nennen nie den Inhalt.
 */
export async function takeRequest(path: string, ownerUid = 0): Promise<TakenRequest> {
  const dir = dirname(path);
  const dirState = await checkDir(dir, ownerUid);
  if (dirState === "missing") return null;
  if (dirState !== "ok") return { invalid: dirState };
  const result = await readRequest(path);
  if (result === null) return null;
  await removeRequest(path, dir, ownerUid);
  return result;
}

/** "ok", "missing" oder der Grund, warum das Verzeichnis nicht vertrauenswürdig ist */
async function checkDir(dir: string, ownerUid: number): Promise<string> {
  try {
    const stats = await lstat(dir);
    if (stats.isSymbolicLink() || !stats.isDirectory()) return `${dir} ist kein Verzeichnis`;
    const unsafe = unsafeDirReason(stats, ownerUid);
    if (unsafe) return `${dir} ${unsafe}`;
    if ((await realpath(dir)) !== dir) return `${dir} enthält einen Symlink`;
    return "ok";
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return "missing";
    return `${dir} nicht lesbar: ${errorMessage(err)}`;
  }
}

/** Eigentümer, Sticky-Bit und kein Schreibrecht für andere; null, wenn alles passt */
function unsafeDirReason(stats: Stats, ownerUid: number): string | null {
  if (stats.uid !== ownerUid) return `gehört nicht uid ${ownerUid}`;
  if ((stats.mode & STICKY) === 0) return "hat kein Sticky-Bit";
  if ((stats.mode & OTHERS_WRITE) !== 0) return "ist für alle beschreibbar";
  return null;
}

async function readRequest(path: string): Promise<TakenRequest> {
  try {
    const text = await readSmallFile(path, MAX_BYTES);
    return text === null ? null : { request: parseUpdateRequest(text) };
  } catch (err) {
    const code = (err as { cause?: NodeJS.ErrnoException }).cause?.code;
    if (code === "ELOOP") return { invalid: `${path} ist ein Symlink` };
    return { invalid: errorMessage(err) };
  }
}

/** `unlink` folgt keinem Symlink; vorher wird das Verzeichnis erneut geprüft */
async function removeRequest(path: string, dir: string, ownerUid: number): Promise<void> {
  const dirState = await checkDir(dir, ownerUid);
  if (dirState === "missing") return;
  if (dirState !== "ok") throw new Error(`${path} nicht gelöscht: ${dirState}`);
  try {
    await unlink(path);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return;
    throw new Error(`${path} nicht gelöscht: ${errorMessage(err)}`, { cause: err });
  }
}
