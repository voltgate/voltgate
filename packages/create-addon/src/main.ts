// `npm create @voltgate/addon <name>` bzw. `npx @voltgate/create-addon <name>`; Fehler enden mit Exit-Code 1
import { run } from "./cli.js";

try {
  process.stdout.write(`${await run(process.argv.slice(2))}\n`);
} catch (err) {
  process.stderr.write(`create-addon: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
}
