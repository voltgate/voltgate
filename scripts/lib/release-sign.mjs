// Signiert release.json im minisign-Format, für `npm run package` und `npm run release`. minisign und Docker
// laufen über ein übergebenes `exec` (`ok`, `interactive`), damit Tests nicht von der Installation abhängen
import { readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { parseUnencryptedSecretKey, signMinisign } from "./minisign-sign.mjs";

const MINISIGN_IMAGE =
  "jedisct1/minisign@sha256:7e50f6eed1996662c553b68f550aa4a45ecc519f40fabd8ff2d5eab4b871b3d3";

/** Ist der Secret Key ohne Passwort (dann signiert Node selbst, ohne Rückfrage)? */
export function isUnencrypted(keyText) {
  try {
    parseUnencryptedSecretKey(keyText);
    return true;
  } catch {
    return false;
  }
}

/** Schreibt `<file>.minisig`: Schlüssel ohne Passwort direkt, sonst minisign (lokal oder per Docker) */
export async function signRelease(file, keyPath, comment, exec) {
  const keyText = readFileSync(keyPath, "utf8");
  if (isUnencrypted(keyText)) {
    writeFileSync(`${file}.minisig`, signMinisign(readFileSync(file), keyText, comment));
    return;
  }
  if (!exec.ok("minisign", ["-v"])) return signInDocker(file, resolve(keyPath), comment, exec);
  await exec.interactive("minisign", ["-S", "-s", keyPath, "-t", comment, "-m", file]);
}

/** minisign im Container; `-i` für die Passwortabfrage */
async function signInDocker(file, key, comment, exec) {
  const mounts = ["-v", `${dirname(file)}:/rel`, "-v", `${dirname(key)}:/key:ro`];
  const sign = ["-S", "-s", `/key/${basename(key)}`, "-t", comment, "-m", `/rel/${basename(file)}`];
  const docker = ["run", "--rm", "-i", "--platform", "linux/amd64", ...mounts, MINISIGN_IMAGE];
  await exec.interactive("docker", [...docker, ...sign]);
}
