// Dateihilfen für Core und Root-Updater
import { randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { mkdir, open, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { errorMessage } from "../errors.js";

const NOFOLLOW_READ = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;

/**
 * Schreibt `dir/name` atomar: Temp-Datei mit `wx` (folgt keinem vorhandenen Symlink), dann `rename`;
 * ersetzt so auch einen Symlink, ohne dessen Ziel anzufassen. `dir` wird bei Bedarf angelegt.
 */
export async function writeAtomic(
  dir: string,
  name: string,
  content: string,
  dirMode = 0o755,
): Promise<void> {
  const tmp = join(dir, `${name}.${randomBytes(6).toString("hex")}.tmp`);
  try {
    await mkdir(dir, { recursive: true, mode: dirMode });
    await writeFile(tmp, content, { flag: "wx", mode: 0o644 });
    await rename(tmp, join(dir, name));
  } catch (err) {
    await rm(tmp, { force: true });
    throw new Error(`${join(dir, name)} nicht geschrieben: ${errorMessage(err)}`, { cause: err });
  }
}

/**
 * Liest eine kleine reguläre Datei, ohne einem Symlink zu folgen oder an einer FIFO zu blockieren;
 * null, wenn sie fehlt. Für Dateien, die ein weniger privilegierter User anlegen kann.
 */
export async function readSmallFile(path: string, maxBytes: number): Promise<string | null> {
  let handle;
  try {
    handle = await open(path, NOFOLLOW_READ);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw new Error(`${path} nicht lesbar: ${errorMessage(err)}`, { cause: err });
  }
  try {
    const stats = await handle.stat();
    if (!stats.isFile()) throw new Error(`${path} ist keine reguläre Datei`);
    const buffer = Buffer.alloc(maxBytes + 1);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    if (bytesRead > maxBytes) throw new Error(`${path} ist größer als ${maxBytes} Bytes`);
    return buffer.subarray(0, bytesRead).toString("utf8");
  } finally {
    await handle.close();
  }
}
