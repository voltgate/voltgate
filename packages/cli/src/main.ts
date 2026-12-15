// Einstieg der CLI (dist/voltgate-addon.mjs); Fehler enden hier mit Exit-Code 1
import { describe, run } from "./cli.js";

const print = (line: string) => void process.stdout.write(`${line}\n`);

try {
  print(await run(process.argv.slice(2), print));
} catch (err) {
  process.stderr.write(`voltgate-addon: ${describe(err)}\n`);
  process.exitCode = 1;
}
