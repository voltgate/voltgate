// OpenPGP-Signatur von SHASUMS256.txt der Node-Releases, geprüft mit gpgv in einem kleinen lokalen Docker-Image.
// Das Image entsteht beim ersten Mal und bleibt liegen, danach braucht die Prüfung kein Netz. Docker läuft über
// ein übergebenes `exec` (`ok`, `run`, `capture`), damit Tests ohne Docker auskommen
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const DOCKERFILE = `FROM debian:trixie-slim
RUN apt-get update && apt-get install -y --no-install-recommends gpgv && rm -rf /var/lib/apt/lists/*
`;

/** Tag aus dem Inhalt: Ein geändertes Dockerfile ergibt ein neues Image */
export const GPGV_IMAGE = `voltgate-gpgv:${createHash("sha256").update(DOCKERFILE).digest("hex").slice(0, 12)}`;

/** Baut das Image mit gpgv, wenn es lokal fehlt */
async function ensureImage(exec) {
  if (exec.ok("docker", ["image", "inspect", GPGV_IMAGE])) return;
  await exec.run("docker", ["build", "-t", GPGV_IMAGE, "-"], { input: DOCKERFILE });
}

/** Prüft SHASUMS256.txt in `dir` und liefert genau den geprüften Inhalt; wirft bei ungültiger Signatur */
async function verify(exec, keyringDir, dir) {
  await ensureImage(exec);
  const sums = readFileSync(join(dir, "SHASUMS256.txt"));
  const mounts = ["-v", `${keyringDir}:/keys:ro`, "-v", `${dir}:/sums:ro`];
  const docker = ["run", "--rm", "-i", "--network", "none", ...mounts, GPGV_IMAGE];
  const gpgv = ["gpgv", "--keyring", "/keys/pubring.kbx", "/sums/SHASUMS256.txt.sig", "-"];
  try {
    exec.capture("docker", [...docker, ...gpgv], { input: sums });
  } catch (err) {
    throw new Error(`Signatur von SHASUMS256.txt nicht bestätigt: ${err.message}`, { cause: err });
  }
  return sums.toString("utf8");
}

/** Liefert `verifiedSums(dir)`: prüft je Ordner einmal und merkt sich den geprüften Inhalt für diesen Lauf */
export function createSumsVerifier(exec, keyringDir) {
  const verified = new Map();
  return (dir) => {
    if (!verified.has(dir)) verified.set(dir, verify(exec, keyringDir, dir));
    return verified.get(dir);
  };
}
