// esbuild-Plugin: `import text from "./datei.sql?raw"` liefert den Dateiinhalt als Text (wie Vite)
import { realpathSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { relative, resolve } from "node:path";

export const rawPlugin = {
  name: "raw",
  setup(build) {
    // Pfade relativ zum Arbeitsverzeichnis, damit Bundles keine absoluten Quellpfade enthalten;
    // realpath, weil esbuild `resolveDir` ohne Symlinks liefert (z. B. /var → /private/var)
    const workingDir = realpathSync(build.initialOptions.absWorkingDir ?? process.cwd());
    build.onResolve({ filter: /\?raw$/ }, (args) => ({
      path: relative(workingDir, resolve(args.resolveDir, args.path.replace(/\?raw$/, ""))),
      namespace: "raw",
    }));
    build.onLoad({ filter: /.*/, namespace: "raw" }, async (args) => ({
      contents: await readFile(resolve(workingDir, args.path), "utf8"),
      loader: "text",
    }));
  },
};
