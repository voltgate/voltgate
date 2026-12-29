// Kindprozesse für `npm run release`: einzige Stelle, die sie startet. Die Abläufe bekommen das Objekt als
// `deps.exec`, Tests ersetzen gh, npm und docker (git läuft in Tests echt gegen temporäre Repos).
import { execFileSync, spawn } from "node:child_process";
import { createInterface } from "node:readline";

/** Fehler eines Kindprozesses mit seiner Fehlerausgabe, ohne Umgebung oder Eingabe */
export class ExecError extends Error {
  /** @param {string} command @param {string} stderr @param {number | null} status `null` = Signal */
  constructor(command, stderr, status) {
    super(`${command} endete mit ${status ?? "Signal"}${stderr ? `: ${stderr.trim()}` : ""}`);
    this.stderr = stderr;
    this.status = status;
  }
}

/** Wirft ExecError mit dem Befehl (Programm und Argumente, nie Eingabe) */
function rethrow(cmd, args, err) {
  const stderr = typeof err?.stderr === "string" ? err.stderr : (err?.stderr?.toString() ?? "");
  throw new ExecError([cmd, ...args].join(" "), stderr, err?.status ?? null);
}

/** Wartet auf den Kindprozess und fängt dabei Ctrl-C ab, damit `release` danach seine Hinweise ausgibt */
async function waitFor(child, name) {
  let interrupted = false;
  const onInterrupt = () => (interrupted = true);
  process.on("SIGINT", onInterrupt);
  try {
    const status = await new Promise((done, failed) => {
      child.once("error", (err) => failed(new ExecError(name, err.message, null)));
      child.once("close", done);
    });
    // Manche Werkzeuge enden nach Ctrl-C mit 0; abgebrochen ist der Schritt trotzdem
    if (interrupted || status !== 0) throw new ExecError(name, "", interrupted ? null : status);
  } finally {
    process.off("SIGINT", onInterrupt);
  }
}

/** Startet `cmd`, reicht `input` durch und meldet jede Zeile von stdout und stderr an `onLine` */
function runChild(cmd, args, { cwd, input, label }, onLine) {
  const stdin = input === undefined ? "ignore" : "pipe";
  const child = spawn(cmd, args, { cwd, stdio: [stdin, "pipe", "pipe"] });
  for (const stream of [child.stdout, child.stderr]) {
    createInterface({ input: stream, crlfDelay: Infinity }).on("line", onLine);
  }
  // Endet das Programm, ohne die Eingabe zu lesen (EPIPE), sagt sein Exit-Code, was los ist
  child.stdin?.on("error", () => {});
  child.stdin?.end(input);
  return waitFor(child, label ?? [cmd, ...args].join(" "));
}

const terminal = { line: (text) => process.stdout.write(`${text}\n`) };

/**
 * `run` gibt Ausgaben zeilenweise an das Ziel von `pipeTo` (sonst ins Terminal) und nennt im Fehler
 * `opts.label` statt des ganzen Befehls; `interactive` überlässt dem Programm das Terminal
 * (Passwortabfrage). Beide warten asynchron, damit die Anzeige weiterläuft. `capture` liefert stdout ohne
 * Leerzeichen am Rand, `ok` meldet nur, ob der Befehl mit 0 endet; beide blockieren kurz
 */
export function createExec() {
  let sink = terminal;
  const call = (cmd, args, opts) => {
    try {
      return execFileSync(cmd, args, { cwd: opts.cwd, input: opts.input, encoding: "utf8", stdio });
    } catch (err) {
      return rethrow(cmd, args, err);
    }
  };
  return {
    pipeTo: (target) => (sink = target),
    run: (cmd, args, opts = {}) => runChild(cmd, args, opts, (line) => sink.line(line)),
    interactive: (cmd, args, opts = {}) =>
      waitFor(spawn(cmd, args, { cwd: opts.cwd, stdio: "inherit" }), [cmd, ...args].join(" ")),
    capture: (cmd, args, opts = {}) => call(cmd, args, opts).trim(),
    ok: (cmd, args, opts = {}) => okOf(() => call(cmd, args, opts)),
  };
}

const stdio = ["pipe", "pipe", "pipe"];

/** Erwarteter Fehler: Exit-Code ≠ 0 heißt nur „nein“ (z. B. `docker info` ohne Docker) */
export function okOf(fn) {
  try {
    fn();
    return true;
  } catch (err) {
    if (err instanceof ExecError) return false;
    throw err;
  }
}
