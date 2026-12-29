// Mitteilung, sobald `npm run release` den Nutzer braucht: Signalton im Terminal, auf macOS dazu osascript
import { ExecError } from "./exec.mjs";

const TITLE = "voltgate release";
/** Text und Titel kommen als Argumente, nie in das Skript eingesetzt */
const SCRIPT = [
  "on run argv",
  "display notification (item 1 of argv) with title (item 2 of argv)",
  "end run",
].flatMap((line) => ["-e", line]);

/** Scheitert die Mitteilung, steht das im Log, und der Lauf geht weiter */
export async function notify({ exec, out, platform, list }, text) {
  if (out.isTTY) out.write("\x07");
  if (platform !== "darwin") return;
  try {
    await exec.run("osascript", [...SCRIPT, text, TITLE], { label: "osascript" });
  } catch (err) {
    if (!(err instanceof ExecError)) throw err;
    list.sink.line(`Mitteilung: ${err.message}`);
  }
}
